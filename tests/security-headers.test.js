import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// #172: no page may be framed by another site (clickjacking on account actions),
// sniffed into another content type, or leak its full URL as a referrer. Vercel
// reads vercel.json and the standalone server sets its own headers.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: https://upload.wikimedia.org; media-src 'self'; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; connect-src 'self' https://en.wikipedia.org https://export.arxiv.org; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

// #54: Vercel's static headers cannot read the deployment's visual provider.
const VIDEO_CSP = EXPECTED['content-security-policy'].replace("media-src 'self'", "media-src 'self' https://fal.media https://*.fal.media");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { await fetch(url); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error(`server did not come up on ${url}`);
}

describe('vercel.json', () => {
  it('sends the headers on every path', () => {
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const all = (config.headers || []).find((h) => h.source === '/(.*)');
    const sent = Object.fromEntries((all?.headers || []).map(({ key, value }) => [key.toLowerCase(), value]));
    expect(sent).toMatchObject({ ...EXPECTED, 'content-security-policy': VIDEO_CSP });
  });
});

describe('local server', () => {
  let child, base, dataDir;

  beforeAll(async () => {
    const port = await getFreePort();
    base = `http://127.0.0.1:${port}`;
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-headers-'));
    // Explicit, minimal env: never the parent's, which may hold production credentials.
    child = spawn(process.execPath, ['platforms/web/server.js'], {
      cwd: ROOT,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, OPENTUTOR_PORT: String(port), OPENTUTOR_HOST: '127.0.0.1', OPENTUTOR_DATA_DIR: dataDir, OPENTUTOR_ADMIN_PASSWORD: 'fixture-admin' },
      stdio: 'ignore',
    });
    await waitForServer(`${base}/api/catalog`);
  }, 15000);

  afterAll(() => {
    child?.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it.each(['/', '/learn.html', '/api/catalog', '/no-such-page'])('sends the headers on %s', async (route) => {
    const res = await fetch(`${base}${route}`);
    for (const [name, value] of Object.entries(EXPECTED)) expect(res.headers.get(name), name).toBe(value);
  });

  it('exchanges the password for an isolated admin cookie and clears it at logout (#468)', async () => {
    const endpoint = `${base}/api/admin/students`;
    const post = (action, body, origin = base) => fetch(`${endpoint}?action=${action}`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const login = await post('login', { password: 'fixture-admin' });
    expect(login.status).toBe(200);
    const header = login.headers.get('set-cookie');
    expect(header).toMatch(/; HttpOnly; SameSite=Strict/);
    expect(header).not.toContain('fixture-admin');
    expect(await login.text()).not.toContain('fixture-admin');
    const cookie = header.split(';')[0];
    expect((await post('login', { password: 'wrong' })).status).toBe(401);
    expect((await post('login', { password: 'fixture-admin' }, 'https://other.example')).status).toBe(403);
    expect((await fetch(endpoint, { headers: { cookie } })).status).toBe(200);
    expect((await fetch(endpoint, { method: 'DELETE', headers: { cookie, Origin: 'https://other.example' } })).status).toBe(403);
    expect((await fetch(endpoint, { headers: { cookie: cookie + '.invalid', Authorization: 'Bearer fixture-admin' } })).status).toBe(401);
    const bodyless = await fetch(`${endpoint}?action=logout`, { method: 'POST', headers: { Origin: base } });
    expect(bodyless.status).toBe(200);
    const logout = await post('logout', {});
    expect(logout.status).toBe(200);
    expect(logout.headers.get('set-cookie')).toMatch(/^ot_admin=; .*Max-Age=0/);
    expect((await fetch(endpoint)).status).toBe(401);
  });

  it('offers no API CORS grant to third-party origins (#468)', async () => {
    for (const method of ['GET', 'OPTIONS']) {
      const res = await fetch(`${base}/api/catalog`, { method, headers: { Origin: 'https://other.example' } });
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});
