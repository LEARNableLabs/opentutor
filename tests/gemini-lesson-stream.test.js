import { it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// #54: Google can block a reply after some of it has streamed. The real local server runs
// as a child process against a stand-in for Gemini. Explicit env only: a checkout's .env
// holds production keys.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PASSWORD = 'test-gemini-password';
const PLAN = { goal: 'Spot a game', retrieval: null, diagnostic: 'What makes a game?', followUp: 'Example?', application: 'Apply it.', commonMisconceptions: [] };
let fake, child, base, dataDir;

const frame = (text, finishReason) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] })}\r\n\r\n`;

beforeAll(async () => {
  fake = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (!req.url.includes(':streamGenerateContent')) {
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(PLAN) }] }, finishReason: 'STOP' }] }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(frame('<assessment>{"score":0.8}</assessment>\nEarlier words. ') + frame('filtered words', 'SAFETY'));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const port = await new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
  base = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-gemini-'));
  child = spawn(process.execPath, ['platforms/web/server.js'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME,
      OPENTUTOR_PORT: String(port), OPENTUTOR_HOST: '127.0.0.1', OPENTUTOR_DATA_DIR: dataDir, OPENTUTOR_PASSWORD: PASSWORD,
      OPENTUTOR_LLM: 'gemini', GEMINI_API_KEY: 'fake', GEMINI_BASE_URL: `http://127.0.0.1:${fake.address().port}`,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('running at')) resolve(); });
    child.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });
}, 15000);

afterAll(() => {
  child?.kill();
  fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const post = (body, headers = {}) => fetch(`${base}/api/lesson`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PASSWORD}`, ...headers },
  body: JSON.stringify(body),
});

it('withholds a blocked frame and tells the browser to discard what came before it', async () => {
  const { lessonId, step } = await (await post({ topicSlug: 'game-theory' })).json();
  const res = await post({ topicSlug: 'game-theory', lessonId, step, answer: 'players' }, { Accept: 'text/event-stream' });
  const events = await res.text();
  expect(events).toContain('Earlier words.');
  expect(events).not.toContain('filtered words');
  expect(events).toContain('event: error\ndata: {"error":"The tutor is unavailable right now. Please try again.","discard":true}');
});
