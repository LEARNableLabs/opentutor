import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { TutorStore } from '../lib/core/store.js';
import { ensureAccount, accountId } from '../lib/core/accounts.js';
import { decommissionStudent } from '../lib/core/students.js';
import { readKey, saveKey } from '../lib/core/llm-access.js';
import { openrouterHandler } from '../api/_lib/openrouter.js';
import accountRoute from '../api/account.js';

const alice = { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.test', email_confirmed_at: '2026-01-01', user_metadata: { name: 'Alice', age_statement_accepted_at: '2026-01-01T00:00:00Z' } };
const bob = { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.test', email_confirmed_at: '2026-01-01', user_metadata: { name: 'Bob', age_statement_accepted_at: '2026-01-01T00:00:00Z' } };
let root, store, openrouter;
const getStore = async (id) => (id == null ? store : store.forStudent(id));
const aliceStore = () => store.forStudent(accountId(alice));

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-openrouter-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  vi.stubEnv('SUPABASE_URL', 'http://supabase.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'server-secret');
  vi.stubEnv('OPENTUTOR_PASSWORD', 'shared');
  vi.stubEnv('VERCEL', '');
  store = new TutorStore(root);
  await ensureAccount(store, alice);
  await ensureAccount(store, bob);
  // Supabase Auth: the access token names the user.
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '');
    const user = { alice, bob }[token];
    return user ? Response.json(user) : Response.json({ msg: 'bad jwt' }, { status: 401 });
  }));
  // OpenRouter, injected.
  openrouter = vi.fn(async (url, init = {}) => {
    if (url.endsWith('/auth/keys')) {
      const body = JSON.parse(init.body);
      if (body.code === 'weird-code') return Response.json({ key: 'sk-or-bad\nkey' });
      return body.code === 'good-code' && body.code_challenge_method === 'S256' ? Response.json({ key: 'sk-or-student' }) : new Response('bad code', { status: 400 });
    }
    if (url.endsWith('/key'))
      return init.headers?.Authorization === 'Bearer sk-or-student'
        ? Response.json({ data: { label: 'OpenTutor', limit_remaining: 5, is_free_tier: false } })
        : new Response('no', { status: 401 });
    return new Response('unexpected', { status: 500 });
  });
});
afterEach(() => {
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const request = (method, body, cookie = 'ot_access=alice') => ({ method, body, headers: { host: 'localhost:3000', origin: 'http://localhost:3000', cookie } });
const response = () => ({ headers: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; } });
const call = async (req) => { const res = response(); await openrouterHandler({ getStore, fetchImpl: openrouter })(req, res); return res; };
const flowCookie = (res) => res.headers['Set-Cookie'].find((c) => c.startsWith('ot_openrouter=')).split(';')[0];

it('sends the student to OpenRouter with a challenge that matches the verifier used to claim the key', async () => {
  const started = await call(request('POST', { action: 'start' }));
  const url = new URL(started.body.url);
  expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
  expect(url.searchParams.get('callback_url')).toBe('http://localhost:3000/learn.html');
  expect(started.headers['Set-Cookie'].find((c) => c.startsWith('ot_openrouter='))).toContain('HttpOnly');

  const connected = await call(request('POST', { action: 'connect', code: 'good-code' }, `ot_access=alice; ${flowCookie(started)}`));
  expect(connected.statusCode).toBe(200);
  expect(connected.body).toEqual({ connected: true, freeTier: false, limitRemaining: 5 });
  const exchange = JSON.parse(openrouter.mock.calls.find(([u]) => u.endsWith('/auth/keys'))[1].body);
  expect(createHash('sha256').update(exchange.code_verifier).digest('base64url')).toBe(url.searchParams.get('code_challenge'));
  expect(await readKey(aliceStore())).toEqual({ provider: 'openrouter', apiKey: 'sk-or-student' });
  expect(JSON.stringify(connected.body) + JSON.stringify(connected.headers)).not.toContain('sk-or-student');
});

it('prefills a $1 credit limit on the OpenRouter consent page (#515)', async () => {
  const started = await call(request('POST', { action: 'start' }));
  expect(started.statusCode).toBe(200);
  expect(new URL(started.body.url).searchParams.get('limit')).toBe('1');
});

it('refuses a connection with no flow, another account\'s flow, or a code OpenRouter rejects', async () => {
  const bobs = await call(request('POST', { action: 'start' }, 'ot_access=bob'));
  expect((await call(request('POST', { action: 'connect', code: 'good-code' }))).statusCode).toBe(400);
  expect((await call(request('POST', { action: 'connect', code: 'good-code' }, `ot_access=alice; ${flowCookie(bobs)}`))).statusCode).toBe(400);
  const alices = await call(request('POST', { action: 'start' }));
  expect((await call(request('POST', { action: 'connect', code: 'bad-code' }, `ot_access=alice; ${flowCookie(alices)}`))).statusCode).toBe(502);
  expect(await readKey(aliceStore())).toBeNull();
});

it('reports the trial and the connection, and forgets the key on disconnect', async () => {
  expect((await call(request('GET'))).body).toEqual({
    connected: false, trialLessons: 10, trialLessonsLeft: 10, limitRemaining: null, chat: { remaining: 10 },
  });
  vi.stubEnv('OPENTUTOR_TRIAL_LESSONS', '4');
  expect((await call(request('GET'))).body).toMatchObject({ trialLessons: 4, trialLessonsLeft: 4 });
  delete process.env.OPENTUTOR_TRIAL_LESSONS;
  await saveKey(aliceStore(), 'sk-or-student');
  expect((await call(request('GET'))).body).toMatchObject({ connected: true, limitRemaining: 5 });
  expect((await call(request('POST', { action: 'disconnect' }))).body).toEqual({ connected: false });
  expect(await readKey(aliceStore())).toBeNull();
});

it('is only for self-signup accounts', async () => {
  const res = await call({ method: 'GET', headers: { host: 'localhost:3000', authorization: 'Bearer shared' } });
  expect(res.statusCode).toBe(403);
});

it('refuses a key that is not a plain token, and stores nothing', async () => {
  const started = await call(request('POST', { action: 'start' }));
  const res = await call(request('POST', { action: 'connect', code: 'weird-code' }, `ot_access=alice; ${flowCookie(started)}`));
  expect(res.statusCode).toBe(502);
  expect(await readKey(aliceStore())).toBeNull();
  expect(openrouter.mock.calls.some(([u]) => u.endsWith('/key'))).toBe(false);
});

it('gives every OpenRouter call a deadline', async () => {
  const started = await call(request('POST', { action: 'start' }));
  await call(request('POST', { action: 'connect', code: 'good-code' }, `ot_access=alice; ${flowCookie(started)}`));
  expect(openrouter.mock.calls.length).toBeGreaterThan(0);
  expect(openrouter.mock.calls.every(([, init]) => init?.signal instanceof AbortSignal)).toBe(true);
});

it('still reports the connection when OpenRouter cannot be reached', async () => {
  await saveKey(aliceStore(), 'sk-or-student');
  openrouter.mockImplementation(async () => { throw new Error('network down'); });
  const res = await call(request('GET'));
  expect(res.statusCode).toBe(200);
  expect(res.body).toMatchObject({ connected: true, limitRemaining: null });
  expect(res.body.chat).toEqual({ remaining: null });
});

it.each([
  ['an exhausted balance', 200, 0, 'no_credits'],
  ['a negative balance', 200, -0.01, 'no_credits'],
  ['an explicit payment refusal', 402, null, 'no_credits'],
  ['a revoked key', 401, null, 'reconnect'],
  ['no key limit', 200, null, undefined],
  ['an upstream outage', 503, null, undefined],
])('reports Ask access for %s without removing the saved key', async (_case, status, limitRemaining, reason) => {
  await saveKey(aliceStore(), 'sk-or-student');
  openrouter.mockResolvedValue(Response.json({ data: { limit_remaining: limitRemaining } }, { status }));
  const res = await call(request('GET'));
  expect(res.statusCode).toBe(200);
  expect(res.body).toMatchObject({ connected: true, limitRemaining });
  expect(res.body.chat).toEqual(reason ? { remaining: null, reason } : { remaining: null });
});

it('says connected for a stored key that no longer opens, matching the reconnect prompt', async () => {
  await saveKey(aliceStore(), 'sk-or-student');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'rotated-secret');
  expect((await call(request('GET'))).body).toMatchObject({ connected: true, limitRemaining: null, chat: { remaining: null, reason: 'reconnect' } });
});

it('reports when the shared trial budget or the chat allowance blocks Ask (#462)', async () => {
  vi.stubEnv('OPENTUTOR_TRIAL_CHAT_TURNS', '2');
  vi.stubEnv('OPENTUTOR_TRIAL_CALLS_PER_DAY', '0');
  expect((await call(request('GET'))).body.chat).toEqual({ remaining: 2, reason: 'daily_limit' });
  vi.stubEnv('OPENTUTOR_TRIAL_CHAT_TURNS', '0');
  expect((await call(request('GET'))).body.chat).toEqual({ remaining: 0, reason: 'chat_limit' });
  await saveKey(aliceStore(), 'sk-or-student');
  expect((await call(request('GET'))).body.chat).toEqual({ remaining: null });
});

// The Hobby plan's 12-function limit means /api/openrouter is served by the
// account function (vercel.json rewrites it with ?via=openrouter).
it('dispatches /api/account and /api/openrouter from one function', async () => {
  const owner = { method: 'GET', headers: { host: 'localhost:3000', authorization: 'Bearer shared' } };
  const denied = response();
  await accountRoute({ ...owner, query: { via: 'openrouter' } }, denied);
  expect(denied.statusCode).toBe(403); // the owner has no account to connect

  const plain = response();
  await accountRoute(owner, plain);
  expect(plain.statusCode).toBe(200);
  expect(plain.body).toEqual({ user: null, available: true, emailCode: false, local: false });
});

// #246: a student may paste a key instead of connecting through OpenRouter.
it('saves a pasted key only after OpenRouter accepts it, and never sends it back', async () => {
  const saved = await call(request('POST', { action: 'save', key: '  sk-or-student  ' }));
  expect(saved.statusCode).toBe(200);
  expect(saved.body).toEqual({ connected: true, freeTier: false, limitRemaining: 5 });
  expect(openrouter).toHaveBeenCalledWith(expect.stringMatching(/\/key$/), expect.objectContaining({ headers: { Authorization: 'Bearer sk-or-student' } }));
  expect(await readKey(aliceStore())).toEqual({ provider: 'openrouter', apiKey: 'sk-or-student' });
  expect(JSON.stringify(saved.body) + JSON.stringify(saved.headers)).not.toContain('sk-or-student');
});

it('does not store a pasted key OpenRouter rejects', async () => {
  const res = await call(request('POST', { action: 'save', key: 'sk-or-revoked' }));
  expect(res.statusCode).toBe(400);
  expect(res.body.error).toMatch(/OpenRouter did not accept that key/);
  expect(JSON.stringify(res.body)).not.toContain('sk-or-revoked');
  expect(await readKey(aliceStore())).toBeNull();
});

it.each([
  ['empty', ''],
  ['blank', '   '],
  ['not a string', 42],
  ['a line break', 'sk-or-a\nb'],
  ['too long', 'x'.repeat(513)],
])('refuses a pasted key that is %s without asking OpenRouter', async (_case, key) => {
  const res = await call(request('POST', { action: 'save', key }));
  expect(res.statusCode).toBe(400);
  expect(openrouter).not.toHaveBeenCalled();
  expect(await readKey(aliceStore())).toBeNull();
});

it('lets only a self-signup account save a key, from the same origin', async () => {
  const owner = await call({ method: 'POST', body: { action: 'save', key: 'sk-or-student' }, headers: { host: 'localhost:3000', authorization: 'Bearer shared' } });
  expect(owner.statusCode).toBe(403);
  const crossSite = await call({ ...request('POST', { action: 'save', key: 'sk-or-student' }), headers: { host: 'localhost:3000', origin: 'https://evil.test', cookie: 'ot_access=alice' } });
  expect(crossSite.statusCode).toBe(403);
  expect(openrouter).not.toHaveBeenCalled();
  expect(await readKey(aliceStore())).toBeNull();
});

// #240: validate the direct-provider key before replacing the single saved credential.
it.each([
  ['anthropic', 'api.anthropic.com', '/v1/messages', 'x-api-key', 'claude-haiku-4-5-20251001',
    { content: [{ type: 'text', text: 'OK' }], usage: { input_tokens: 2, output_tokens: 1 } }],
  ['openai', 'api.openai.com', '/v1/chat/completions', 'authorization', 'gpt-5.4-mini-2026-03-17',
    { choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }],
])('validates %s on its own endpoint, seals it, and reports and removes only Alice’s key', async (provider, hostname, pathname, header, model, reply) => {
  const key = 'fixture-direct-secret';
  const auth = globalThis.fetch;
  const upstream = vi.fn(async () => Response.json(reply));
  vi.stubGlobal('fetch', (url, init) => new URL(url).hostname === 'supabase.test' ? auth(url, init) : upstream(url, init));
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://deployment-proxy.test');
  vi.stubEnv('OPENAI_BASE_URL', 'https://deployment-proxy.test');
  vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'deployment-secret');

  const saved = await call(request('POST', { action: 'save', provider, key, userId: accountId(bob) }));
  expect(saved.statusCode).toBe(200);
  expect(saved.body).toEqual({ connected: true, provider });
  expect(JSON.stringify([saved.body, saved.headers])).not.toContain(key);
  expect(upstream).toHaveBeenCalledOnce();
  const [[url, init]] = upstream.mock.calls;
  expect(new URL(url).host).toBe(hostname);
  expect(new URL(url).pathname).toBe(pathname);
  const headers = new Headers(init.headers);
  expect(headers.get(header)).toBe(provider === 'openai' ? `Bearer ${key}` : key);
  expect(JSON.stringify([...headers])).not.toContain('deployment-secret');
  expect(JSON.parse(init.body)).toMatchObject({ model, [provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: 1 });
  expect(aliceStore().readKV('openrouter_key')).not.toContain(key);
  expect((await call(request('GET'))).body).toMatchObject({ connected: true, provider, limitRemaining: null });
  expect((await call(request('GET', undefined, 'ot_access=bob'))).body.connected).toBe(false);
  expect(upstream).toHaveBeenCalledOnce();
  expect(openrouter).not.toHaveBeenCalled();
  expect((await call(request('POST', { action: 'disconnect' }))).body).toEqual({ connected: false });
  expect(aliceStore().readKV('openrouter_key')).toBeNull();
});

it.each([
  [401, 'invalid_api_key', /rejected the key/],
  [402, 'billing_error', /out of credits/],
  [429, 'insufficient_quota', /out of credits/],
  [429, 'rate_limit_exceeded', /rate-limited/],
  [500, 'server_error', /unavailable/],
])('summarizes OpenAI validation failure %i %s without retaining the failed key', async (status, code, message) => {
  await saveKey(aliceStore(), 'sk-or-student');
  const before = aliceStore().readKV('openrouter_key');
  const key = 'fixture-direct-secret';
  const auth = globalThis.fetch;
  const upstream = vi.fn(async () => Response.json({ error: { code, message: `upstream-private ${key}` } }, { status }));
  vi.stubGlobal('fetch', (url, init) => new URL(url).hostname === 'supabase.test' ? auth(url, init) : upstream(url, init));
  const result = await call(request('POST', { action: 'save', provider: 'openai', key }));
  expect(result.statusCode).toBe(status === 500 ? 503 : 400);
  expect(result.body.error).toMatch(message);
  expect(JSON.stringify([result.body, result.headers])).not.toMatch(/fixture-direct-secret|upstream-private/);
  expect(upstream).toHaveBeenCalledOnce();
  expect(aliceStore().readKV('openrouter_key')).toBe(before);
});

it('rejects unknown providers before sending credentials anywhere', async () => {
  const result = await call(request('POST', { action: 'save', provider: 'other', key: 'sk-or-student' }));
  expect(result.statusCode).toBe(400);
  expect(openrouter).not.toHaveBeenCalled();
  expect(aliceStore().readKV('openrouter_key')).toBeNull();
});

it('cannot save a credential if the account is deleted while validation is in flight (#240)', async () => {
  const auth = globalThis.fetch;
  vi.stubGlobal('fetch', async (url, init) => {
    if (new URL(url).hostname === 'supabase.test') return auth(url, init);
    await decommissionStudent(store, accountId(alice));
    return Response.json({ choices: [{ message: { content: 'OK' } }] });
  });
  const saved = await call(request('POST', { action: 'save', provider: 'openai', key: 'fixture-direct-secret' }));
  expect(saved.statusCode).toBe(401);
  expect(aliceStore().readKV('openrouter_key')).toBeNull();
});
