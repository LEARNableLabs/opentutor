import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import http from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { runDevAgent, scrubDevOutput } from '../../scripts/bot/dev-agent.js';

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

it('redacts known credentials and token shapes before limiting the reply (#479)', () => {
  const output = scrubDevOutput(
    'password=hunter2 12345678:AAabcdfefgabcdefg ghp_1234567898765432 Bearer test.abc token=hello\n' +
    'fictitious-secret postgresql://username:secret@remote.example/db sk-\x1b[31mcoloredsecret123\x1b[0m\n' + 'long '.repeat(1000), ['fictitious-secret'],
  );
  expect(output).not.toMatch(/hunter2|abcdfef|ghp_|test\.abc|hello|fictitious-secret|remote\.example|coloredsecret123/);
  expect(output.length).toBe(3000);
});
