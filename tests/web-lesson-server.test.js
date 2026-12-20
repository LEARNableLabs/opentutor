import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TutorStore } from '../lib/core/store.js';
import { ensureAccount, accountId } from '../lib/core/accounts.js';
import { saveKey } from '../lib/core/llm-access.js';
import { formatPracticeFeedback } from '../lib/core/deliberate-practice.js';
import { registerConcepts } from '../lib/core/spaced-repetition.js';

// #148 and #159 on the local server, which has its own /api/lesson route. The real
// platforms/web/server.js runs as a child process; its model is a fake OpenRouter here
// that records every call. Explicit env only: a checkout's .env holds production keys.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASSWORD = 'test-lesson-server-password';
const SECRET = 'test-lesson-server-secret';
const PLAN = { goal: 'Spot a game', retrieval: null, diagnostic: 'What makes a situation a game?', followUp: 'Example?', application: 'Apply it.', commonMisconceptions: [] };
const HINT = 'Think about how one player’s choices can affect another.';
// #180: self-signup accounts, signed in through the same fake answering Supabase Auth.
const USERS = Object.fromEntries(['a', 'b', 'own'].map((name, i) => [`tok-${name}`, {
  id: `${String(i + 1).repeat(8)}-1111-4111-8111-111111111111`, email: `${name}@example.test`, email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: { age_statement_accepted_at: '2026-01-01T00:00:00Z' },
}]));
const BLOCKED = ['acoustic-engineering', 'additive-manufacturing'];
const blockFeedback = (concept) => formatPracticeFeedback({
  timestamp: '2026-09-28T00:00:00.000Z',
  observations: [],
  directives: [{ type: 'BLOCK', target: concept, reason: 'BLOCK advancement until retested', priority: 'critical' }],
  model: { recentAccuracy: 0.5, trend: 'steady', difficulty: { level: 3, label: 'standard' }, engagement: 'steady', concepts: { shaky: [concept] } },
}, 'Demo');
const prompts = [];
const keys = []; // the Authorization each model call was made with
let fake, child, base, dataDir;

beforeAll(async () => {
  fake = http.createServer((req, res) => {
    if (req.url === '/auth/v1/user') {
      const user = USERS[String(req.headers.authorization).replace('Bearer ', '')];
      res.writeHead(user ? 200 : 401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(user || { code: 401, msg: 'invalid JWT' }));
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const system = JSON.parse(body).messages[0].content;
      prompts.push(system);
      keys.push(req.headers.authorization);
      let content = JSON.stringify(PLAN);
      if (system.includes('## Current Step:')) content = '<assessment>{"score":0.8}</assessment>\nGood. So why does it matter?';
      if (system.includes('without revealing the answer')) content = HINT;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  const port = await new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
  base = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-lesson-server-'));
  // The accounts exist before the server opens the same database: two on the trial, one with its own key.
  vi.stubEnv('OPENTUTOR_DATA_DIR', dataDir);
  vi.stubEnv('SUPABASE_SECRET_KEY', SECRET);
  const seed = new TutorStore(ROOT);
  for (const user of Object.values(USERS)) await ensureAccount(seed, user);
  // An account with one answer left can still ask for a hint and then use that answer.
  const trial = seed.forStudent(accountId(USERS['tok-b']));
  for (let slot = 1; slot <= 11; slot++) trial.insertKV(`openrouter-trial:turn:${slot}`, `used-${slot}`);
  await saveKey(seed.forStudent(accountId(USERS['tok-own'])), 'sk-or-own-student');
  // #149: the owner has an open BLOCK on two topics, one started as JSON, one over SSE.
  for (const slug of BLOCKED) seed.writeDomainFile(slug, 'practice-feedback.md', blockFeedback('payoff matrix'));
  seed.close();
  vi.unstubAllEnvs();
  child = spawn(process.execPath, ['platforms/web/server.js'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      OPENTUTOR_PORT: String(port),
      OPENTUTOR_HOST: '127.0.0.1',
      OPENTUTOR_DATA_DIR: dataDir,
      OPENTUTOR_PASSWORD: PASSWORD,
      OPENTUTOR_LLM: 'openrouter',
      OPENROUTER_API_KEY: 'fake',
      OPENROUTER_BASE_URL: `http://127.0.0.1:${fake.address().port}`,
      SUPABASE_URL: `http://127.0.0.1:${fake.address().port}`,
      SUPABASE_SECRET_KEY: SECRET,
      OPENTUTOR_TRIAL_CALLS_PER_DAY: '4',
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

const post = (route, body, headers = {}) => fetch(`${base}${route}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PASSWORD}`, ...headers },
  body: JSON.stringify(body),
});

// #357: review work comes from the saved schedule and can be opened before a course ends.
it('counts only due concepts and saves a standalone review without advancing the course', async () => {
  const topicSlug = 'amateur-radio';
  vi.stubEnv('OPENTUTOR_DATA_DIR', dataDir);
  const store = new TutorStore(ROOT);
  vi.unstubAllEnvs();
  // The child and this fixture use the same isolated database.
  const progress = async () => {
    const res = await fetch(`${base}/api/progress`, { headers: { Authorization: `Bearer ${PASSWORD}` } });
    expect(res.status).toBe(200);
    return (await res.json()).topics.find(({ slug }) => slug === topicSlug);
  };
  try {
    store.updateProgress((p) => {
      p.active_topics.push(topicSlug);
      registerConcepts((p.spaced_repetition ??= {}), topicSlug, ['future'], '2099-01-01');
    });
    expect(await progress()).toMatchObject({ scheduledReviews: 0, completed: 0 });
    const request = { topicSlug, review: true };
    const stale = await post('/api/lesson', request);
    expect(stale.status).toBe(409);
    store.updateProgress((p) => {
      registerConcepts(p.spaced_repetition, topicSlug, ['propagation', 'antenna'], '2026-01-01');
    });
    expect(await progress()).toMatchObject({ scheduledReviews: 2 });
    const before = prompts.length;
    const starts = await Promise.all([post('/api/lesson', request), post('/api/lesson', request)]);
    expect(starts.map(({ status }) => status)).toEqual([200, 200]);
    const turns = await Promise.all(starts.map((res) => res.json()));
    let [turn] = turns;
    expect(turn).toMatchObject({ lesson: { review: true, concepts: ['propagation'] }, note: expect.stringMatching(/remember/) });
    expect(turns[1].lessonId).toBe(turn.lessonId);
    expect(prompts.slice(before).every((p) => p.includes('Transfer Review Planner'))).toBe(true);
    expect(await progress()).toMatchObject({ scheduledReviews: 2 });
    expect(await (await post('/api/lesson', { topicSlug })).json()).toMatchObject({
      resumed: true, lessonId: turn.lessonId, note: turn.note,
    });
    for (let i = 0; i < 3; i++) {
      const res = await post('/api/lesson', { topicSlug, lessonId: turn.lessonId, step: turn.step, answer: 'My explanation' });
      expect(res.status).toBe(200);
      turn = await res.json();
    }
    expect(turn.done).toBe(true);
    const recall = store.readLearningEvents().filter(({ event, data }) => event === 'recall_checked' && data.topic === topicSlug);
    expect(recall.map(({ data }) => data)).toEqual([
      { topic: topicSlug, concept: 'propagation', days_since_taught: null, grade: 0.8, surface: 'web', source: 'spaced_repetition' },
    ]);
    expect(await progress()).toMatchObject({ scheduledReviews: 1, completed: 0 });
    const lesson = await (await post('/api/lesson', { topicSlug })).json();
    expect(lesson.lesson.review).toBeUndefined();
    expect((await post('/api/lesson', request)).status).toBe(409);
    expect(await (await post('/api/lesson', { topicSlug })).json()).toMatchObject({ resumed: true, lessonId: lesson.lessonId });
  } finally {
    store.close();
  }
});

it('opens on the diagnostic, grades the first answer as one, and resumes on a reload without a model call', async () => {
  const start = await (await post('/api/lesson', { topicSlug: 'game-theory' })).json();
  expect(start).toMatchObject({ reply: '**Goal:** Spot a game\n\nWhat makes a situation a game?', step: 0, totalSteps: 3, done: false });
  const answered = await (await post('/api/lesson', { topicSlug: 'game-theory', answer: 'players who choose' })).json();
  expect(prompts.at(-1)).toContain('## Current Step: diagnostic');

  const before = prompts.length;
  // The companion's reaction to that answer (#263) belongs to the answer: a reload doesn't replay it.
  const { mood, ...shown } = answered;
  expect(mood).toBe('right');
  const resumed = await post('/api/lesson', { topicSlug: 'game-theory' });
  expect(resumed.status).toBe(200);
  const earlier = [{ role: 'tutor', text: start.reply }, { role: 'student', text: 'players who choose' }];
  expect(await resumed.json()).toEqual({ ...shown, resumed: true, earlier });
  const streamed = await post('/api/lesson', { topicSlug: 'game-theory' }, { Accept: 'text/event-stream' });
  const [, data] = /^event: done\ndata: (.*)\n\n$/.exec(await streamed.text()); // one event, nothing else
  expect(JSON.parse(data)).toEqual({ ...shown, resumed: true, earlier });
  expect(prompts).toHaveLength(before);
});

it('refuses a blank answer and an empty onboarding message with a 400, without a model call', async () => {
  const before = prompts.length;
  for (const [route, body] of [['/api/lesson', { topicSlug: 'game-theory', answer: '  ' }], ['/api/onboard', { message: '' }]]) {
    const res = await post(route, body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/1 to 4,000 characters/);
  }
  expect(prompts).toHaveLength(before);
  expect((await fetch(`${base}/api/catalog`)).status).toBe(200);
});

// #180: every trial account shares the day's budget of calls on the deployment's key.
it('lets a hint and the last trial answer share the daily budget, then refuses trial calls while an own-key student carries on', async () => {
  const asAccount = (token, route, body, headers = {}) => fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `ot_access=${token}`, Origin: base, ...headers },
    body: JSON.stringify(body),
  });
  const refusal = {
    error: 'Free lessons are used up for today. Connect OpenRouter, add a provider key, or come back tomorrow.',
    connect: true,
    reason: 'daily_limit',
  };
  const before = keys.length;
  expect((await asAccount('tok-a', '/api/onboard', { message: 'hi' })).status).toBe(200);
  const trialStart = await asAccount('tok-b', '/api/lesson', { topicSlug: 'game-theory' });
  expect(trialStart.status).toBe(200);
  const { lessonId, step } = await trialStart.json();
  const question = { topicSlug: 'game-theory', lessonId, step };
  const clue = await asAccount('tok-b', '/api/lesson', { ...question, hint: true });
  expect(clue.status).toBe(200);
  expect(await clue.json()).toEqual({ hint: HINT, lessonId, step });
  const lastAnswer = await asAccount('tok-b', '/api/lesson', { ...question, answer: 'players' });
  const advanced = await lastAnswer.json();
  expect({ status: lastAnswer.status, ...advanced }).toMatchObject({ status: 200, step: step + 1 });

  const json = await asAccount('tok-a', '/api/lesson', { topicSlug: 'game-theory' });
  expect(json.status).toBe(402);
  expect(await json.json()).toEqual(refusal);
  const sse = await asAccount('tok-a', '/api/lesson', question, { Accept: 'text/event-stream' });
  expect(sse.status).toBe(200);
  expect(await sse.text()).toBe(`event: error\ndata: ${JSON.stringify(refusal)}\n\n`);
  // #356: hints are subject to the same model-call budget as answers.
  const hint = await asAccount('tok-b', '/api/lesson', { ...question, step: advanced.step, hint: true });
  expect.soft(hint.status).toBe(402);
  expect.soft(await hint.json()).toEqual(refusal);

  // The optional greeting preserves the payment contract, without caching a
  // refusal as today's greeting or spending a provider call on a retry.
  for (let attempt = 0; attempt < 2; attempt++) {
    const greeting = await fetch(`${base}/api/user?greeting=1`, { headers: { Cookie: 'ot_access=tok-a' } });
    expect(greeting.status).toBe(402);
    expect(await greeting.json()).toEqual(refusal);
  }

  const ownStart = await asAccount('tok-own', '/api/lesson', { topicSlug: 'game-theory' });
  expect(ownStart.status).toBe(200);
  const own = await ownStart.json();
  const ownHint = await asAccount('tok-own', '/api/lesson', {
    topicSlug: 'game-theory', hint: true, lessonId: own.lessonId, step: own.step,
  }, { Accept: 'text/event-stream' });
  expect(ownHint.status).toBe(200);
  expect.soft(await ownHint.text()).toBe(`event: done\ndata: ${JSON.stringify({ hint: HINT, lessonId: own.lessonId, step: own.step })}\n\n`);
  expect(keys.slice(before)).toEqual([...Array(4).fill('Bearer fake'), 'Bearer sk-or-own-student', 'Bearer sk-or-own-student']);
});

// #149: an open BLOCK starts a review of the blocked concept, not the next lesson.
it('starts a review lesson for an open BLOCK, as JSON and over SSE, without a model call', async () => {
  const before = prompts.length;
  const review = { review: true, title: 'Review: payoff matrix', concepts: ['payoff matrix'] };
  const json = await post('/api/lesson', { topicSlug: BLOCKED[0] });
  expect(json.status).toBe(200);
  expect(await json.json()).toMatchObject({ step: 0, totalSteps: 3, done: false, lesson: review, note: "Let's revisit payoff matrix before moving on." });
  const streamed = await post('/api/lesson', { topicSlug: BLOCKED[1] }, { Accept: 'text/event-stream' });
  const [, data] = /^event: done\ndata: (.*)\n\n$/.exec(await streamed.text()); // one event, nothing else
  expect(JSON.parse(data)).toMatchObject({ lesson: review, note: "Let's revisit payoff matrix before moving on." });
  expect(prompts).toHaveLength(before);
});

// #228: a bad request is the client's error, a 400, never a 500, and never a billed model call.
describe('bad requests', () => {
  const raw = (route, body) => fetch(`${base}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PASSWORD}` }, body });

  it.each(['/api/lesson', '/api/chat', '/api/onboard', '/api/user'])('answers malformed JSON on %s with 400', async (route) => {
    expect((await raw(route, '{not json')).status).toBe(400);
  });

  it.each([
    ['no message', {}],
    ['an empty message', { message: '' }],
    ['a message over 4,000 characters', { message: 'x'.repeat(4001) }],
  ])('refuses chat with %s before any model call', async (_case, body) => {
    const before = prompts.length;
    expect((await post('/api/chat', body)).status).toBe(400);
    expect(prompts.length).toBe(before);
  });

  // Review of #232: read as {}, an empty body saved a blank profile over the student's.
  it.each([['empty', ''], ['null', 'null'], ['an array', '[]'], ['a string', '"x"']])('answers a body that is %s with 400, and saves nothing', async (_case, body) => {
    const before = await (await fetch(`${base}/api/user`, { headers: { Authorization: `Bearer ${PASSWORD}` } })).json();
    expect((await raw('/api/user', body)).status).toBe(400);
    expect(await (await fetch(`${base}/api/user`, { headers: { Authorization: `Bearer ${PASSWORD}` } })).json()).toEqual(before);
  });

  it('answers an unknown topic with 404', async () => {
    const res = await fetch(`${base}/api/topics/nope-not-here`, { headers: { Authorization: `Bearer ${PASSWORD}` } });
    expect(res.status).toBe(404);
  });
});
