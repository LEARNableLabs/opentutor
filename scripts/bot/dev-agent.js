import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openDevBroker } from './dev-broker.js';

const exec = promisify(execFile);
const bridge = fileURLToPath(new URL('./dev-agent-bridge.js', import.meta.url));
const DEFAULT_TIMEOUT = 45 * 60_000;
const OUTPUT_LIMIT = 64 * 1024;
const AUTH_HELP = 'Check the dev engine. Set its dedicated API key or log in to the CLI as the bot user.';
const PLACEHOLDER = 'sandbox-placeholder';

const claudeDenies = [
  'Bash(git push *)', 'Bash(gh pr merge *)', 'Bash(*--force*)',
  'Bash(*.env*)', 'Read(**/.env)', 'Read(**/.env.*)',
];
const codexRules = [
  ['git', 'push'], ['gh', 'pr', 'merge'], ['git', ['branch', 'checkout', 'reset', 'tag'], '--force'],
  [['cat', 'sed', 'less', 'head', 'tail'], ['.env', './.env']],
].map((prefix) => `prefix_rule(pattern=${JSON.stringify(prefix)}, decision="forbidden")`).join('\n');

export function scrubDevOutput(text, secrets = []) {
  // #479: Strip terminal colors before matching credentials, including colors between token characters.
  text = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  for (const secret of secrets.filter((value) => typeof value === 'string' && value).sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(secret, '[redacted]');
  }
  return text
    .replace(/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis(?:s)?):\/\/[^\s"'<>]+/gi, '[redacted URL]')
    .replace(/\bhttps?:\/\/[^\s/'"<>]+:[^\s/'"<>]+@[^\s'"<>]+/gi, '[redacted URL]')
    .replace(/\b(?:sk[-_][\w-]{8,}|gh[pousr]_[\w-]{8,}|github_pat_[\w-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|\d{5,}:AA[\w-]{15,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/g, '[redacted]')
    .replace(/\b(Bearer)\s+[\w.~+/=-]+/gi, '$1 [redacted]')
    .replace(/\b([\w-]*(?:api[_-]?key|secret|token|password|passwd))["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, '$1=[redacted]')
    .trim().slice(0, 3000).toWellFormed();
}

export async function devGit(args, { cwd, signal, token, input, consume } = {}) {
  const env = {
    PATH: process.env.PATH, HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', LANG: 'C.UTF-8',
    ...(token && {
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from(`x-access-token:${token}`).toString('base64'),
    }),
  };
  const argv = ['-c', 'core.hooksPath=/dev/null', '-c', 'http.followRedirects=false', ...args];
  if (!consume) return exec('git', argv, { cwd, env, signal, maxBuffer: 8 * 1024 * 1024 });
  // Packed objects can expand beyond execFile's output buffer. Scan them as a stream.
  const child = spawn('git', argv, { cwd, env, signal, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = once(child, 'close');
  try {
    const [[code]] = await Promise.all([closed, pipeline([input], child.stdin), consume(child.stdout)]);
    if (code !== 0) throw new Error('Git object inspection failed');
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed.catch(() => {});
  }
}

async function dependencyMounts(repo, cwd, scratch) {
  const modules = await fs.realpath(path.join(repo, 'node_modules')).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
    return null;
  });
  if (!modules) return [];
  await fs.symlink(modules, path.join(cwd, 'node_modules'), 'dir');
  const view = path.join(scratch, 'dependencies');
  await fs.mkdir(view);
  // #479: Vite writes beside dependencies, so give it private caches while
  // every installed module continues to resolve to the shared read-only copy.
  const caches = new Set(['.vite', '.vite-temp', '.cache']);
  await Promise.all([
    ...[...caches].map((name) => fs.mkdir(path.join(view, name))),
    ...(await fs.readdir(modules)).filter((name) => !caches.has(name)).map((name) =>
      fs.symlink(path.join('/opt/shared/node_modules', name), path.join(view, name))),
  ]);
  return ['--ro-bind', modules, '/opt/shared/node_modules', '--bind', view, modules];
}

async function findExecutable(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute)) {
    try {
      const file = await fs.realpath(path.join(dir, name));
      await fs.access(file, fs.constants.X_OK);
      return file;
    } catch {
      // #479: Ignore missing PATH entries without falling back to a shell.
    }
  }
  throw new Error('Missing dev executable');
}

async function readLogin(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (err) {
    if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(err.code) && !(err instanceof SyntaxError)) throw err;
    return null;
  }
}

function jwtExpiry(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString())?.exp;
  } catch {
    return undefined;
  }
}

async function cliLogin(engine) {
  const home = os.homedir();
  if (engine === 'claude') {
    const config = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
    let expired = false;
    for (const file of [path.join(config, '.credentials.json'), path.join(home, '.claude.json')]) {
      const oauth = (await readLogin(file))?.claudeAiOauth;
      if (typeof oauth?.accessToken !== 'string' || !oauth.accessToken ||
          !Number.isFinite(oauth.expiresAt)) continue;
      if (oauth.expiresAt <= Date.now()) {
        expired = true;
        continue;
      }
      return {
        token: oauth.accessToken, refreshToken: oauth.refreshToken,
      };
    }
    return expired ? { expired: true } : null;
  }
  const config = process.env.CODEX_HOME || path.join(home, '.codex');
  const auth = await readLogin(path.join(config, 'auth.json'));
  const token = auth?.OPENAI_API_KEY;
  if ((!auth?.auth_mode || auth.auth_mode === 'apikey') && typeof token === 'string' && token) {
    return { token };
  }
  const { access_token, id_token, account_id, refresh_token } = auth?.tokens ?? {};
  if ((auth?.auth_mode && auth.auth_mode !== 'chatgpt') ||
      typeof access_token !== 'string' || !access_token || typeof id_token !== 'string' || !id_token) return null;
  const expiry = jwtExpiry(access_token);
  if (Number.isFinite(expiry) && expiry <= Date.now() / 1000) return { expired: true };
  return { token: access_token, idToken: id_token, accountId: account_id, refreshToken: refresh_token, chatgpt: true };
}

function syntheticLogin(engine, login) {
  if (engine === 'claude') return {
    claudeAiOauth: { accessToken: PLACEHOLDER, expiresAt: Date.UTC(2100, 0, 1), scopes: ['user:inference'] },
  };
  if (!login.chatgpt) return { auth_mode: 'apikey', OPENAI_API_KEY: PLACEHOLDER };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = { 'https://api.openai.com/auth': { chatgpt_account_id: login.accountId } };
  const idToken = `${encode({ alg: 'none' })}.${encode(claims)}.`;
  return {
    auth_mode: 'chatgpt', last_refresh: new Date().toISOString(),
    tokens: { access_token: PLACEHOLDER, id_token: idToken, account_id: login.accountId, refresh_token: '' },
  };
}

async function loginMounts(engine, login, scratch, signal) {
  if (!login) return [];
  // #510: The CLI selects an auth mode from synthetic credentials. The broker
  // supplies real authorization only to the selected provider.
  const file = path.join(scratch, 'cli-auth.json');
  await fs.writeFile(file, JSON.stringify(syntheticLogin(engine, login)), { mode: 0o600 });
  const target = engine === 'claude' ? '.claude/.credentials.json' : '.codex/auth.json';
  const mounts = ['--ro-bind', file, '/home/agent/' + target];
  if (login.chatgpt) {
    // #510: Codex requires HTTPS for ChatGPT workspace routing, even on loopback.
    const key = path.join(scratch, 'loopback.key');
    const cert = path.join(scratch, 'loopback.crt');
    await exec('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
      '-addext', 'basicConstraints=critical,CA:FALSE', '-keyout', key, '-out', cert],
      { signal, env: { PATH: process.env.PATH } });
    mounts.push('--ro-bind', key, '/run/loopback.key', '--ro-bind', cert, '/run/loopback.crt');
  }
  return mounts;
}

function agentArgs(engine) {
  if (engine === 'claude') {
    return ['-p', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash',
      '--disallowedTools', ...claudeDenies, '--no-session-persistence'];
  }
  // #479: Bubblewrap contains the entire CLI, including file tools and subprocesses.
  // Codex must use that same sandbox for its tool calls instead of nesting one.
  return ['-a', 'never', 'exec', '--sandbox', 'danger-full-access', '-c', 'web_search="disabled"',
    '-c', 'disable_response_storage=true', '-'];
}

function promptFor(branch, baseline, instruction) {
  return `Work in this OpenTutor worktree on branch ${branch}. Read AGENTS.md and CLAUDE.md.
Follow the repository conventions and run tests and lint. Non-trivial work needs a GitHub issue and PR.
You may commit to this branch and publish it only through the local gateway described below.
Never push to main, force-push, merge, read .env files or credentials, or access production databases.
If publishing is available, use these HTTP operations (the gateway holds the credentials):
- POST "$BOT_DEV_GATEWAY/opentutor/issue" with JSON {"title":"…","body":"…"} to open an issue.
- Create a git bundle with: git bundle create /tmp/dev.bundle ${baseline}..refs/heads/${branch}
- POST "$BOT_DEV_GATEWAY/opentutor/push" with that bundle as the binary request body.
- POST "$BOT_DEV_GATEWAY/opentutor/pr" with JSON {"title":"…","body":"…"} to open a PR from this branch to main.
Finish with a short summary of changes, test results and the PR URL if opened.

Owner instruction:
${instruction}`;
}

function runChild(bwrap, args, { cwd, prompt, signal }) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve({ code: null, output: '' });
    // Bubblewrap's PID 1 can expose its initial environment through /proc.
    const child = spawn(bwrap, args, { cwd, env: {}, shell: false, detached: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    let size = 0;
    let truncated = false;
    child.stdout.on('data', (chunk) => {
      const remaining = OUTPUT_LIMIT - size;
      if (chunk.length > remaining) truncated = true;
      if (remaining <= 0) return;
      chunks.push(chunk.subarray(0, remaining));
      size += Math.min(chunk.length, remaining);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    const stop = () => {
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already exited. */ }
      }
    };
    signal.addEventListener('abort', stop, { once: true });
    child.on('error', () => {});
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      // #479: Drop an incomplete line so a split credential is never sent.
      let output = Buffer.concat(chunks).toString();
      if (truncated) output = output.slice(0, Math.max(0, output.lastIndexOf('\n')));
      resolve({ code, output });
    });
  });
}

export async function runDevAgent({
  id, instruction, signal: cancel, repo, worktrees, engine = 'claude',
  timeoutMs = DEFAULT_TIMEOUT, modelKey, githubToken, githubFork, githubPushToken, secrets = [],
}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = AbortSignal.any([cancel, timeout]);
  const branch = `dev/tg-${id}`;
  let scratch;
  let broker;
  try {
    if (!['claude', 'codex'].includes(engine) || !/^\d{17}-[a-f\d]{8}$/.test(id)) {
      return { status: 'failed', summary: AUTH_HELP };
    }
    const login = modelKey ? null : await cliLogin(engine);
    if (login?.expired) {
      return { status: 'failed', summary: `Your CLI login has expired. Run ${engine} on the host as the bot user to refresh it.` };
    }
    if (!modelKey && !login) return { status: 'failed', summary: AUTH_HELP };
    const [executable, bwrap] = await Promise.all([findExecutable(engine), findExecutable('bwrap')]);
    await fs.mkdir(worktrees, { recursive: true, mode: 0o700 });
    scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'ot-dev-'));
    const authMounts = await loginMounts(engine, login, scratch, signal);
    const runDir = await fs.mkdtemp(path.join(await fs.realpath(worktrees), id + '-'));
    const gitDir = path.join(runDir, 'git');
    const cwd = path.join(runDir, 'worktree');
    // #479: A linked worktree of the bot checkout would expose its Git config,
    // hooks and refs. Link to a private, shallow snapshot of main instead.
    await devGit(['clone', '--bare', '--no-local', '--depth', '1', '--no-tags', '--single-branch',
      '--branch', 'main', '--', repo, gitDir], { signal });
    const { stdout: files } = await devGit(['ls-tree', '-rz', '--name-only', 'refs/heads/main'], { cwd: gitDir, signal });
    if (files.split('\0').some((file) => /(?:^|\/)(?:\.env(?!\.example(?:\/|$))[^/]*|\.netrc|\.npmrc)(?:\/|$)/i.test(file))) {
      return { status: 'failed', summary: 'The source branch contains a tracked credential file.' };
    }
    const { stdout: head } = await devGit(['rev-parse', 'refs/heads/main'], { cwd: gitDir, signal });
    const baseline = head.trim();
    await devGit(['worktree', 'add', '-b', branch, cwd, baseline], { cwd: gitDir, signal });
    const dependencies = await dependencyMounts(repo, cwd, scratch);
    let trustedGit;
    if (githubToken && githubFork && githubPushToken) {
      trustedGit = path.join(scratch, 'publish.git');
      await devGit(['clone', '--bare', '--no-local', '--depth', '1', '--no-tags', '--single-branch',
        '--branch', 'main', '--', gitDir, trustedGit], { signal });
    }
    const socketPath = path.join(scratch, 'broker.sock');
    broker = await openDevBroker({
      engine, modelKey, login, githubToken, githubFork, githubPushToken, repo, branch, baseline, scratch,
      socketPath, signal, trustedGit, git: devGit, secrets,
    });
    const rulesFile = path.join(scratch, 'dev.rules');
    await fs.writeFile(rulesFile, codexRules, { mode: 0o600 });
    const sandboxArgs = [
      '--unshare-all', '--die-with-parent', '--cap-drop', 'ALL', '--clearenv',
      '--ro-bind', '/usr', '/usr', '--ro-bind-try', '/bin', '/bin',
      '--ro-bind-try', '/lib', '/lib', '--ro-bind-try', '/lib64', '/lib64',
      '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
      '--dir', '/home/agent', '--dir', '/etc', '--dir', '/run',
      '--bind', cwd, cwd, '--bind', gitDir, gitDir,
      ...dependencies,
      '--ro-bind', executable, `/opt/bin/${engine}`,
      '--ro-bind', process.execPath, '/opt/bin/node',
      '--ro-bind', bridge, '/opt/bridge.mjs',
      '--ro-bind', socketPath, '/run/opentutor-dev.sock',
      '--ro-bind', rulesFile, '/home/agent/.codex/rules/default.rules',
      ...authMounts,
      '--setenv', 'PATH', '/opt/bin:/usr/bin:/bin',
      '--setenv', 'HOME', '/home/agent', '--setenv', 'CODEX_HOME', '/home/agent/.codex',
      '--setenv', 'SHELL', '/bin/bash', '--setenv', 'LANG', 'C.UTF-8',
      '--setenv', 'GIT_CONFIG_NOSYSTEM', '1', '--setenv', 'GIT_TERMINAL_PROMPT', '0',
      '--setenv', 'GIT_AUTHOR_NAME', 'OpenTutor Dev', '--setenv', 'GIT_AUTHOR_EMAIL', 'opentutor-dev@users.noreply.github.com',
      '--setenv', 'GIT_COMMITTER_NAME', 'OpenTutor Dev', '--setenv', 'GIT_COMMITTER_EMAIL', 'opentutor-dev@users.noreply.github.com',
      '--setenv', 'DISABLE_TELEMETRY', '1', '--chdir', cwd,
      '--', '/opt/bin/node', '/opt/bridge.mjs', `/opt/bin/${engine}`, '/run/opentutor-dev.sock',
      login?.chatgpt ? 'chatgpt' : login ? 'login' : 'key', ...agentArgs(engine),
    ];
    const { code, output } = await runChild(bwrap, sandboxArgs, { cwd, prompt: promptFor(branch, baseline, instruction), signal });
    if (!signal.aborted) {
      const status = code === 0 ? 'completed' : 'failed';
      const clean = scrubDevOutput(output, [...secrets, modelKey, login?.token, login?.idToken, login?.refreshToken, githubToken, githubPushToken]);
      const prUrl = broker.prUrl;
      const summary = prUrl && !clean.includes(prUrl) ? `${clean}\n\nPR: ${prUrl}`.trim() : clean;
      return { status, summary: summary || (code === 0 ? '' : 'The isolated agent exited before providing a summary.') };
    }
  } catch {
    if (!signal.aborted) return { status: 'failed', summary: 'Could not start the isolated dev run.' };
  } finally {
    await broker?.close();
    if (scratch) {
      // #479, #510: Keep the worktree for inspection and discard broker and login artifacts.
      await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
    }
  }
  return { status: cancel.aborted ? 'stopped' : 'timedOut', summary: broker?.prUrl || '' };
}
