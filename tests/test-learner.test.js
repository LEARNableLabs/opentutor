import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localOrigin, run } from '../scripts/test-learner.js';
import { accountHandler } from '../api/account.js';

// #196: test learners are created and removed on this computer only.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = { OPENTUTOR_ADMIN_PASSWORD: 'test-learner-admin' };
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

describe('test-learner URL guard (#196)', () => {
  it.each([
    ['http://localhost:3000', 'http://localhost:3000'],
    ['http://LOCALHOST:3000/learn.html?x=1', 'http://localhost:3000'],
    ['https://localhost', 'https://localhost'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
    ['http://127.9.8.7', 'http://127.9.8.7'],
    ['http://[::1]:3000', 'http://[::1]:3000'],
    ['http://2130706433', 'http://127.0.0.1'], // the same address, spelled as a number
  ])('accepts %s', (value, origin) => expect(localOrigin(value)).toBe(origin));

  it.each([
    'https://opentutor-gg.vercel.app',
    'https://abcdefgh.supabase.co',
    'http://localhost.example.com',
    'http://127.0.0.1.nip.io',
    'http://localhost@example.com',
    'http://example.com/localhost',
    'http://example.com#@localhost',
    'http://user:pw@localhost',
    'http://0.0.0.0:3000',
    'http://192.168.1.20:3000',
    'http://10.0.0.1',
    'http://[::ffff:8.8.8.8]',
    'ftp://localhost',
    'file:///etc/passwd',
    'localhost:3000',
    '',
    undefined,
  ])('refuses %s', (value) => expect(() => localOrigin(value)).toThrow());

  it('sends nothing, the admin password included, when the URL is not local', async () => {
    const fetchImpl = vi.fn();
    for (const command of ['create', 'reset', 'remove'])
      await expect(run([command, 'test-ada', '--url', 'https://example.com'], { env, fetchImpl })).rejects.toThrow(/local server/);
    await expect(run(['remove', 'test-ada', '--url'], { env, fetchImpl })).rejects.toThrow(/full URL/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(['ada', 'acct-1', 'test-', 'Test-ada', 'test-*', 'test-a&id=ada', 'test-../ada', `test-${'a'.repeat(60)}`, undefined])(
    'refuses the id %s before any request',
    async (id) => {
      const fetchImpl = vi.fn();
      await expect(run(['remove', id], { env, fetchImpl })).rejects.toThrow(/test-/);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it('needs the admin password and exactly one id', async () => {
    const fetchImpl = vi.fn();
    await expect(run(['create', 'test-ada'], { env: {}, fetchImpl })).rejects.toThrow(/OPENTUTOR_ADMIN_PASSWORD/);
    await expect(run(['remove', 'test-ada', 'test-ben'], { env, fetchImpl })).rejects.toThrow(/Usage/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  // Node 22.21+ and 24 honour this setting, with no loopback exception of their own.
  it.each(['127.0.0.1', 'localhost'])('keeps the admin password for %s away from an environment proxy', async (host) => {
    const direct = [];
    const proxied = [];
    const target = http.createServer((req, res) => {
      direct.push(req.headers.authorization);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end('{"token":"otst_direct"}');
    });
    // Accepts any tunnel and answers the request inside it, recording what it was sent.
    const proxy = http.createServer((req, res) => { proxied.push(req.headers.authorization); res.end(); });
    proxy.on('connect', (req, socket) => {
      socket.write('HTTP/1.1 200 OK\r\n\r\n');
      socket.once('data', (chunk) => {
        proxied.push(String(chunk));
        socket.end('HTTP/1.1 502 Bad Gateway\r\ncontent-length: 0\r\nconnection: close\r\n\r\n');
      });
    });
    const port = await listen(target);
    const proxyUrl = `http://127.0.0.1:${await listen(proxy)}`;
    try {
      const child = spawn(process.execPath, ['scripts/test-learner.js', 'create', 'test-ada', '--url', `http://${host}:${port}`], {
        cwd: ROOT,
        env: { PATH: process.env.PATH, ...env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl },
      });
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; });
      const code = await new Promise((resolve) => child.on('close', resolve));
      expect(proxied).toEqual([]);
      expect(direct).toEqual([`Bearer ${env.OPENTUTOR_ADMIN_PASSWORD}`]);
      expect(code).toBe(0);
      expect(out).toContain('otst_direct');
    } finally {
      target.close();
      proxy.close();
    }
  });

  it('does not follow a local server that redirects elsewhere', async () => {
    let reached = 0;
    const other = http.createServer((req, res) => { reached++; res.end('{}'); });
    const otherPort = await listen(other);
    const redirect = http.createServer((req, res) => {
      res.writeHead(307, { Location: `http://127.0.0.1:${otherPort}/` });
      res.end();
    });
    const port = await listen(redirect);
    try {
      await expect(run(['remove', 'test-ada', '--url', `http://127.0.0.1:${port}`], { env })).rejects.toThrow(/No usable answer/);
      expect(reached).toBe(0);
    } finally {
      other.close();
      redirect.close();
    }
  });
});

describe('test-learner against the real local server (#196)', () => {
  let child, base, dataDir;
  const lines = [];
  const cli = (command, id) => run([command, id, '--url', base], { env, log: (line) => lines.push(line) });
  const token = async (command, id) => {
    lines.length = 0;
    await cli(command, id);
    return lines.join('\n').match(/otst_\S+/)[0];
  };
  const call = (credential, route, body) => fetch(base + route, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${credential}` },
    body: body && JSON.stringify(body),
  });

  beforeAll(async () => {
    const probe = net.createServer();
    const port = await listen(probe);
    await new Promise((resolve) => probe.close(resolve));
    base = `http://127.0.0.1:${port}`;
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-test-learner-'));
    // Explicit env only: a checkout's .env holds production keys.
    child = spawn(process.execPath, ['platforms/web/server.js'], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH, ...env, OPENTUTOR_PASSWORD: 'test-learner-shared', OPENTUTOR_LLM: 'ollama',
        OPENTUTOR_HOST: '127.0.0.1', OPENTUTOR_PORT: String(port), OPENTUTOR_DATA_DIR: dataDir,
      },
    });
    await new Promise((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; if (out.includes('running at')) resolve(); });
      child.on('exit', (code) => reject(new Error(`server exited ${code}: ${out}`)));
    });
  }, 30_000);

  afterAll(() => {
    child?.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('creates two isolated learners, resets one and removes exactly the one named', async () => {
    const ada = await token('create', 'test-ada');
    const ben = await token('create', 'test-ben');
    await expect(cli('create', 'test-ada')).rejects.toThrow(/already exists/);

    expect((await call(ada, '/api/user', { name: 'Ada marker' })).status).toBe(200);
    const profile = async (credential) => (await call(credential, '/api/user')).text();
    expect(await profile(ada)).toContain('Ada marker');
    expect(await profile(ben)).not.toContain('Ada marker');

    const fresh = await token('reset', 'test-ada');
    expect((await call(ada, '/api/user')).status).toBe(401);
    expect(await profile(fresh)).not.toContain('Ada marker');

    await cli('remove', 'test-ada');
    expect((await call(fresh, '/api/user')).status).toBe(401);
    expect((await call(ben, '/api/user')).status).toBe(200);
    await expect(cli('remove', 'test-ada')).rejects.toThrow(/404/);
    // reset also creates a learner that is not there yet.
    await token('reset', 'test-ada');
  });

  it('reports a wrong admin password without printing it', async () => {
    const error = await run(['create', 'test-eve', '--url', base], { env: { OPENTUTOR_ADMIN_PASSWORD: 'wrong-secret' } })
      .catch((err) => err);
    expect(error.message).toMatch(/401/);
    expect(error.message).not.toContain('wrong-secret');
  });
});

describe('plus aliases (#196)', () => {
  it('passes each alias to Supabase Auth unchanged, so Auth decides whether they are separate users', async () => {
    vi.stubEnv('SUPABASE_URL', 'http://supabase.test');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'server-secret');
    const signUp = vi.fn(async () => ({ data: { session: null }, error: null }));
    const handler = accountHandler({ getStore: async () => ({}), clientFactory: () => ({ auth: { signUp } }) });
    const emails = ['box+signup@example.test', 'box+Mobile@example.test'];
    for (const email of emails) {
      const res = { setHeader() {}, status() { return this; }, json() { return this; } };
      await handler({
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
        body: { action: 'signup', ageStatement: true, email: ` ${email} `, password: 'a-long-test-password' },
      }, res);
    }
    expect(signUp.mock.calls.map(([args]) => args.email)).toEqual(emails);
    vi.unstubAllEnvs();
  });
});
