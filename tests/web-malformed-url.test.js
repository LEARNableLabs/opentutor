import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// #313: a request target that Node's HTTP parser accepts and `new URL()` rejects
// threw out of the async request handler, and the unhandled rejection ended the
// process. No password was needed. fetch() cannot send such a target, so this
// writes the request line on a raw socket.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

function sendTarget(port, target) {
  return new Promise((resolve, reject) => {
    let reply = '';
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    });
    socket.setTimeout(3000, () => socket.destroy(new Error('no reply')));
    socket.on('data', (chunk) => { reply += chunk; });
    socket.on('error', reject);
    socket.on('close', () => resolve(reply));
  });
}

describe('local server, malformed request target', () => {
  let child, port, base, dataDir;

  beforeAll(async () => {
    port = await getFreePort();
    base = `http://127.0.0.1:${port}`;
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-url-'));
    // Explicit, minimal env: never the parent's, which may hold production credentials.
    // A password is set to show the request needs none.
    child = spawn(process.execPath, ['platforms/web/server.js'], {
      cwd: ROOT,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, OPENTUTOR_PORT: String(port), OPENTUTOR_HOST: '127.0.0.1', OPENTUTOR_DATA_DIR: dataDir, OPENTUTOR_PASSWORD: 'test-password' },
      stdio: 'ignore',
    });
    await waitForServer(`${base}/api/catalog`);
  }, 15000);

  afterAll(() => {
    child?.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it.each(['http://', 'http://[', '//', 'http://host:99999/'])('answers 400 to %s and keeps serving', async (target) => {
    const reply = await sendTarget(port, target);
    expect(reply).toMatch(/^HTTP\/1\.1 400 /);
    expect(reply.toLowerCase()).toContain('x-content-type-options: nosniff'); // #172 covers this reply too
    expect((await fetch(`${base}/api/catalog`)).status).toBe(200);
  });
});
