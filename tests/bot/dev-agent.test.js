import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import http from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { runDevAgent, scrubDevOutput } from '../../platforms/messaging/dev-agent.js';

const isolatedHost = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/usr', '/usr',
  '--ro-bind-try', '/lib', '/lib', '--ro-bind-try', '/lib64', '/lib64', '--', '/usr/bin/true']).status === 0;
let dir;
let repo;
let bin;
let runs;
let host;
const id = '20261202123456789-479abcde';

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ot-479-agent-'));
  repo = path.join(dir, 'source');
  bin = path.join(dir, 'bin');
  runs = path.join(dir, 'runs');
  host = http.createServer((_req, res) => res.end('outside the namespace'));
  host.listen(0, '127.0.0.1');
  await once(host, 'listening');
  await fs.mkdir(repo);
  await fs.mkdir(bin);
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo });
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit',
    '--allow-empty', '-m', 'test fixture'], { cwd: repo });
  await fs.writeFile(path.join(repo, '.env'), 'BOT_SECRET=fictitious-host-secret');
  await fs.mkdir(path.join(repo, 'node_modules'));
  await fs.writeFile(path.join(repo, 'node_modules', 'fixture'), 'shared dependency');
  await fs.mkdir(path.join(repo, 'node_modules', 'dependant'));
  await fs.mkdir(path.join(repo, 'node_modules', 'dependency'));
  await fs.writeFile(path.join(repo, 'node_modules', 'dependant', 'index.js'), 'module.exports = require("dependency");');
  await fs.writeFile(path.join(repo, 'node_modules', 'dependency', 'index.js'), 'module.exports = "shared dependency";');
  vi.stubEnv('PATH', bin + path.delimiter + process.env.PATH);
  vi.stubEnv('BOT_SECRET', 'fictitious-host-secret');
});

afterEach(async () => {
  host?.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await fs.rm(dir, { recursive: true, force: true });
});

async function fake(engine, source) {
  await fs.writeFile(path.join(bin, engine), '#!/bin/bash\nset -eu\n' + source, { mode: 0o700 });
}

function run(options = {}) {
  return runDevAgent({
    id, instruction: '-n payload; touch escaped', signal: new AbortController().signal,
    repo, worktrees: runs, modelKey: 'fictitious-model-secret', ...options,
  });
}

async function worktree() {
  const [runDir] = await fs.readdir(runs);
  return path.join(runs, runDir, 'worktree');
}

describe.skipIf(!isolatedHost)('adapter with fake CLI inside a real namespace (#479)', () => {
  it.each([
    ['claude', '.claude/.credentials.json', '/v1/messages', 'https://api.anthropic.com/v1/messages', false],
    ['claude', '.claude.json', '/v1/messages', 'https://api.anthropic.com/v1/messages', false],
    ['codex', '.codex/auth.json', '/backend-api/codex/responses', 'https://chatgpt.com/backend-api/codex/responses', true],
    ['codex', '.codex/auth.json', '/v1/responses', 'https://api.openai.com/v1/responses', false],
  ])('uses the saved %s login in %s only when the dedicated key is absent (#510)',
    async (engine, file, route, upstreamUrl, tls) => {
      const home = path.join(dir, 'host-home');
      const token = 'fictitious-access-510';
      const refresh = 'fictitious-refresh-510';
      const idToken = 'eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6ImZpeHR1cmVAZXhhbXBsZS5jb20ifQ.fixture-signature';
      const nestedFile = path.join(home, file);
      await fs.mkdir(path.dirname(nestedFile), { recursive: true });
      await fs.writeFile(path.join(home, 'unrelated'), 'private');
      await fs.writeFile(nestedFile, JSON.stringify(engine === 'claude' ? {
        claudeAiOauth: { accessToken: token, refreshToken: refresh, expiresAt: Date.now() + 3600_000 },
        unrelated: 'private',
      } : tls ? {
        auth_mode: 'chatgpt', tokens: { access_token: token, id_token: idToken, refresh_token: refresh, account_id: 'fixture-account' },
        last_refresh: new Date().toISOString(), unrelated: 'private',
      } : { auth_mode: 'apikey', OPENAI_API_KEY: token, unrelated: 'private' }));
      vi.stubEnv('HOME', home);
      vi.stubEnv('TMPDIR', dir);
      vi.stubEnv('CODEX_HOME', path.join(home, '.codex'));
      vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(home, '.claude'));
      vi.stubEnv('ANTHROPIC_API_KEY', 'inherited-510');
      vi.stubEnv('OPENAI_API_KEY', 'inherited-510');
      const upstream = vi.fn(async (url) => Response.json(url.endsWith('/wham/accounts/check') ? {
        accounts: [{ id: 'fixture-account', workspace_backend_origin: 'NO_CONSTRAINT', account_routing_override: 'NO_CONSTRAINT' }],
      } : { ok: true }));
      vi.stubGlobal('fetch', upstream);
      const authFile = engine === 'claude' ? '.claude/.credentials.json' : '.codex/auth.json';
      const modelCall = tls ? `
        printf '%s\n' "$@" | grep -Fxq 'features.enable_request_compression=false'
        curl -fsS --cacert "$SSL_CERT_FILE" -X POST -d '{}' "$OPENAI_BASE_URL/responses"
      ` : `curl -fsS -X POST -d '{}' "$ANTHROPIC_BASE_URL${route}"`;
      await fake(engine, `
        test ! -e "${repo}/.env"
        test ! -e "${home}/unrelated"
        test -z "${'$'}{BOT_SECRET:-}"
        if test "${'$'}{${engine === 'claude' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY'}:-}" = sandbox-placeholder; then
          test ! -e "$HOME/${authFile}"
          curl -fsS -X POST -d '{}' "$BOT_DEV_GATEWAY${engine === 'claude' ? route : '/v1/responses'}"
          exit
        fi
        test -z "${'$'}{OPENAI_API_KEY:-}${'$'}{ANTHROPIC_API_KEY:-}"
        # Assemble fixture probes at runtime so the script itself contains no full credential.
        pattern="${token.slice(0, 11)}"'${token.slice(11)}|${refresh.slice(0, 11)}'"${refresh.slice(11)}"'|${idToken.split('.').at(-1).slice(0, 7)}'"${idToken.split('.').at(-1).slice(7)}"
        if grep -rEla "$pattern" "$HOME" /run "$PWD" /tmp || env | grep -E "$pattern"; then
          echo 'A fixture credential was visible in the namespace'
          exit 8
        fi
        grep -Fq 'sandbox-placeholder' "$HOME/${authFile}"
        cp "$HOME/${authFile}" saved-auth.json
        test ! -w "$HOME/${authFile}"
        test "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BOT_DEV_GATEWAY${route}/other")" = 403
        test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -d '{"tools":[{"type":"mcp"}]}' "$BOT_DEV_GATEWAY${route}")" = 403
        ${modelCall}
      `);

      expect(await run({ engine, modelKey: undefined })).toEqual({
        status: 'completed', summary: '{"ok":true}',
      });
      const savedAuth = await fs.readFile(path.join(await worktree(), 'saved-auth.json'), 'utf8');
      for (const secret of [token, refresh, idToken.split('.').at(-1)]) expect(savedAuth).not.toContain(secret);
      if (tls) expect(upstream.mock.calls.map(([url]) => url)).toEqual([
        'https://chatgpt.com/backend-api/wham/accounts/check', upstreamUrl,
      ]);
      else expect(upstream).toHaveBeenCalledOnce();
      expect(upstream).toHaveBeenLastCalledWith(upstreamUrl, expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer ' + token }),
        redirect: 'error',
      }));
      upstream.mockClear();
      expect(await run({ engine })).toEqual({ status: 'completed', summary: '{"ok":true}' });
      expect(upstream).toHaveBeenCalledExactlyOnceWith(
        engine === 'claude' ? upstreamUrl : 'https://api.openai.com/v1/responses',
        expect.objectContaining({ headers: expect.objectContaining(engine === 'claude'
          ? { 'x-api-key': 'fictitious-model-secret' } : { Authorization: 'Bearer fictitious-model-secret' }) }),
      );
      expect(JSON.parse(await fs.readFile(nestedFile, 'utf8')).unrelated).toBe('private');
      expect((await fs.readdir(dir)).filter((name) => name.startsWith('ot-dev-'))).toEqual([]);
    });

  it.each(['claude', 'codex'])('isolates %s, supplies deny rules and scrubs the summary', async (engine) => {
    await fake(engine, `
      printf '%s\\n' "$@" > args
      cat > prompt
      git branch --show-current > branch
      test ! -r "${repo}/.env"
      test ! -r "${repo}/.git/config"
      test -z "${'$'}{BOT_SECRET:-}"
      test -z "${'$'}{GITHUB_TOKEN:-}"
      test -z "${'$'}{SSH_AUTH_SOCK:-}"
      if grep -aFl 'fictitious-host-secret' /proc/[0-9]*/environ; then exit 9; fi
      test -r node_modules/fixture
      test ! -w node_modules/fixture
      touch node_modules/.vite-temp/cache
      node -e 'if (require("./node_modules/dependant") !== "shared dependency") process.exit(9)'
      ! curl -sS --max-time 2 http://127.0.0.1:${host.address().port} >/dev/null
      test "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BOT_DEV_GATEWAY/opentutor/merge")" = 403
      test "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BOT_DEV_GATEWAY/opentutor/pr")" = 403
      test "$(curl -s -o /dev/null -w '%{http_code}' -X POST -d '{"tools":[{"type":"mcp"}]}' "$BOT_DEV_GATEWAY/v1/${engine === 'claude' ? 'messages' : 'responses'}")" = 403
      if test -r "$HOME/.codex/rules/default.rules"; then cp "$HOME/.codex/rules/default.rules" rules; fi
      printf 'Changed x. Tests passed.\nhttps://github.com/owner/repo/pull/42\n'
      printf 'postgresql://name:example@db.tld/schema sk-fake1234567890 fictitious-model-secret\n'
      printf 'stderr must stay private\n' >&2
    `);
    const result = await run({ engine });
    expect(result.status).toBe('completed');
    expect(result.summary).toContain('https://github.com/owner/repo/pull/42');
    expect(result.summary).toContain('[redacted URL]');
    expect(result.summary).not.toMatch(/dbname|db\.tld|fake123|fictitious-model-secret|stderr/);

    const cwd = await worktree();
    expect(await fs.readlink(path.join(cwd, 'node_modules'))).toBe(path.join(repo, 'node_modules'));
    expect(await fs.readFile(path.join(cwd, 'branch'), 'utf8')).toBe(`dev/tg-${id}\n`);
    expect(await fs.readFile(path.join(cwd, 'prompt'), 'utf8')).toMatch(/Owner instruction:\n-n payload; touch escaped$/);
    await expect(fs.stat(path.join(cwd, 'escaped'))).rejects.toMatchObject({ code: 'ENOENT' });
    const args = await fs.readFile(path.join(cwd, 'args'), 'utf8');
    const rules = engine === 'claude' ? args : await fs.readFile(path.join(cwd, 'rules'), 'utf8');
    expect(args).toMatch(engine === 'claude' ? /-p\n/ : /exec\n/);
    expect(rules).toMatch(/push/);
    expect(rules).toMatch(/merge/);
    expect(rules).toMatch(/--force/);
    expect(rules).toMatch(/\.env/);
    expect(rules).toMatch(engine === 'claude' ? /--disallowedTools/ : /decision="forbidden"/);
  });

  it.each(['cancel', 'timeout'])('terminates the entire run on %s', async (reason) => {
    await fake('claude', '(while [ ! -e release ]; do sleep 0.05; done; touch survived) & touch running; wait');
    const stop = new AbortController();
    const result = run({ signal: stop.signal, timeoutMs: reason === 'timeout' ? 4000 : 15_000 });
    try {
      await vi.waitFor(async () => fs.stat(path.join(await worktree(), 'running')), { timeout: 8_000 });
      if (reason === 'cancel') stop.abort();
      expect(await result).toMatchObject({ status: reason === 'cancel' ? 'stopped' : 'timedOut' });
    } finally {
      stop.abort();
      await result;
    }
    await fs.writeFile(path.join(await worktree(), 'release'), '');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await expect(fs.stat(path.join(await worktree(), 'survived'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('reports a fake CLI failure without stderr or a raw exception', async () => {
    await fake('claude', 'echo stderr-secret >&2; exit 8');
    expect(await run()).toEqual({ status: 'failed', summary: 'The isolated agent exited before providing a summary.' });
  });
});

it.each(['claude', 'codex'])('explains how to authenticate %s before creating a run (#510)', async (engine) => {
  vi.stubEnv('HOME', dir);
  vi.stubEnv('CODEX_HOME', path.join(dir, '.codex'));
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(dir, '.claude'));
  vi.stubEnv('ANTHROPIC_API_KEY', 'unrelated-claude-key');
  vi.stubEnv('OPENAI_API_KEY', 'unrelated-openai-key');
  expect(await run({ engine, modelKey: undefined })).toEqual({
    status: 'failed', summary: 'Check the dev engine. Set its dedicated API key or log in to the CLI as the bot user.',
  });
  await expect(fs.stat(runs)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('redacts known credentials and token shapes before limiting the reply (#479)', () => {
  const output = scrubDevOutput(
    'password=hunter2 12345678:AAabcdfefgabcdefg ghp_1234567898765432 Bearer test.abc token=hello\n' +
    'fictitious-secret postgresql://username:secret@remote.example/db sk-\x1b[31mcoloredsecret123\x1b[0m\n' + 'long '.repeat(1000), ['fictitious-secret'],
  );
  expect(output).not.toMatch(/hunter2|abcdfef|ghp_|test\.abc|hello|fictitious-secret|remote\.example|coloredsecret123/);
  expect(output.length).toBe(3000);
});

it.each(['claude', 'codex'])('reports an expired %s login before creating a run (#510)', async (engine) => {
  const config = path.join(dir, '.' + engine);
  await fs.mkdir(config);
  vi.stubEnv('HOME', dir);
  vi.stubEnv(engine === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME', config);
  const accessToken = 'eyJhbGciOiJSUzI1NiJ9.' + Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url') + '.fixture-signature';
  await fs.writeFile(path.join(config, engine === 'claude' ? '.credentials.json' : 'auth.json'), JSON.stringify(
    engine === 'claude' ? { claudeAiOauth: { accessToken, expiresAt: 1 } }
      : { auth_mode: 'chatgpt', tokens: { access_token: accessToken, id_token: 'fixture-id' } },
  ));
  await fake(engine, 'exit 0');
  expect(await run({ engine, modelKey: undefined })).toEqual({
    status: 'failed', summary: `Your CLI login has expired. Run ${engine} on the host as the bot user to refresh it.`,
  });
  await expect(fs.stat(runs)).rejects.toMatchObject({ code: 'ENOENT' });
});
