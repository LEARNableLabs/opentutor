import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { SupabaseStore } from '../lib/core/supabase-store.js';
import { TieredAdapter } from '../lib/adapters/tiered.js';
import {
  demoHandler, demoLimits, demoModel, DEMO_PER_IP, DEMO_PER_DAY, DEMO_PER_IP_DEEPSEEK, DEMO_PER_DAY_DEEPSEEK,
  DEMO_MAX_CHARS, DEMO_HISTORY_WINDOW, DEMO_MAX_HISTORY,
} from '../api/_lib/demo.js';

// The landing page's example lesson (#153): a public route that spends the
// deployment's key, run against a real store on a temp root and a fake model.
let root, store, host;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-demo-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', '');
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'server-secret');
  store = new TutorStore(root);
  host = { generate: vi.fn(async () => ({ text: 'Interesting. What would keep the turns going?' })) };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const request = ({ method = 'POST', answer = 'Take turns each week.', body = { answer }, ip = '203.0.113.7', origin = 'http://localhost:3000', headers = { 'x-forwarded-for': `${ip}, 10.0.0.1` }, socket } = {}) =>
  ({ method, body, socket, headers: { host: 'localhost:3000', origin, ...headers } });
// Like Node's, this response takes one set of headers.
function response() {
  return {
    headersSent: false, headers: {},
    setHeader(k, v) { if (this.headersSent) throw new Error('ERR_HTTP_HEADERS_SENT'); this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { if (this.headersSent) throw new Error('ERR_HTTP_HEADERS_SENT'); this.headersSent = true; this.body = body; return this; },
  };
}
async function call(options, limits) {
  const res = response();
  await demoHandler({ getStore: async () => store, host: () => host, ...limits })(request(options), res);
  return res;
}
const rows = () => store.listKV('demo:');

it('refuses anything but a same-origin POST with 1 to 300 characters, before spending anything', async () => {
  expect((await call({ method: 'GET' })).statusCode).toBe(405);
  expect((await call({ origin: 'https://elsewhere.example' })).statusCode).toBe(403);
  expect((await call({ headers: { origin: undefined } })).statusCode).toBe(403);
  for (const body of [{}, null, { answer: '' }, { answer: '   ' }, { answer: 42 }, { answer: ['a'] }, { answer: 'x'.repeat(DEMO_MAX_CHARS + 1) }])
    expect((await call({ body })).statusCode).toBe(400);
  expect(host.generate).not.toHaveBeenCalled();
  expect(rows()).toEqual([]);
});

it('replies with one capped follow-up on the cheap model: the card in the prompt, the visitor as the user message', async () => {
  const card = fs.readFileSync('public/index.html', 'utf8')
    .match(/<div class="conversation" id="demo-question">\s*<span[^>]*>✦<\/span>\s*<p[^>]*>([\s\S]*?)<\/p>/)[1].replace(/\s+/g, ' ').trim();
  expect(card).toMatch(/^Two neighbours share a garden\..*What would you try\?$/);

  const res = await call({ answer: `  ${'x'.repeat(DEMO_MAX_CHARS - 2)} a` });
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({ reply: 'Interesting. What would keep the turns going?', topic: 'game-theory', final: false, limit: DEMO_PER_IP, remaining: DEMO_PER_IP - 1 });
  expect(res.headers['Cache-Control']).toBe('private, no-store');
  const [system, messages, options] = host.generate.mock.calls[0];
  expect(system.replace(/\s+/g, ' ')).toContain(card);
  expect(messages).toEqual([{ role: 'user', content: `${'x'.repeat(DEMO_MAX_CHARS - 2)} a` }]);
  expect(system).not.toContain('xxxx');
  expect(options.model).toBe('cheap');

  host.generate.mockResolvedValueOnce({ text: 'y'.repeat(2000) });
  expect((await call({ ip: '198.51.100.1' })).body.reply).toHaveLength(800);
});

it('continues a topic past six turns on a bounded window of its history, and rejects malformed history (#555, #639)', async () => {
  const pair = [
    { role: 'user', content: 'Take turns each week.' },
    { role: 'assistant', content: 'What if your neighbour skips their turn?' },
  ];
  // Turn 2 continues the Socratic dialogue (not final yet).
  host.generate.mockResolvedValueOnce({ text: 'How would you verify someone actually took their turn?' });
  const turn2 = await call({
    ip: '198.51.100.55',
    body: { answer: 'Put the rota on the gate so everyone sees it.', history: pair },
  });
  expect(turn2.statusCode).toBe(200);
  expect(turn2.body.final).toBe(false);
  const [, turn2Messages] = host.generate.mock.calls.at(-1);
  expect(turn2Messages).toEqual([...pair, { role: 'user', content: 'Put the rota on the gate so everyone sees it.' }]);

  // #639: a long thread is no longer closed by its length; only the last exchanges reach the model.
  const numbered = (n) => Array.from({ length: n }, (_, i) => [
    { role: 'user', content: `Answer ${i + 1}.` },
    { role: 'assistant', content: `Question ${i + 1}?` },
  ]).flat();
  host.generate.mockResolvedValueOnce({ text: 'What would you rotate next?' });
  const long = await call({
    ip: '198.51.100.57',
    body: { answer: 'Rotate inspection too.', topic: 'bread-chemistry', history: numbered(DEMO_MAX_HISTORY) },
  });
  expect(long.statusCode).toBe(200);
  expect(long.body.final).toBe(false);
  const [longSystem, longMessages] = host.generate.mock.calls.at(-1);
  expect(longSystem).not.toContain('without asking another question');
  expect(longSystem).toContain('bread chemistry');
  expect(longMessages).toHaveLength(DEMO_HISTORY_WINDOW * 2 + 1);
  expect(longMessages).toEqual([...numbered(DEMO_MAX_HISTORY).slice(-DEMO_HISTORY_WINDOW * 2), { role: 'user', content: 'Rotate inspection too.' }]);
  expect(longMessages[0].content).toBe(`Answer ${DEMO_MAX_HISTORY - DEMO_HISTORY_WINDOW + 1}.`);

  host.generate.mockClear();
  for (const badBody of [
    { answer: 'x', topic: 'unknown-topic' },
    { answer: 'x', history: [] },
    { answer: 'x', history: [pair[0]] },
    { answer: 'x', history: numbered(DEMO_MAX_HISTORY + 1) }, // past the accepted history
    { answer: 'x', history: [{ role: 'assistant', content: 'wrong order' }, { role: 'user', content: 'swap' }] },
    { answer: 'x', history: [{ role: 'user', content: 'x'.repeat(DEMO_MAX_CHARS + 1) }, pair[1]] },
    { answer: 'x', history: [pair[0], { role: 'assistant', content: 'y'.repeat(801) }] },
  ]) {
    expect((await call({ ip: '198.51.100.56', body: badBody })).statusCode).toBe(400);
  }
  expect(host.generate).not.toHaveBeenCalled();
});

it('closes the reply that uses the last of the allowance, however the turns split across topics (#632)', async () => {
  const ask = 'What would you try next?';
  const turn = (topic, history) => call({ ip: '198.51.100.70', body: { answer: 'An answer.', topic, ...(history && { history }) } }, { perIp: 6 });
  const pair = [{ role: 'user', content: 'An answer.' }, { role: 'assistant', content: ask }];
  host.generate.mockResolvedValue({ text: ask });
  // Two turns each in three topics: each topic's history is at most one pair.
  const finals = [];
  for (const topic of ['game-theory', 'bread-chemistry', 'bayesian']) {
    finals.push((await turn(topic)).body.final, (await turn(topic, pair)).body.final);
  }
  expect(finals).toEqual([false, false, false, false, false, true]);
  const [lastSystem] = host.generate.mock.calls.at(-1);
  expect(lastSystem).toContain('without asking another question');
  expect(host.generate.mock.calls.slice(0, -1).every(([system]) => !system.includes('without asking another question'))).toBe(true);
  expect((await turn('game-theory')).statusCode).toBe(429);

  // Control: six turns in one topic close on the sixth too, and a lower cap closes on its last slot.
  host.generate.mockClear();
  const single = [];
  for (let i = 0; i < 6; i++) {
    const history = Array.from({ length: i }, () => pair).flat();
    single.push((await call({ ip: '198.51.100.71', body: { answer: 'An answer.', ...(i && { history }) } }, { perIp: 6 })).body.final);
  }
  expect(single).toEqual([false, false, false, false, false, true]);
  const capped = [];
  for (let i = 0; i < 2; i++) capped.push((await call({ ip: '198.51.100.72' }, { perIp: 2 })).body.final);
  expect(capped).toEqual([false, true]);
});

// #639, #695: the allowance follows the model that actually answers the demo.
it('gives each visitor 100 replies, and the day 5000, when the demo model is DeepSeek; 60 and 3000 otherwise', () => {
  const deepseek = { name: 'openrouter', cheapModel: 'deepseek/deepseek-v4.1-flash-1017', strongModel: 'anthropic/claude-sonnet-5', extraBody: {} };
  const claude = { name: 'claude-sdk', cheapModel: 'claude-haiku-4-5-20251001', strongModel: 'claude-sonnet-4-20250514' };
  const cli = { name: 'cli-claude', models: { strong: 'deepseek-v4', cheap: 'sonnet' } };
  expect(demoModel(deepseek)).toBe('deepseek/deepseek-v4.1-flash-1017');
  expect(demoModel(cli)).toBe('sonnet');
  // A tiered deployment answers the demo on its cheap backend.
  expect(demoModel(new TieredAdapter({ strong: claude, cheap: deepseek }))).toBe('deepseek/deepseek-v4.1-flash-1017');
  expect(demoModel(new TieredAdapter({ strong: deepseek, cheap: claude }))).toBe('claude-haiku-4-5-20251001');
  // A routed model id is the one the provider is asked for.
  expect(demoModel({ cheapModel: 'gpt-4o-mini', extraBody: { model: 'deepseek/deepseek-chat' } })).toBe('deepseek/deepseek-chat');

  expect(demoLimits('deepseek/deepseek-v4.1-flash-1017')).toEqual({ perIp: DEMO_PER_IP_DEEPSEEK, perDay: DEMO_PER_DAY_DEEPSEEK });
  expect(demoLimits('DeepSeek-V4')).toEqual({ perIp: 100, perDay: 5000 });
  for (const model of ['claude-haiku-4-5-20251001', 'sonnet', '', undefined])
    expect(demoLimits(model)).toEqual({ perIp: DEMO_PER_IP, perDay: DEMO_PER_DAY });
  expect([DEMO_PER_IP, DEMO_PER_DAY]).toEqual([60, 3000]);
});

it('takes the per-visitor and daily caps from the environment, ignoring values that are not whole numbers', () => {
  vi.stubEnv('OPENTUTOR_DEMO_PER_VISITOR', '12');
  vi.stubEnv('OPENTUTOR_DEMO_PER_DAY', '40');
  expect(demoLimits('deepseek/deepseek-v4.1-flash')).toEqual({ perIp: 12, perDay: 40 });
  expect(demoLimits('claude-haiku-4-5')).toEqual({ perIp: 12, perDay: 40 });
  vi.stubEnv('OPENTUTOR_DEMO_PER_VISITOR', ' 0 ');
  expect(demoLimits('deepseek').perIp).toBe(0);
  for (const bad of ['', 'abc', '-1', '1.5', '1e3', '99999999999999999999']) {
    vi.stubEnv('OPENTUTOR_DEMO_PER_VISITOR', bad);
    vi.stubEnv('OPENTUTOR_DEMO_PER_DAY', bad);
    expect(demoLimits('deepseek')).toEqual({ perIp: 100, perDay: 5000 });
    expect(demoLimits('gpt-4o-mini')).toEqual({ perIp: 60, perDay: 3000 });
  }
});

it('serves a DeepSeek demo 100 replies per visitor, reports what is left, and closes on the last one (#639, #632)', async () => {
  host.cheapModel = 'deepseek/deepseek-v4.1-flash-1017';
  host.generate.mockResolvedValue({ text: 'What would you try next?' });
  const pair = [{ role: 'user', content: 'An answer.' }, { role: 'assistant', content: 'What would you try next?' }];
  const bodies = [];
  for (let i = 0; i < DEMO_PER_IP_DEEPSEEK; i++) {
    const history = Array.from({ length: Math.min(i, DEMO_MAX_HISTORY) }, () => pair).flat();
    const res = await call({ ip: '198.51.100.80', body: { answer: 'An answer.', ...(i && { history }) } });
    expect(res.statusCode).toBe(200);
    bodies.push(res.body);
  }
  expect(bodies.map((b) => b.remaining)).toEqual(Array.from({ length: 100 }, (_, i) => 99 - i));
  expect(bodies.every((b) => b.limit === 100)).toBe(true);
  expect(bodies.map((b) => b.final).indexOf(true)).toBe(99);
  expect(host.generate.mock.calls.at(-1)[0]).toContain('without asking another question');
  expect(host.generate.mock.calls.slice(0, -1).every(([system]) => !system.includes('without asking another question'))).toBe(true);
  // Every request reached the model with a bounded context.
  expect(Math.max(...host.generate.mock.calls.map(([, messages]) => messages.length))).toBe(DEMO_HISTORY_WINDOW * 2 + 1);

  const over = await call({ ip: '198.51.100.80' });
  expect(over.statusCode).toBe(429);
  expect(over.body).toMatchObject({ signup: true, limit: 100, perDay: 5000, remaining: 0 });
  expect(host.generate).toHaveBeenCalledTimes(100);

  // The environment wins over the model's default, in the route too.
  vi.stubEnv('OPENTUTOR_DEMO_PER_VISITOR', '2');
  vi.stubEnv('OPENTUTOR_DEMO_PER_DAY', '103');
  const capped = [];
  for (let i = 0; i < 3; i++) capped.push((await call({ ip: '198.51.100.81' })).body);
  expect(capped.map((b) => b.remaining)).toEqual([1, 0, 0]);
  expect(capped.map((b) => b.final)).toEqual([false, true, undefined]);
  expect(capped[2]).toMatchObject({ limit: 2, perDay: 103 });
  expect((await call({ ip: '198.51.100.82' })).statusCode).toBe(200);
  const dayFull = await call({ ip: '198.51.100.83' });
  expect(dayFull.statusCode).toBe(429);
  // A full day is not the visitor's own cap: it does not say they have nothing left.
  expect(dayFull.body).toEqual({ error: expect.any(String), signup: true, limit: 2, perDay: 103 });
});

it('serves 60 replies per visitor for non-DeepSeek models (#695)', async () => {
  host.cheapModel = 'claude-haiku-4-5-20251001';
  for (let i = 0; i < DEMO_PER_IP; i++) expect((await call({ ip: '198.51.100.90' })).body.limit).toBe(60);
  expect((await call({ ip: '198.51.100.90' })).body).toMatchObject({ limit: 60, perDay: 3000, remaining: 0 });
});

it('accepts newly added demo topics from the expanded pool (#695)', async () => {
  for (const topic of ['auction-theory', 'sleep-science', 'viking-navigation', 'typography']) {
    const res = await call({ ip: '198.51.100.95', body: { answer: 'My guess.', topic } });
    expect(res.statusCode).toBe(200);
    expect(res.body.topic).toBe(topic);
  }
});

it('gives one address its daily allowance, then offers signup without calling the model', async () => {
  for (let i = 0; i < DEMO_PER_IP; i++) expect((await call()).statusCode).toBe(200);
  const over = await call();
  expect(over.statusCode).toBe(429);
  expect(over.body).toMatchObject({ signup: true });
  expect(over.body.error).toEqual(expect.any(String));
  expect(host.generate).toHaveBeenCalledTimes(DEMO_PER_IP);
  expect((await call({ ip: '198.51.100.9' })).statusCode).toBe(200);
});

it('stops every address at the daily cap', async () => {
  for (const ip of ['198.51.100.1', '198.51.100.2']) expect((await call({ ip }, { perDay: 2 })).statusCode).toBe(200);
  const third = await call({ ip: '198.51.100.3' }, { perDay: 2 });
  expect(third.statusCode).toBe(429);
  expect(third.body.signup).toBe(true);
  expect(host.generate).toHaveBeenCalledTimes(2);
  // A full day claims nothing more, not even the new address's own slot.
  expect(rows().filter((r) => r.key.startsWith('demo:ip:'))).toHaveLength(2);
});

it('holds both caps when requests arrive at the same time', async () => {
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => call({ ip: `198.51.100.${i}` }, { perDay: 5 })));
  expect(many.filter((r) => r.statusCode === 200)).toHaveLength(5);
  expect(many.filter((r) => r.statusCode !== 200).every((r) => r.statusCode === 429)).toBe(true);
  const same = await Promise.all(Array.from({ length: 10 }, () => call({}, { perIp: 6 })));
  expect(same.filter((r) => r.statusCode === 200)).toHaveLength(6);
  expect(host.generate).toHaveBeenCalledTimes(5 + 6);
});

it('counts the first forwarded address, else x-real-ip, else the socket, and stores none of them', async () => {
  const sources = [
    { headers: { 'x-forwarded-for': '203.0.113.7' } },
    { headers: { 'x-forwarded-for': ' 203.0.113.7 , 10.9.9.9' } },
    { headers: { 'x-real-ip': '203.0.113.7' } },
    { headers: {}, socket: { remoteAddress: '203.0.113.7' } },
  ];
  const results = [];
  for (const source of sources) results.push((await call(source, { perIp: 3 })).statusCode);
  expect(results).toEqual([200, 200, 200, 429]);
  expect((await call({ headers: {}, socket: { remoteAddress: '2001:db8::1' } })).statusCode).toBe(200);

  const all = store.listKV('');
  expect(all.length).toBeGreaterThan(0);
  for (const { key, value } of all) expect(`${key} ${value}`).not.toMatch(/203\.0\.113\.7|2001:db8|10\.9\.9\.9/);
  expect(all.filter((r) => /^demo:ip:\d{4}-\d\d-\d\d:[0-9a-f]{16}:\d$/.test(r.key))).toHaveLength(4);
});

it('keeps a provider failure generic and the guest answer out of logs (#355, #703)', async () => {
  const answer = 'REPRO_355_PRIVATE_TURN';
  host.generate.mockRejectedValueOnce(Object.assign(new Error(`openrouter: HTTP 402 {"error":{"message":"Rejected input ${answer}"}}`), { status: 402 }));
  const res = await call({ answer });
  expect(res.statusCode).toBeGreaterThanOrEqual(500);
  expect(JSON.stringify(res.body)).not.toMatch(/credits|openrouter|402/i);
  expect(res.body.error).toEqual(expect.any(String));
  expect(JSON.stringify(console.error.mock.calls)).not.toContain(answer);
  expect(console.error).toHaveBeenCalledWith('[demo] Could not generate a reply', { stage: 'model', status: 402 });

  console.error.mockClear();
  const storeErr = Object.assign(new Error(`secret store error ${answer}`), { code: 'ECONNREFUSED' });
  const res2 = response();
  await demoHandler({ getStore: async () => { throw storeErr; }, host: () => host })(request({ answer }), res2);
  expect(res2.statusCode).toBe(503);
  expect(JSON.stringify(console.error.mock.calls)).not.toContain(answer);
  expect(console.error).toHaveBeenCalledWith('[demo] Could not generate a reply', { stage: 'store', code: 'ECONNREFUSED' });
});

it('deletes earlier days\' rows when a new day starts, and gives each address its replies again', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-23T23:59:00Z'));
  for (let i = 0; i < DEMO_PER_IP; i++) await call();
  await call({ ip: '198.51.100.1' });
  expect((await call()).statusCode).toBe(429);
  expect(rows().length).toBe((DEMO_PER_IP + 1) * 2);

  vi.setSystemTime(new Date('2026-09-24T00:01:00Z'));
  expect((await call()).statusCode).toBe(200);
  const keys = rows().map((r) => r.key);
  expect(keys).toHaveLength(2);
  expect(keys.every((k) => k.includes(':2026-09-24:'))).toBe(true);
});

it('is served by the catalog function, which vercel.json points /api/demo at', async () => {
  const { default: catalog } = await import('../api/catalog.js');
  const demo = response();
  await catalog({ method: 'GET', query: { via: 'demo' }, headers: {} }, demo);
  expect(demo.statusCode).toBe(405);
  const list = response();
  await catalog({ method: 'GET', query: {}, headers: {} }, list);
  expect(list.statusCode).toBe(200);
  expect(list.body.some((t) => t.slug === 'game-theory')).toBe(true);
});

// The sweep deletes in the root store, beside the owner's progress and the account
// registry. An empty, short or wildcard prefix would reach every row there.
it('refuses a bulk kv delete that could reach more than the rows it names, on both stores', async () => {
  // `*` too: PostgREST reads it as `%` in a like filter, so 'progress*' would match 'progress'.
  for (const bad of ['', 'demo:', 'demo:%', 'demo:day_2026', 'demo:day\\2026', 'progress*', null]) {
    expect(() => store.deleteKVBefore(bad, '2026-09-24')).toThrow(/broad kv delete/);
  }
  const supabase = new SupabaseStore(root, { client: {} });
  for (const bad of ['', 'progress*']) {
    await expect(supabase.deleteKVBefore(bad, '2026-09-24')).rejects.toThrow(/broad kv delete/);
  }

  for (const key of ['demo:day:2026-01-01:1', 'demo:day:2026-09-23:7', 'demo:day:2026-09-24:1']) store.writeKV(key, 'x');
  store.writeKV('progress', '{"active_topics":[]}');
  store.deleteKVBefore('demo:day:', '2026-09-24');
  expect(store.listKV('demo:day:').map((r) => r.key)).toEqual(['demo:day:2026-09-24:1']);
  expect(store.readKV('progress')).toBe('{"active_topics":[]}');
});

// On Supabase a listing stops at the project's max rows, so a sweep that first lists
// the dates to delete can miss the oldest ones. The sweep must not depend on a listing.
it('clears every earlier day, even when a listing of demo rows would come back truncated', async () => {
  for (const day of ['2026-08-01', '2026-09-01', '2026-09-22', '2026-09-23']) {
    store.insertKV(`demo:day:${day}:1`, 'x');
    store.insertKV(`demo:ip:${day}:abcdef0123456789:1`, 'x');
  }
  const list = store.listKV.bind(store);
  // A first page that only reaches the newest earlier day, as a capped response might.
  vi.spyOn(store, 'listKV').mockImplementation((prefix) =>
    prefix === 'demo:' ? list(prefix).filter((r) => r.key.includes(':2026-09-23:')) : list(prefix));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-24T00:01:00Z'));

  expect((await call()).statusCode).toBe(200);
  expect(list('demo:').map((r) => r.key).every((k) => k.includes(':2026-09-24:'))).toBe(true);
});
