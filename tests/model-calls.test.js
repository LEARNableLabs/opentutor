import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { createAdapter } from '../lib/adapters/index.js';
import { adapterFor, saveKey } from '../lib/core/llm-access.js';

let root, store;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-cost-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', root);
  store = new TutorStore(root);
});
afterEach(() => {
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(['claude-sdk', 'openai', 'openrouter', 'ollama', 'cli'])('records %s through the access adapter', async (backend) => {
  const host = createAdapter(backend, { apiKey: 'fixture-key' });
  const usage = { input_tokens: 120, output_tokens: 30 };
  if (backend === 'claude-sdk') {
    host._client = { messages: { create: async () => ({ usage, content: [{ type: 'text', text: 'private-reply' }] }) } };
  } else if (backend === 'cli') {
    fs.writeFileSync(path.join(root, 'claude'), '#!/bin/sh\nprintf private-reply\n', { mode: 0o700 });
    vi.stubEnv('PATH', `${root}:${process.env.PATH}`);
  } else {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'private-reply' } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
      message: { content: 'private-reply' }, prompt_eval_count: 120, eval_count: 30,
    }))));
  }

  const adapter = await adapterFor({ state: store.forStudent('alice'), use: 'lesson-start', host: () => host });
  const result = await adapter.generate('private-system', [{ role: 'user', content: 'private-prompt' }], { model: 'strong' });
  expect(result.text).toBe('private-reply');
  const rows = store.db.prepare('SELECT * FROM model_calls').all();
  expect(rows).toMatchObject([{
    user_id: 'alice', purpose: 'lesson-plan', payer: 'deployment',
    backend: host.name, model: result.model, error: null,
    ...(backend === 'cli' ? { input_tokens: null, output_tokens: null } : usage),
  }]);
  expect(JSON.stringify(rows)).not.toMatch(/private-|fixture-key/);
});

it('records a failed call safely even when using a student key', async () => {
  vi.stubEnv('SUPABASE_SECRET_KEY', 'fixture-secret');
  vi.stubGlobal('fetch', vi.fn(async () => new Response('private upstream error', { status: 402 })));
  const state = store.forStudent('acct-11111111-1111-4111-8111-111111111111');
  await saveKey(state, 'fixture-student-key');
  const host = vi.fn();
  const adapter = await adapterFor({ state, use: 'chat', host });
  await expect(adapter.generate('private prompt', [])).rejects.toMatchObject({ reason: 'no_credits' });
  expect(host).not.toHaveBeenCalled();
  const rows = store.db.prepare('SELECT * FROM model_calls').all();
  expect(rows).toMatchObject([{
    user_id: state.userId, purpose: 'chat', payer: 'student', backend: 'openrouter',
    error: 'http_402', input_tokens: null, output_tokens: null,
  }]);
  expect(JSON.stringify(rows)).not.toMatch(/private|fixture-student-key/);
});

it('returns the successful result and logs once when storage fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = { text: 'private reply', model: 'gpt-4o-mini', usage: null };
  store.db.exec('DROP TABLE IF EXISTS model_calls');
  const adapter = await adapterFor({ state: store, use: 'chat', host: () => ({ generate: async () => result }) });
  await expect(adapter.generate('private prompt', [])).resolves.toBe(result);
  expect(log.mock.calls).toEqual([['[model-calls] Could not record model call.']]);
});

it('reports a hand-computed lesson average, includes demo spend separately, and prunes expired calls', async () => {
  const { readCostReport } = await import('../lib/core/cost-report.js');
  const state = store.forStudent('acct-11111111-1111-4111-8111-111111111111');
  vi.stubEnv('OPENTUTOR_TRIAL_CALLS_PER_DAY', '3');
  const host = () => ({
    name: 'openai',
    async generate() { return { model: 'gpt-4o-mini', usage: { input_tokens: 100_000, output_tokens: 20_000 } }; },
  });
  const plan = await adapterFor({ state, use: 'lesson-start', host });
  await plan.generate('', []);
  const turn = await adapterFor({ state, use: 'lesson-continue', host });
  await turn.generate('', []);
  state.markLessonComplete('topic', 1);
  state.markLessonComplete('topic', 2);
  const demo = await adapterFor({ state: store, use: 'demo', host });
  await demo.generate('', []);
  store.db.exec("UPDATE model_calls SET called_at = '2000-01-01T00:00:00.000Z' WHERE purpose = 'demo'");
  await demo.generate('', []);
  const unknown = await adapterFor({ state: store, use: 'chat', host: () => ({
    name: 'openai', async generate() { return { model: 'unlisted', usage: { input_tokens: 50, output_tokens: 5 } }; },
  }) });
  await unknown.generate('', []);

  const report = await readCostReport(store);
  expect(report.lesson.completed).toBe(2);
  // Each priced call costs (100,000 × $0.15 + 20,000 × $0.60) / 1,000,000 = $0.027.
  expect(report.lesson.averageUsd).toBeCloseTo(0.027);
  expect(report.trial).toMatchObject({ claimed: 2, limit: 3, calls: 2, estimatedUsd: expect.closeTo(0.054) });
  expect(report.byPurpose).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: 'demo', calls: 1, estimatedUsd: expect.closeTo(0.027) }),
    expect.objectContaining({ label: 'chat', calls: 1, inputTokens: 50, outputTokens: 5, estimatedUsd: null, unpriced: 1 }),
  ]));
  expect(store.db.prepare("SELECT COUNT(*) AS n FROM model_calls WHERE called_at < '2001'").get().n).toBe(0);
});

it('keeps a reported Ollama zero and the topic stage', async () => {
  vi.stubGlobal('fetch', async () => Response.json({
    message: { content: '' }, prompt_eval_count: 5, eval_count: 0,
  }));
  const adapter = await adapterFor({
    state: store, use: 'custom-topic', stage: 'build', host: () => createAdapter('ollama'),
  });
  await adapter.generate('', []);
  expect(store.db.prepare('SELECT * FROM model_calls').all()).toMatchObject([
    { purpose: 'topic-build:build', input_tokens: 5, output_tokens: 0 },
  ]);
});

it('records a trial hint under its own purpose, inside the trial cap (#356, #298)', async () => {
  const host = createAdapter('claude-sdk', { apiKey: 'fixture-key' });
  host._client = { messages: { create: async () => ({ usage: { input_tokens: 40, output_tokens: 10 }, content: [{ type: 'text', text: 'a clue' }] }) } };
  const adapter = await adapterFor({ state: store.forStudent('acct-hint-fixture'), use: 'lesson-hint', host: () => host });
  await adapter.generate('system', [{ role: 'user', content: 'hint please' }], { model: 'cheap' });
  expect(store.db.prepare('SELECT * FROM model_calls').all()).toMatchObject([
    { user_id: 'acct-hint-fixture', purpose: 'lesson-hint', payer: 'deployment', trial: 1, input_tokens: 40, output_tokens: 10 },
  ]);
});

it('passes the consent check through to the provider adapter unchanged (#467)', async () => {
  const seen = [];
  const check = vi.fn(async () => {});
  const host = { name: 'fake', generate: async (_s, _m, opts) => { seen.push(opts.beforeSend); return { text: 'x', model: 'm', usage: null }; } };
  const adapter = await adapterFor({ state: store.forStudent('alice'), use: 'lesson-start', host: () => host });
  await adapter.generate('s', [], { beforeSend: check });
  expect(seen).toEqual([check]);
  const refusing = vi.fn(async () => { throw new Error('consent withdrawn'); });
  await expect(adapter.generate('s', [], { beforeSend: refusing })).rejects.toThrow('consent withdrawn');
  expect(seen).toHaveLength(1);
});
