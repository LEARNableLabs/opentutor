import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { accountId } from '../lib/core/accounts.js';
import { generatedTopicKey } from '../lib/core/generated-topics.js';
import { TutorStore } from '../lib/core/store.js';

const user = (name, n) => ({
  id: `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`,
  email: `${name.toLowerCase()}@example.test`,
  email_confirmed_at: '2026-01-01T00:00:00Z',
  user_metadata: { name, age_statement_accepted_at: '2026-01-01T00:00:00Z' },
});
const ada = user('Ada', 1);
const bob = user('Bob', 2);
const pat = user('Pat', 3);
const kim = user('Kim', 4);
const race = user('Race', 5);
const users = [ada, bob, pat, kim, race];
const makeToken = (identity) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({
  sub: identity.id, exp: Math.floor(Date.now() / 1000) + 3600,
})).toString('base64url')}.fake`;
const tokens = new Map(users.map((identity) => [identity, makeToken(identity)]));
const secret = 'test-owner';
const studentPath = (identity) => `/api/parent?student=${accountId(identity)}`;
let base, dataDir, auth, server;
let adaSession, bobSession;

function authDouble() {
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/auth/v1/user') {
      const identity = users.find((candidate) => req.headers.authorization === `Bearer ${tokens.get(candidate)}`);
      res.statusCode = identity ? 200 : 401;
      return res.end(JSON.stringify(identity || { message: 'Invalid session' }));
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || '{}');
    const identity = users.find(({ email, id }) => body.email === email || body.refresh_token === `refresh-${id}`);
    if (identity && (req.url.startsWith('/auth/v1/token') || req.url.startsWith('/auth/v1/signup'))) {
      return res.end(JSON.stringify({
        user: identity, access_token: tokens.get(identity), refresh_token: `refresh-${identity.id}`, expires_in: 3600,
      }));
    }
    res.statusCode = 400;
    res.end(JSON.stringify({ message: 'Provider details stay private.' }));
  });
}

async function call(route = '/api/parent', { cookie, body, origin = base, headers } = {}) {
  const response = await fetch(base + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(cookie && { Cookie: cookie }),
      ...(body !== undefined && { 'Content-Type': 'application/json', Origin: origin }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

const cookieFor = (response) => response.headers.getSetCookie()
  .filter((value) => !value.includes('Max-Age=0')).map((value) => value.split(';')[0]).join('; ');
const credentials = (identity, action = 'login') => ({ action, email: identity.email, password: 'test-password-for-auth' });
const parentPost = (cookie, body, options = {}) => call('/api/parent', { cookie, body, ...options });

async function session(identity, observer = false) {
  const response = await call(observer ? '/api/parent' : '/api/account', {
    body: credentials(identity),
  });
  expect(response.status).toBe(200);
  expect(response.data.user.id).toBe(observer ? `obs-${identity.id}` : accountId(identity));
  const cookie = cookieFor(response);
  expect(cookie).toContain(observer ? 'ot_obs_access=' : 'ot_access=');
  if (observer) expect(cookie).not.toContain('ot_access=');
  return cookie;
}

async function invite(cookie) {
  const response = await parentPost(cookie, { action: 'invite' });
  expect(response.status).toBe(201);
  expect(response.data.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return response.data.code;
}
const redeem = (cookie, code) => parentPost(cookie, { action: 'redeem', code });
const list = (cookie) => call('/api/parent', { cookie });

beforeAll(async () => {
  auth = authDouble();
  await new Promise((resolve) => auth.listen(0, '127.0.0.1', resolve));
  const port = await new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port: freePort } = probe.address();
      probe.close(() => resolve(freePort));
    });
  });
  base = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-parent-view-'));
  server = spawn(process.execPath, ['platforms/web/server.js'], {
    env: {
      PATH: process.env.PATH,
      OPENTUTOR_HOST: '127.0.0.1', OPENTUTOR_PORT: String(port), OPENTUTOR_DATA_DIR: dataDir,
      OPENTUTOR_PASSWORD: secret, SUPABASE_URL: `http://127.0.0.1:${auth.address().port}`,
      SUPABASE_SECRET_KEY: 'test-service-role',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (chunk) => { if (String(chunk).includes('running at')) resolve(); });
    server.once('exit', (code) => reject(new Error(`Server exited ${code}`)));
  });
  adaSession = await session(ada);
  bobSession = await session(bob);
}, 60_000);

afterAll(async () => {
  if (server && server.exitCode == null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
  auth?.close();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

function withDb(work) {
  const previous = process.env.OPENTUTOR_DATA_DIR;
  process.env.OPENTUTOR_DATA_DIR = dataDir;
  const root = new TutorStore(process.cwd());
  try {
    return work(root);
  } finally {
    root.close();
    if (previous === undefined) delete process.env.OPENTUTOR_DATA_DIR;
    else process.env.OPENTUTOR_DATA_DIR = previous;
  }
}

it('shares only linked students and only the progress summary (#300)', async () => {
  withDb((root) => {
    const state = root.forStudent(accountId(ada));
    const slug = 'parent-regression-topic';
    state.writeKV(generatedTopicKey(slug), { curriculum: {
      topic: 'Parent Regression Topic',
      lessons: [
        { day: 1, concepts: ['remembered concept'], title: 'PRIVATE_LESSON_TITLE' },
        { day: 2, concepts: ['needs reinforcement'] },
        { day: 3, concepts: ['unseen concept'] },
      ],
    } });
    state.writeProgress({ active_topics: [slug], history: [], notes: 'PRIVATE_PROGRESS' });
    state.markLessonComplete(slug, 1, 'correct');
    state.markLessonComplete(slug, 2, 'incorrect');
    state.writeDomainFile(slug, 'learning.md', [
      'PRIVATE_TRANSCRIPT and PRIVATE_ANSWER',
      '## Concept scores',
      '- [1,[["remembered concept",1]]]',
      '- [2,[["needs reinforcement",0.2]]]',
    ].join('\n'));
    const event = (id, event, total_seconds, ts = Date.now() - 1) => ({
      id, event, occurred_at: new Date(ts).toISOString(), data: { total_seconds, answer: 'PRIVATE_EVENT' },
    });
    state.recordLearningEvents([
      event('done', 'lesson_completed', 125),
      event('skipped', 'lesson_skipped', 900),
      event('old', 'lesson_completed', 900, Date.now() - 9 * 86_400_000),
      event('future', 'lesson_completed', 900, Date.now() + 86_400_000),
    ]);
    root.forStudent(accountId(bob)).recordLearningEvents([event('done', 'lesson_completed', 700)]);
    root.recordLearningEvents([event('done', 'lesson_completed', 900)]);
  });

  const patSession = await session(pat, true);
  const kimSession = await session(kim, true);
  expect((await list(patSession)).data.students).toEqual([]);
  expect((await redeem(patSession, await invite(adaSession))).status).toBe(200);
  expect((await redeem(kimSession, await invite(bobSession))).status).toBe(200);

  const result = await list(patSession);
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  expect(result.data.students).toEqual([{
    id: expect.any(String), name: 'Ada', studentId: accountId(ada),
    lessonsThisWeek: 2, secondsThisWeek: 125, streak: 1, topics: [{
      topic: 'Parent Regression Topic', completed: 2, total: 3,
      goingWell: ['remembered concept'], toReview: ['needs reinforcement'],
    }],
  }]);
  expect(JSON.stringify(result.data)).not.toContain('PRIVATE_');
  expect((await call(studentPath(ada), { cookie: patSession })).data.student).toEqual(result.data.students[0]);
  const unauthorized = await call(studentPath(bob), { cookie: patSession });
  const nonexistent = await call('/api/parent?student=does-not-exist', { cookie: patSession });
  expect([unauthorized.status, unauthorized.data]).toEqual([404, nonexistent.data]);
  expect(nonexistent.status).toBe(404);
  expect((await list(kimSession)).data.students.map(({ studentId }) => studentId)).toEqual([accountId(bob)]);
  for (const cookie of [patSession, kimSession]) {
    const [{ id }] = (await list(cookie)).data.students;
    expect((await parentPost(cookie, { action: 'unlink', id })).status).toBe(200);
  }
});

it('claims once under concurrency, expires, and lets the student cancel unused codes (#300)', async () => {
  const patSession = await session(pat, true);
  const kimSession = await session(kim, true);
  const code = await invite(bobSession);
  const results = await Promise.all([redeem(patSession, code), redeem(kimSession, code)]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 404]);
  expect((await redeem(patSession, code)).status).toBe(404);
  expect((await redeem(kimSession, code)).status).toBe(404);
  const stale = await invite(adaSession);
  withDb((root) => {
    expect(root.db.prepare('SELECT 1 FROM parent_links WHERE code_hash = ?')
      .get(createHash('sha256').update(stale).digest('hex'))).toBeDefined();
    expect(root.db.prepare('SELECT 1 FROM parent_links WHERE code_hash = ?').get(stale)).toBeUndefined();
    root.db.prepare('UPDATE parent_links SET expires_at = ? WHERE code_hash = ?')
      .run('2000-01-01T00:00:00.000Z', createHash('sha256').update(stale).digest('hex'));
  });
  expect((await redeem(kimSession, stale)).status).toBe(404);
  const cancelled = await invite(adaSession);
  const pending = (await call('/api/parent?view=sharing', { cookie: adaSession })).data.links.find((link) => link.expiresAt);
  expect((await parentPost(adaSession, { action: 'revoke', id: pending.id })).status).toBe(200);
  expect((await redeem(kimSession, cancelled)).status).toBe(404);
  const winner = results[0].status === 200 ? patSession : kimSession;
  const [{ id }] = (await list(winner)).data.students;
  expect((await parentPost(winner, { action: 'unlink', id })).status).toBe(200);
});

it('lets either actor revoke immediately without affecting anyone else’s grants (#300)', async () => {
  const patSession = await session(pat, true);
  const kimSession = await session(kim, true);
  const adaCode = await invite(adaSession);
  expect((await redeem(patSession, adaCode)).status).toBe(200);
  expect((await redeem(kimSession, await invite(adaSession))).status).toBe(200);
  const sharing = (await call('/api/parent?view=sharing', { cookie: adaSession })).data.links;
  const patLink = sharing.find(({ email }) => email === pat.email);
  const kimLink = sharing.find(({ email }) => email === kim.email);
  expect(patLink).toEqual({ id: expect.any(String), name: 'Pat', email: pat.email });
  expect(kimLink).toEqual({ id: expect.any(String), name: 'Kim', email: kim.email });
  expect((await parentPost(bobSession, { action: 'revoke', id: patLink.id })).status).toBe(404);
  expect((await parentPost(kimSession, { action: 'unlink', id: patLink.id })).status).toBe(404);
  expect((await parentPost(adaSession, { action: 'revoke', id: patLink.id })).status).toBe(200);
  expect((await call(studentPath(ada), { cookie: patSession })).status).toBe(404);
  expect((await call(studentPath(ada), { cookie: kimSession })).status).toBe(200);
  expect((await parentPost(kimSession, { action: 'unlink', id: kimLink.id })).status).toBe(200);
  expect((await call(studentPath(ada), { cookie: kimSession })).status).toBe(404);
  expect((await redeem(patSession, adaCode)).status).toBe(404);
  expect((await call('/api/parent?view=sharing', { cookie: adaSession })).data.links).toEqual([]);
});

it('separates cookies, roles and write authority even with other credentials present (#300)', async () => {
  const patSession = await session(pat, true);
  expect((await list(adaSession)).status).toBe(401);
  expect((await call('/api/progress', { cookie: patSession, headers: { Authorization: `Bearer ${secret}` } })).status).toBe(401);
  expect((await call('/api/progress', { cookie: patSession.replaceAll('ot_obs_', 'ot_') })).status).toBe(401);
  expect((await list(adaSession.replaceAll('ot_', 'ot_obs_'))).status).toBe(401);
  expect((await parentPost(patSession, { action: 'invite', studentId: accountId(ada) })).status).toBe(401);
  expect((await parentPost('', { action: 'invite', studentId: accountId(ada) }, { headers: { Authorization: `Bearer ${secret}` } })).status).toBe(403);
  expect((await parentPost(adaSession, { action: 'invite' }, { origin: 'https://other.example' })).status).toBe(403);
  expect((await parentPost(patSession, { action: 'share_transcript' })).status).toBe(400);
  expect((await parentPost('', credentials(ada))).status).toBe(401);
  const existingAddress = await parentPost('', credentials(ada, 'signup'));
  const refusedAddress = await parentPost('', { ...credentials(ada, 'signup'), email: 'unknown@example.test' });
  expect([existingAddress.status, existingAddress.data]).toEqual([200, refusedAddress.data]);
  expect(refusedAddress.status).toBe(200);
  expect(existingAddress.headers.getSetCookie().map((value) => value.split('=')[0])).toEqual(['ot_obs_verifier']);
  expect(refusedAddress.headers.getSetCookie().map((value) => value.split('=')[0])).toEqual(['ot_obs_verifier']);
  expect((await call('/api/account', { body: credentials(pat) })).status).toBe(403);
  const refreshed = await parentPost(patSession, { action: 'refresh' });
  expect(refreshed.status).toBe(200);
  expect(cookieFor(refreshed)).toContain('ot_obs_access=');
  expect((await call('/api/progress', { cookie: adaSession })).status).toBe(200);
});

it('chooses exactly one role when a new verified identity signs in on both surfaces (#300)', async () => {
  const [student, observer] = await Promise.all([
    call('/api/account', { body: credentials(race) }),
    parentPost('', credentials(race)),
  ]);
  expect([student, observer].filter(({ status }) => status === 200)).toHaveLength(1);
  expect([student, observer].filter(({ data }) => data.user)).toHaveLength(1);
  if (student.status === 200) expect(observer.data).toEqual({ error: 'Please sign in as a parent.' });
  else expect(student.status).toBe(403);
  const studentAgain = await call('/api/account', { body: credentials(race) });
  const observerAgain = await parentPost('', credentials(race));
  expect([studentAgain.status, observerAgain.status]).toEqual([student.status, observer.status]);
});
