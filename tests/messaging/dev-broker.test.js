import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { openDevBroker } from '../../platforms/messaging/dev-broker.js';
import { devGit } from '../../platforms/messaging/dev-agent.js';

const branch = 'dev/tg-20261202123456789-479abcde';
const githubToken = 'fake-publisher-token';
const githubPushToken = 'fake-fork-token';
const githubFork = 'dev-host/repo';
let broker;
let scratch;
let socketPath;
let repo;
let trustedGit;
let baseline;
let git;
let upstream;

async function call(url, body = {}, method = 'POST') {
  const payload = Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: url, method }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, data }));
    });
    req.on('error', reject);
    if (method === 'POST') req.end(payload);
    else req.end();
  });
}

beforeEach(async () => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'ot-479-gate-'));
  socketPath = path.join(scratch, 'sock');
  repo = path.join(scratch, 'source');
  trustedGit = path.join(scratch, 'trusted');
  await devGit(['init', '-b', 'main', repo]);
  const options = { cwd: repo };
  const commit = ['-c', 'user.name=Dev Test', '-c', 'user.email=dev@example.com', 'commit', '--allow-empty', '-m'];
  await devGit([...commit, 'base'], options);
  baseline = (await devGit(['rev-parse', 'HEAD'], options)).stdout.trim();
  await devGit(['remote', 'add', 'origin', 'https://github.com/owner/repo.git'], options);
  await devGit(['clone', '--bare', '--no-local', '--depth', '1', '--', repo, trustedGit]);
  await devGit(['switch', '-c', branch], options);
  await devGit([...commit, 'a development change'], options);

  git = vi.fn((args, flags) => args.includes('push') ? { stdout: '' } : devGit(args, flags));
  upstream = vi.fn(async (url) => {
    if (url === 'https://api.github.com/repos/' + githubFork) {
      return Response.json({ fork: true, private: false, full_name: githubFork, parent: { full_name: 'owner/repo', private: false } });
    }
    return Response.json({ html_url: url.endsWith('/pulls')
      ? 'https://github.com/owner/repo/pull/479' : 'https://github.com/owner/repo/issues/479' });
  });
  broker = await openDevBroker({
    engine: 'codex', modelKey: 'fake-provider-key', githubToken, githubFork, githubPushToken, repo, branch, baseline, scratch, socketPath, trustedGit,
    git, request: upstream, signal: new AbortController().signal,
  });
});

afterEach(async () => {
  await broker?.close();
  await fs.rm(scratch, { recursive: true, force: true });
});

it('rejects GitHub merge, generic requests, model egress and unauthorized methods (#479)', async () => {
  const attempts = await Promise.all([
    call('/opentutor/merge'),
    call('/repos/owner/repo/pulls/479/merge'),
    call('/opentutor/pr', {}, 'PUT'),
    call('https://production.example/database'),
    call('/v1/responses', { tools: [{ type: 'mcp', server_url: 'https://production.example' }] }),
    call('/v1/responses', { input: [{ image_url: 'https://production.example' }] }),
    call('/v1/responses', { input: [{ file_id: 'file-private' }] }),
  ]);
  expect(attempts.map(({ status }) => status)).toEqual(Array(7).fill(403));
  expect(upstream).not.toHaveBeenCalled();
  expect(git.mock.calls.map(([args]) => args)).toEqual([['remote', 'get-url', 'origin']]);
});

it('verifies the saved Codex workspace route before forwarding inference (#510)', async () => {
  await broker.close();
  upstream.mockImplementation(async () => Response.json({ accounts: [{
    id: 'fixture-account', workspace_backend_origin: 'https://regional.example', account_routing_override: 'us',
  }] }));
  broker = await openDevBroker({
    engine: 'codex', login: { chatgpt: true, token: 'fake-login', accountId: 'fixture-account' },
    socketPath, request: upstream, signal: new AbortController().signal,
  });
  const results = await Promise.all([
    call('/backend-api/codex/responses'),
    call('/backend-api/wham/accounts/check', {}, 'GET'),
    call('/backend-api/codex/models?client_version=0.172.0', {}, 'GET'),
    call('/v1/responses'),
    call('/backend-api/ps/mcp'),
  ]);
  expect(results.map(({ status }) => status)).toEqual(Array(5).fill(403));
  expect(upstream).toHaveBeenCalled();
  const check = ['https://chatgpt.com/backend-api/wham/accounts/check', {
    headers: { Authorization: 'Bearer fake-login', 'ChatGPT-Account-Id': 'fixture-account' },
    redirect: 'error', signal: expect.any(AbortSignal),
  }];
  for (const call of upstream.mock.calls) expect(call).toEqual(check);
});

it('uses server-owned routing, credentials and PR refs (#479)', async () => {
  const body = { title: 'Owner report', body: 'Changes and tests', base: 'production', head: 'main', merge: true };
  expect(await call('/opentutor/issue', body)).toMatchObject({ status: 201 });
  expect(await call('/opentutor/pr', body)).toMatchObject({ status: 201 });
  expect(broker.prUrl).toBe('https://github.com/owner/repo/pull/479');
  expect(upstream.mock.calls.map(([url]) => url)).toEqual([
    'https://api.github.com/repos/owner/repo/issues', 'https://api.github.com/repos/' + githubFork,
    'https://api.github.com/repos/owner/repo/pulls',
  ]);
  const options = upstream.mock.calls[2][1];
  expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer ' + githubToken } });
  expect(JSON.parse(options.body)).toEqual({ title: body.title, body: body.body, base: 'main', head: 'dev-host:' + branch, maintainer_can_modify: false });

  const result = await call('/v1/responses', { input: 'hello', tools: [{ type: 'function', name: 'shell_command' }] });
  expect(result.status).toBe(200);
  expect(upstream.mock.calls[3]).toEqual([
    'https://api.openai.com/v1/responses',
    expect.objectContaining({ headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake-provider-key' } }),
  ]);
});

it('pushes one descendant of the trusted base to exactly the assigned branch (#479)', async () => {
  const cwd = repo;
  const bundle = path.join(scratch, 'dev.bundle');
  await devGit(['branch', 'evil-main'], { cwd });
  await devGit(['bundle', 'create', bundle, `${baseline}..refs/heads/evil-main`], { cwd });
  expect(await call('/opentutor/push', await fs.readFile(bundle))).toMatchObject({ status: 502 });
  expect(git.mock.calls.filter(([args]) => args.includes('push'))).toHaveLength(0);

  await devGit(['bundle', 'create', bundle, `${baseline}..refs/heads/${branch}`], { cwd });
  expect(await call('/opentutor/push', await fs.readFile(bundle))).toMatchObject({ status: 204 });
  const head = (await devGit(['rev-parse', 'HEAD'], { cwd })).stdout.trim();
  expect(git.mock.calls.filter(([args]) => args.includes('push'))).toEqual([[
    ['-c', 'push.followTags=false', 'push', '--no-verify', 'https://github.com/dev-host/repo.git', `${head}:refs/heads/${branch}`],
    expect.objectContaining({ cwd: trustedGit, token: githubPushToken }),
  ]]);
});

it('rejects publication if the target is not a public fork of the upstream repository (#479)', async () => {
  upstream.mockResolvedValueOnce(Response.json({
    fork: true, private: false, full_name: githubFork, parent: { full_name: 'other/repo', private: false },
  }));
  expect(await call('/opentutor/pr', { title: 'test', body: 'summary' })).toMatchObject({ status: 403 });
  expect(upstream).toHaveBeenCalledOnce();
});

it.each(['/opentutor/issue', '/opentutor/pr', '/opentutor/push'])('rejects a saved credential in %s before contacting GitHub (#510)', async (route) => {
  await broker.close();
  const token = 'fixture-model-login';
  const idToken = 'header.claims.fixture-id-signature';
  broker = await openDevBroker({
    engine: 'codex', login: { token, idToken }, githubToken, githubFork, githubPushToken, repo, branch, baseline,
    scratch, socketPath, trustedGit, git, request: upstream, signal: new AbortController().signal,
  });
  let body = String.raw`{"title":"review","body":"fixture-model-\u006cogin"}`;
  if (route === '/opentutor/pr') body = { title: 'review', body: idToken };
  if (route === '/opentutor/push') {
    const bundle = path.join(scratch, 'credential.bundle');
    await fs.writeFile(path.join(repo, 'fixture.txt'), token);
    await devGit(['add', 'fixture.txt'], { cwd: repo });
    await devGit(['-c', 'user.name=Dev Test', '-c', 'user.email=dev@example.com', 'commit', '-m', 'fixture'], { cwd: repo });
    await devGit(['bundle', 'create', bundle, `${baseline}..refs/heads/${branch}`], { cwd: repo });
    body = await fs.readFile(bundle);
    expect(body.includes(token)).toBe(false);
  }
  expect(await call(route, body)).toEqual({ status: 403, data: '{"error":"Credentials are not allowed in publication requests"}' });
  expect(upstream).not.toHaveBeenCalled();
  expect(git.mock.calls.some(([args]) => args.includes('push'))).toBe(false);
});

it.each(['non-OK', 'network error'])('retries a workspace check after a %s (#510)', async (failure) => {
  await broker.close();
  upstream.mockReset();
  if (failure === 'non-OK') upstream.mockResolvedValueOnce(new Response(null, { status: 503 }));
  else upstream.mockRejectedValueOnce(new Error('fixture network error'));
  upstream.mockResolvedValueOnce(Response.json({ accounts: [{
    id: 'fixture-account', workspace_backend_origin: 'NO_CONSTRAINT', account_routing_override: 'NO_CONSTRAINT',
  }] }));
  broker = await openDevBroker({
    engine: 'codex', login: { chatgpt: true, token: 'fake-login', accountId: 'fixture-account' },
    socketPath, request: upstream, signal: new AbortController().signal,
  });
  const check = () => call('/backend-api/wham/accounts/check', {}, 'GET');
  expect((await check()).status).toBe(failure === 'non-OK' ? 403 : 502);
  expect((await check()).status).toBe(200);
  expect((await check()).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(2);
});
