import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { TutorStore } from '../lib/core/store.js';
import { issueStudentToken, authenticateStudent, revokeStudentToken } from '../lib/core/student-auth.js';
import { workspaceDir, completionsFile } from '../lib/core/progress.js';
import {
  accountId,
  accountKey,
  ensureAccount,
  ensureObserver,
  verifyAccountRequest,
  createAccountClient,
  cookies,
} from '../lib/core/accounts.js';
import { listStudents, decommissionStudent, provisionStudent, reenableAccount } from '../lib/core/students.js';
import { authenticateRequest, authFailure } from '../api/_lib/auth.js';
import { accountHandler } from '../api/account.js';
import { onboardTurn } from '../api/onboard.js';
import { parentHandler } from '../api/_lib/parent.js';
import { learningEvent } from '../lib/core/learning-events.js';
import { publicCatalog } from '../lib/core/catalog.js';
let root, store, client, user;
const response = () => ({
  headers: {},
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
  setHeader(k, v) {
    this.headers[k] = v;
  },
  getHeader(k) {
    return this.headers[k];
  },
});
const req = (body, headers = {}) => ({
  method: 'POST',
  body,
  headers: { host: 'localhost:3000', origin: 'http://localhost:3000', ...headers },
});
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-accounts-'));
  store = new TutorStore(root, { domains: path.resolve('skills/tutor/domains') });
  vi.stubEnv('SUPABASE_URL', 'http://supabase.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'server-secret');
  vi.stubEnv('OPENTUTOR_PASSWORD', 'shared');
  vi.stubEnv('VERCEL', '');
  user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'alice@example.test',
    email_confirmed_at: '2026-01-01',
    user_metadata: { name: 'Alice', age_statement_accepted_at: '2026-01-01T00:00:00Z' },
  };
  const session = { access_token: 'valid', refresh_token: 'refresh', expires_in: 3600 };
  client = {
    auth: {
      getUser: vi.fn(async (token) =>
        token === 'valid'
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'bad', status: 401 } },
      ),
      signInWithPassword: vi.fn(async () => ({ data: { session, user } })),
      signUp: vi.fn(async () => ({ data: { user, session: null } })),
      refreshSession: vi.fn(async () => ({ data: { session, user } })),
      exchangeCodeForSession: vi.fn(async () => ({ data: { session, user } })),
      admin: {
        deleteUser: vi.fn(async () => ({ data: { user: null }, error: null })),
        updateUserById: vi.fn(async () => ({ data: { user }, error: null })),
      },
    },
  };
});
afterEach(() => {
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const call = async (request) => {
  const res = response();
  await accountHandler({ getStore: async () => store, clientFactory: () => client })(request, res);
  return res;
};

describe('student data export (#520)', () => {
  const exportData = { action: 'export' };
  const session = 'ot_access=valid';

  it('exports only the authenticated workspace for account and token students', async () => {
    const alice = await ensureAccount(store, user);
    await provisionStudent(store, 'bob');
    const token = await issueStudentToken(store, 'bob');
    const digest = store.readKV('student_credential:bob');
    for (const [state, name] of [[store.forStudent(alice.id, alice.provisioned_at), 'Alice'], [store.forStudent('bob'), 'Bob'], [store, 'Owner']]) {
      state.writeUser(`${name} profile`);
      state.writeProgress({ active_topics: ['game-theory'], history: [] });
      state.markLessonComplete('game-theory', 1, name);
      state.writeDomainFile('game-theory', 'learning.md', `${name} learning notes`);
      state.writeDomainFile('game-theory', 'practice-feedback.md', `${name} feedback`);
      state.writeKV('learner_record', JSON.stringify({ observations: [], note: `${name} learner note` }));
      state.writeKV('generated_topic:custom', JSON.stringify({ topic: `${name} topic`, level: 'beginner', curriculum: { topic: name }, files: {}, draft: { lease: 'internal checkpoint' } }));
      state.writeKV('web_lesson:game-theory', JSON.stringify({ plan: {}, step: 1, history: [{ role: 'user', content: `${name} answer` }] }));
      state.writeKV('web_lesson:damaged', '{');
      state.recordLearningEvents([learningEvent('topic_added', 'custom', { topic: 'custom', name })]);
      state.writeKV('openrouter_key', 'fixture sealed key');
      state.writeKV('provider_key', 'fixture plaintext key');
      if (state !== store) state.writeKV('student_credential:bob', 'fixture scoped digest');
    }
    for (const [headers, id, name, other] of [
      [{ cookie: session, authorization: `Bearer ${token}` }, alice.id, 'Alice', 'Bob'],
      [{ authorization: `Bearer ${token}` }, 'bob', 'Bob', 'Alice'],
      [{ cookie: `ot_legacy=${token}` }, 'bob', 'Bob', 'Alice'],
    ]) {
      const res = await call(req({ ...exportData, userId: other === 'Bob' ? 'bob' : alice.id }, headers));
      expect(res.statusCode).toBe(200);
      expect(res.headers['Cache-Control']).toBe('private, no-store');
      expect(res.body).toMatchObject({
        student: { id },
        profile: `${name} profile`,
        progress: { active_topics: ['game-theory'] },
        learnerRecord: { note: `${name} learner note` },
        completions: { 'game-theory': { 1: { engagement: name } } },
        topics: [{ slug: 'game-theory', learning: `${name} learning notes`, feedback: `${name} feedback` }],
        generatedTopics: [{ slug: 'custom', topic: `${name} topic`, curriculum: { topic: name } }],
        inFlightLessons: [{ slug: 'game-theory', lesson: { history: [{ role: 'user', content: `${name} answer` }] } }],
        learningEvents: [{ event: 'topic_added', data: { name } }],
      });
      const json = JSON.stringify(res.body);
      for (const marker of [other, 'Owner', 'fixture sealed key', 'fixture plaintext key', 'fixture scoped digest', 'internal checkpoint', token, digest]) {
        expect(json).not.toContain(marker);
      }
    }
  });

  it('rejects anonymous, unnamed, invalid, observer and cross-origin requests', async () => {
    await ensureAccount(store, user);
    await provisionStudent(store, 'bob');
    const token = await issueStudentToken(store, 'bob');
    for (const [status, headers] of [
      [401, {}],
      [403, { authorization: 'Bearer shared' }],
      [401, { cookie: 'ot_access=invalid', authorization: `Bearer ${token}` }],
      [401, { cookie: 'ot_obs_access=observer', authorization: `Bearer ${token}` }],
      [403, { cookie: session, origin: 'https://elsewhere.test' }],
    ]) {
      const res = await call(req(exportData, headers));
      expect(res.statusCode).toBe(status);
      expect(Object.keys(res.body)).toEqual(['error']);
    }
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('OPENTUTOR_PASSWORD', '');
    expect((await call(req(exportData, { authorization: `Bearer ${token}` }))).statusCode).toBe(200);
    expect((await call(req(exportData))).statusCode).toBe(403);
  });

  it('discards the export if the token is revoked during a read', async () => {
    await provisionStudent(store, 'bob');
    const token = await issueStudentToken(store, 'bob');
    const read = vi.spyOn(TutorStore.prototype, 'readUser').mockImplementation(async () => {
      await revokeStudentToken(store, 'bob');
      return 'New occupant profile';
    });
    const res = await call(req(exportData, { authorization: `Bearer ${token}` }));
    expect(read).toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid or revoked student token.' });
  });

  it('returns a generic error when a scoped read fails', async () => {
    await ensureAccount(store, user);
    vi.spyOn(TutorStore.prototype, 'readUser').mockImplementation(() => {
      throw new Error('private upstream detail');
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call(req(exportData, { cookie: session }));
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Your data could not be downloaded. Please try again.' });
    expect(log.mock.calls.flat().join(' ')).not.toContain('private upstream detail');
  });
});

it('returns only public session data while setting HttpOnly cookies', async () => {
  const res = await call(req({ action: 'login', email: user.email, password: 'long-password' }));
  expect(res.statusCode).toBe(200);
  expect(res.body.user.id).toBe(accountId(user));
  expect(JSON.stringify(res.body)).not.toMatch(/valid|refresh|server-secret/);
  expect(res.headers['Set-Cookie'].join(';')).toContain('HttpOnly; SameSite=Lax');
  expect((await listStudents(store)).map((s) => s.id)).toEqual([accountId(user)]);
});
it('waits for email confirmation before creating any student data', async () => {
  const res = await call(req({ action: 'signup', ageStatement: true, email: user.email, password: 'long-password' }));
  expect(res.body.message).toContain('Check your email');
  expect(await listStudents(store)).toEqual([]);
});
// #314: behind a web server that adds HTTPS, we receive plain HTTP with the public Host, while
// the browser's Origin says https.
const proxied = (headers = {}) =>
  req(
    { action: 'legacy', credential: 'shared' },
    { host: 'tutor.example.com', origin: 'https://tutor.example.com', ...headers },
  );
const legacyCookie = (res) =>
  res.headers['Set-Cookie'].filter((c) => c.startsWith('ot_legacy=')).at(-1);

it.each(['https', 'HTTPS', 'https, http'])(
  'signs in behind a proxy reporting X-Forwarded-Proto: %s, with a Secure cookie (#314)',
  async (proto) => {
    vi.stubEnv('OPENTUTOR_PUBLIC_URL', '');
    const res = await call(proxied({ 'x-forwarded-proto': proto }));
    expect(res.statusCode).toBe(200);
    expect(legacyCookie(res)).toMatch(/^ot_legacy=shared;.*; Secure$/);
  },
);
it.each([
  ['no forwarded header', { 'x-forwarded-proto': undefined }],
  ['a proxy that reports http', { 'x-forwarded-proto': 'http' }],
  ['another site', { origin: 'https://evil.test' }],
  ['the same name on another port', { origin: 'https://tutor.example.com:8443' }],
  ['an opaque origin', { origin: 'null' }],
  ['no origin', { origin: undefined }],
  ['a Host that is not a host', { host: 'evil.test/x', origin: 'https://evil.test/x' }],
])('refuses a proxied sign-in with %s (#314)', async (_case, headers) => {
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', '');
  const res = await call(proxied({ 'x-forwarded-proto': 'https', ...headers }));
  expect(res.statusCode).toBe(403);
  expect(res.headers['Set-Cookie']).toBeUndefined();
});
it('takes an https OPENTUTOR_PUBLIC_URL without a forwarded header, and sets Secure (#314)', async () => {
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', 'https://tutor.example.com');
  const res = await call(proxied({ host: 'localhost:3000' }));
  expect(res.statusCode).toBe(200);
  expect(legacyCookie(res)).toContain('; Secure');
});
it('marks the password cookie Secure whenever the proxy reports https (#314)', async () => {
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', '');
  const res = await call(
    proxied({ origin: 'http://tutor.example.com', 'x-forwarded-proto': 'https' }),
  );
  expect(res.statusCode).toBe(200);
  expect(legacyCookie(res)).toContain('; Secure');
});
it('keeps a pinned OPENTUTOR_PUBLIC_URL pinned, whatever the proxy headers say (#314)', async () => {
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', 'https://pinned.example.com');
  expect((await call(proxied({ 'x-forwarded-proto': 'https' }))).statusCode).toBe(403);
});
it('leaves a plain HTTP sign-in working, without Secure (#314)', async () => {
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', '');
  const res = await call(req({ action: 'legacy', credential: 'shared' }));
  expect(res.statusCode).toBe(200);
  expect(legacyCookie(res)).not.toContain('Secure');
});

const legacy = (credential, ip = '192.0.2.10', headers = {}) => ({
  ...req({ action: 'legacy', credential }, headers),
  socket: { remoteAddress: ip },
});

it('caps concurrent legacy attempts per socket address before checking the credential (#131)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-01T12:01:00Z'));
  const attempts = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    call(legacy('invalid', '192.0.2.10', { 'x-forwarded-for': `198.51.100.${i + 1}` })),
  ));
  expect(attempts.filter((res) => res.statusCode === 401)).toHaveLength(5);
  expect(attempts.filter((res) => res.statusCode === 429)).toHaveLength(3);

  const blocked = await call(legacy('shared'));
  expect(blocked.statusCode).toBe(429);
  expect(blocked.body).toEqual((await call(legacy('invalid'))).body);
  expect(blocked.headers['Set-Cookie']).toBeUndefined();
  expect((await call(legacy('shared', '192.0.2.20'))).statusCode).toBe(200);
});

it('renews the legacy allowance at the next window and clears older claims (#131)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-01T12:14:59Z'));
  for (let i = 0; i < 5; i++) expect((await call(legacy('shared'))).statusCode).toBe(200);
  expect((await call(legacy('shared'))).statusCode).toBe(429);

  vi.setSystemTime(new Date('2026-10-01T12:15:00Z'));
  expect((await call(legacy('shared'))).statusCode).toBe(200);
  expect(store.listKV('legacy:ip:')).toHaveLength(6);

  vi.setSystemTime(new Date('2026-10-01T12:30:00Z'));
  expect((await call(legacy('shared'))).statusCode).toBe(200);
  expect(store.listKV('legacy:ip:')).toHaveLength(2);
});

it('uses the Vercel client address when clients share the same platform socket (#131)', async () => {
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('OPENTUTOR_PUBLIC_URL', '');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-01T12:01:00Z'));
  const signIn = (ip) => call(legacy('shared', '192.0.2.10', {
    origin: 'https://localhost:3000',
    'x-forwarded-for': ip,
  }));
  for (let i = 0; i < 5; i++) expect((await signIn('198.51.100.1')).statusCode).toBe(200);
  expect((await signIn('198.51.100.1')).statusCode).toBe(429);
  expect((await signIn('198.51.100.2')).statusCode).toBe(200);
});

it('fails legacy sign-in closed when the attempt store is unavailable (#131)', async () => {
  vi.spyOn(store, 'listKV').mockRejectedValue(new Error('store unavailable'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await call(legacy('shared'));
  expect(res.statusCode).toBe(503);
  expect(res.headers['Set-Cookie']).toBeUndefined();
});

it('rejects cross-origin login, refresh, logout, reset and callback before invoking the provider', async () => {
  for (const action of ['login', 'refresh', 'logout', 'reset', 'callback'])
    expect((await call(req({ action }, { origin: 'https://evil.test' }))).statusCode).toBe(403);
  expect(client.auth.getUser).not.toHaveBeenCalled();
});
it('keeps concurrent accounts, isolates state and rejects reserved legacy IDs', async () => {
  const bob = { ...user, id: '22222222-2222-4222-8222-222222222222' };
  await Promise.all([
    ensureAccount(store, user),
    ensureAccount(store, bob),
    ensureAccount(store, user),
  ]);
  expect(await listStudents(store)).toHaveLength(2);
  store.forStudent(accountId(user)).writeUser('Alice private');
  expect(store.forStudent(accountId(bob)).readUser()).not.toContain('Alice private');
  await expect(provisionStudent(store, accountId(user))).rejects.toThrow('reserved');
});
it('keeps deletion tombstones and blocks both old sessions and fresh login', async () => {
  await ensureAccount(store, user);
  await decommissionStudent(store, accountId(user));
  expect(await listStudents(store)).toEqual([]);
  expect(
    await verifyAccountRequest(req({}, { cookie: 'ot_access=valid' }), store, client),
  ).toBeNull();
  await expect(ensureAccount(store, user)).rejects.toThrow('disabled');
  expect(
    (await call(req({ action: 'login', email: user.email, password: 'long-password' }))).statusCode,
  ).toBe(403);
});
it('uses the verified identity after an admin re-enables an account with no saved name (#131)', async () => {
  await ensureAccount(store, user);
  const id = accountId(user);
  await decommissionStudent(store, id);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  await reenableAccount(store, id);
  const restored = { id, name: user.user_metadata.name };
  expect(await verifyAccountRequest(req({}, { cookie: 'ot_access=valid' }), store, client)).toMatchObject(restored);
  expect(await ensureAccount(store, user)).toMatchObject(restored);
  expect(JSON.parse(store.readKV(accountKey(id)))).toEqual({
    id, status: 'active', provisioned_at: expect.any(String), workspace_generation: expect.any(String),
  });
});
it('refuses to re-enable a tombstone written before the wipe marker existed (#131)', async () => {
  await ensureAccount(store, user);
  const id = accountId(user);
  const legacyTombstone = JSON.stringify({ id, status: 'disabled' });
  store.writeKV(accountKey(id), legacyTombstone);
  await expect(reenableAccount(store, id)).rejects.toMatchObject({ status: 409 });
  expect(store.readKV(accountKey(id))).toBe(legacyTombstone);
});
it('keeps a no-marker tombstone permanent when an admin decommissions it, then refuses re-enable (#131)', async () => {
  await ensureAccount(store, user);
  const id = accountId(user);
  store.writeKV(accountKey(id), JSON.stringify({ id, status: 'disabled' }));
  await decommissionStudent(store, id);
  expect(JSON.parse(store.readKV(accountKey(id)))).toMatchObject({ status: 'disabled', wipe: 'complete', selfDeleted: true });
  await expect(reenableAccount(store, id)).rejects.toMatchObject({ status: 409 });
  expect(JSON.parse(store.readKV(accountKey(id))).status).toBe('disabled');
});
it.each([false, true])('fences pending onboarding when its model returns after restore=%s', async (restoreFirst) => {
  const student = await ensureAccount(store, user);
  const authReq = req({}, { cookie: 'ot_access=valid' });
  const account = await verifyAccountRequest(authReq, store, client);
  const oldState = store.forStudent(student.id, account.generation);
  const started = Promise.withResolvers();
  const result = Promise.withResolvers();
  const pending = onboardTurn({
    state: oldState, skills: new Map([['onboarding', 'Onboarding fixture']]), getAdapter: () => ({
      generate() { started.resolve(); return result.promise; },
    }),
  }, { message: 'Game Theory', history: [{ role: 'user', content: 'Private onboarding history' }] });

  await started.promise;
  await decommissionStudent(store, student.id);
  if (restoreFirst) await reenableAccount(store, student.id);
  result.resolve({ text: '<TOPIC>game-theory</TOPIC>' });
  await pending;
  if (!restoreFirst) await reenableAccount(store, student.id);

  expect(store.forStudent(student.id).readKV('user_profile')).toBeNull();
});

it('records learning events again after restoration and rejects late events from the old generation', async () => {
  const login = req({ action: 'login', email: user.email, password: 'long-password' });
  await call(login);
  const id = accountId(user);
  const auth = await verifyAccountRequest(req({}, { cookie: 'ot_access=valid' }), store, client);
  const oldState = store.forStudent(id, auth.generation);
  expect(store.readLearningEventsForReport()).toHaveLength(1);

  await decommissionStudent(store, id);
  await reenableAccount(store, id);
  expect(oldState.recordLearningEvents([learningEvent('session_started', 'old', {})])).toBe(false);
  await call(login);
  expect(store.readLearningEventsForReport()).toHaveLength(1);
  expect(store.readLearningEventsForReport()[0].data).toMatchObject({ first_of_day: true });
});

it('allows new parent consent after restoration without carrying over old links', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const previous = await ensureAccount(store, user);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(user)));
  const handler = parentHandler({ getStore: async () => store });
  const parent = async (method) => {
    const res = response();
    await handler({ ...req({ action: 'invite' }, { cookie: 'ot_access=valid' }), method }, res, { view: 'sharing' });
    return res;
  };
  expect((await parent('POST')).statusCode).toBe(201);
  expect((await parent('GET')).body.links).toHaveLength(1);

  await decommissionStudent(store, previous.id);
  await reenableAccount(store, previous.id);
  expect(await parent('GET')).toMatchObject({ statusCode: 200, body: { links: [] } });
  expect((await parent('POST')).statusCode).toBe(201);
  expect((await parent('GET')).body.links).toHaveLength(1);
});

it('rejects an invalid account cookie even when the shared password header is correct', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ msg: 'bad token' }, { status: 401 })),
  );
  const auth = await authenticateRequest(
    req({}, { cookie: 'ot_access=bad', authorization: 'Bearer shared' }),
    async () => store,
  );
  expect(auth.ok).toBe(false);
});
it('answers 503 without clearing cookies when refresh fails from an outage, not a rejected token', async () => {
  client.auth.refreshSession = vi.fn(async () => ({
    data: {},
    error: { message: 'fetch failed', status: 0 },
  }));
  const res = await call(req({ action: 'refresh' }, { cookie: 'ot_refresh=refresh' }));
  expect(res.statusCode).toBe(503);
  expect(res.headers['Set-Cookie']).toBeUndefined();
});
it('keeps a rotated session when checking it hits an outage, instead of losing it to a 401', async () => {
  client.auth.refreshSession = vi.fn(async () => ({
    data: { session: { access_token: 'valid', refresh_token: 'rotated', expires_in: 3600 }, user },
  }));
  client.auth.getUser = vi.fn(async () => ({ data: { user: null }, error: { message: 'fetch failed', status: 0 } }));
  const res = await call(req({ action: 'refresh' }, { cookie: 'ot_refresh=refresh' }));
  expect(res.statusCode).toBe(503);
  expect(res.headers['Set-Cookie'].join(';')).toContain('ot_refresh=rotated');
});
it('tells a signed-in browser sign-in is unavailable during an outage, not that it is signed out', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ msg: 'db unavailable' }, { status: 503 })),
  );
  const res = await call({ method: 'GET', headers: { host: 'localhost:3000', cookie: 'ot_access=valid' } });
  expect(res.statusCode).toBe(503);
  expect(res.body.user).toBeUndefined();
});
it('treats a Supabase outage on session verification as misconfigured, never as root access', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ msg: 'db unavailable' }, { status: 503 })),
  );
  const auth = await authenticateRequest(req({}, { cookie: 'ot_access=valid' }), async () => store);
  expect(auth.ok).toBe(false);
  expect(auth.misconfigured).toBe(true);
  expect(auth.userId).not.toBe(null);
});
it('enforces origin on cookie-auth mutations while preserving explicit bearer clients', async () => {
  // Routes gate on `ok`, so `forbidden` alone would not prove the request is refused (#318).
  for (const cookie of ['ot_legacy=shared', 'ot_access=valid']) {
    const refused = await authenticateRequest(
      req({}, { cookie, origin: 'https://evil.test' }),
      async () => store,
    );
    expect(refused).toMatchObject({ ok: false, forbidden: true });
    expect(authFailure(refused).status).toBe(403);
  }
  expect(
    (
      await authenticateRequest(
        req({}, { authorization: 'Bearer shared', origin: undefined }),
        async () => store,
      )
    ).ok,
  ).toBe(true);
});
it('stores PKCE verifier in a secure cookie and sends a challenge to Supabase', async () => {
  vi.stubEnv('VERCEL', '1');
  let payload;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, options) => {
      payload = JSON.parse(options.body);
      return Response.json(user);
    }),
  );
  const request = req({}, { host: 'app.test', origin: 'https://app.test' }),
    res = response();
  await createAccountClient(request, res).auth.signUp({
    email: user.email,
    password: 'long-password',
    options: { emailRedirectTo: 'https://app.test/login.html' },
  });
  expect(payload.code_challenge).toBeTruthy();
  expect(payload.code_challenge_method).toBe('s256');
  // auth-js writes three `-code-verifier` keys (slot, flow index, legacy) into this one
  // cookie; the browser keeps the last, so that one must be the verifier behind the challenge.
  const header = res.headers['Set-Cookie'].filter((s) => s.startsWith('ot_verifier=')).at(-1);
  expect(header).toContain('HttpOnly');
  expect(header).toContain('Secure');
  const verifier = JSON.parse(cookies({ headers: { cookie: header.split(';')[0] } }).ot_verifier);
  expect(createHash('sha256').update(verifier).digest('base64url')).toBe(payload.code_challenge);
});
it('refuses anonymous callers once accounts are configured, even with no shared password', async () => {
  vi.stubEnv('OPENTUTOR_PASSWORD', '');
  const anonymous = { method: 'GET', headers: { host: 'localhost:3000' } };
  expect((await authenticateRequest(anonymous, async () => store)).ok).toBe(false);
  // The original passwordless single-user install, with no accounts, stays open.
  vi.stubEnv('SUPABASE_URL', '');
  expect((await authenticateRequest(anonymous, async () => store)).ok).toBe(true);
});
it('refuses password reset by email until email is set up, the same way for every address (#133)', async () => {
  client.auth.resetPasswordForEmail = vi.fn();
  const known = await call(req({ action: 'forgot', email: user.email }));
  const unknown = await call(req({ action: 'forgot', email: 'nobody@example.test' }));
  expect(known.statusCode).toBe(404);
  expect(unknown.statusCode).toBe(404);
  expect(known.body).toEqual({ error: 'Password reset by email is not available yet.' });
  expect(known.body).toEqual(unknown.body);
  expect(client.auth.resetPasswordForEmail).not.toHaveBeenCalled();
});
it('never mints a legacy bearer token for an account, which only Supabase sessions may reach', async () => {
  await ensureAccount(store, user);
  await expect(issueStudentToken(store, accountId(user))).rejects.toThrow('reserved');
});
it('public catalog hides bot starter and full builds without relying on markers (#131)', () => {
  const dir = path.join(root, 'skills/tutor/domains/game-theory');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'curriculum.json'),
    JSON.stringify({ topic: 'Math', lessons: [{ title: 'Numbers', status: 'completed' }] }),
  );
  store.writeKV(
    'generated_topic:private',
    JSON.stringify({ curriculum: { topic: 'Private', lessons: [{}] } }),
  );
  for (const [slug, marker] of [
    ['bot-starter', { preliminary: true }],
    ['bot-full', { preliminary: false }],
    ['bot-legacy', {}],
  ]) {
    const bot = path.join(root, 'skills/tutor/domains', slug);
    fs.mkdirSync(bot, { recursive: true });
    fs.writeFileSync(path.join(bot, 'curriculum.json'), JSON.stringify({
      topic: 'Private bot topic', lessons: [{ title: 'Private lesson' }], ...marker,
    }));
  }
  expect(publicCatalog(root)).toMatchObject([
    { slug: 'game-theory', topic: 'Math', total: 1, level: null, prerequisites: [], preview: ['Numbers'] },
  ]);
});
it('requires a verified recovery grant rather than an ordinary login for password reset', async () => {
  await ensureAccount(store, user);
  expect(
    (
      await call(
        req(
          { action: 'reset', password: 'another-password' },
          { cookie: 'ot_access=valid; ot_refresh=refresh' },
        ),
      )
    ).statusCode,
  ).toBe(401);
});
it('rejects account bootstrap when a legacy ID would collide', async () => {
  store.writeKV('students', JSON.stringify([{ id: accountId(user), name: 'Older student' }]));
  await expect(ensureAccount(store, user)).rejects.toThrow('conflicts');
});
it('binds recovery grants to their user, token and expiry and rejects tampering', async () => {
  const { grantRecovery, canReset, signFlow, readFlow } = await import('../lib/core/accounts.js');
  const res = response();
  grantRecovery(req({}), res, user, { access_token: 'valid' });
  const cookie = res.headers['Set-Cookie'][0].split(';')[0] + '; ot_access=valid';
  expect(canReset(req({}, { cookie }), { id: accountId(user) })).toBe(true);
  expect(
    canReset(req({}, { cookie: cookie.replace('ot_access=valid', 'ot_access=other') }), {
      id: accountId(user),
    }),
  ).toBe(false);
  expect(canReset(req({}, { cookie }), { id: 'someone-else' })).toBe(false);
  expect(readFlow(signFlow({ intent: 'recovery' }, -1))).toBeNull();
  expect(readFlow(signFlow({ intent: 'signup' }) + 'tampered')).toBeNull();
});

// ── #160: a self-signup account deletes itself ────────────────────────────────
const DELETE_ME = { action: 'delete', confirm: 'DELETE' };
const SESSION = 'ot_access=valid; ot_refresh=refresh';
const cleared = (res, name) =>
  (res.headers['Set-Cookie'] || []).some((c) => c.startsWith(`${name}=;`) && c.includes('Max-Age=0'));
// Alice (the caller), Bob (another account) and the owner (the unnamed store), each
// with a profile, progress, a completed lesson and a sealed OpenRouter key.
async function seed() {
  const alice = (await ensureAccount(store, user)).id;
  const bob = (
    await ensureAccount(store, { ...user, id: '22222222-2222-4222-8222-222222222222', user_metadata: { name: 'Bob', age_statement_accepted_at: '2026-01-01T00:00:00Z' } })
  ).id;
  for (const [state, who] of [[store.forStudent(alice), 'Alice'], [store.forStudent(bob), 'Bob'], [store, 'Owner']]) {
    state.writeUser(`${who} private`);
    state.markLessonComplete('math', 1);
    state.writeKV('openrouter_key', `${who} sealed`);
  }
  return { alice, bob };
}
const kept = (id) => {
  const state = id ? store.forStudent(id) : store;
  return {
    profile: state.readUser(),
    key: state.readKV('openrouter_key'),
    history: state.readProgress().history?.length,
    completions: fs.existsSync(completionsFile(workspaceDir(store.dataDir, id))),
  };
};
// Checks the directory before building a scoped store: building one recreates it.
const wiped = (id) =>
  !fs.existsSync(workspaceDir(store.dataDir, id)) && store.forStudent(id).listKV('').length === 0;

it('deletes a self-signup account, its data and then its Auth user, and nobody else\'s (#160)', async () => {
  const { alice, bob } = await seed();
  const before = { bob: kept(bob), owner: kept(null) };
  const atDelete = [];
  client.auth.admin.deleteUser = vi.fn(async () => {
    atDelete.push({
      status: JSON.parse(store.readKV(accountKey(alice))).status,
      workspace: fs.existsSync(workspaceDir(store.dataDir, alice)),
    });
    return { data: { user: null }, error: null };
  });
  const res = await call(req(DELETE_ME, { cookie: SESSION }));
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({ ok: true });
  // The Auth id is the one Supabase verified, and it goes last: disabled and wiped first.
  expect(client.auth.admin.deleteUser).toHaveBeenCalledWith(user.id);
  expect(atDelete).toEqual([{ status: 'disabled', workspace: false }]);
  expect(wiped(alice)).toBe(true);
  // The tombstone keeps the account out without keeping who it was.
  expect(JSON.parse(store.readKV(accountKey(alice)))).toEqual({ id: alice, status: 'disabled', selfDeleted: true, wipe: 'complete' });
  await expect(reenableAccount(store, alice)).rejects.toMatchObject({ status: 409 });
  for (const name of ['ot_access', 'ot_refresh', 'ot_legacy']) expect(cleared(res, name), name).toBe(true);
  expect({ bob: kept(bob), owner: kept(null) }).toEqual(before);
  expect(before.bob.profile).toBe('Bob private');
  expect((await listStudents(store)).map((s) => s.id)).toEqual([bob]);
});

it('keeps a deleted account out: its old session and a fresh login both fail (#160)', async () => {
  await seed();
  expect((await call(req(DELETE_ME, { cookie: SESSION }))).statusCode).toBe(200);
  // The fake still accepts the old token, as Supabase would if the Auth user were
  // left behind. The disabled registry row is what keeps the account out.
  expect(await verifyAccountRequest(req({}, { cookie: SESSION }), store, client)).toBeNull();
  expect((await call(req(DELETE_ME, { cookie: SESSION }))).statusCode).toBe(401);
  expect(
    (await call(req({ action: 'login', email: user.email, password: 'long-password' }))).statusCode,
  ).toBe(403);
  expect(client.auth.admin.deleteUser).toHaveBeenCalledTimes(1);
});

it('refuses deletion without the typed confirmation, a session, the same origin or an account, and changes nothing (#160)', async () => {
  const { alice, bob } = await seed();
  await provisionStudent(store, 'carol');
  const token = await issueStudentToken(store, 'carol');
  const before = kept(alice);
  for (const [status, body, headers] of [
    [400, { action: 'delete' }, { cookie: SESSION }],
    [400, { action: 'delete', confirm: 'delete' }, { cookie: SESSION }],
    [401, DELETE_ME, {}],
    [401, DELETE_ME, { cookie: 'ot_access=expired; ot_refresh=refresh' }],
    [401, DELETE_ME, { cookie: 'ot_refresh=refresh' }],
    [403, DELETE_ME, { cookie: SESSION, origin: 'https://evil.test' }],
    [403, DELETE_ME, { authorization: 'Bearer shared' }],
    [403, DELETE_ME, { 'x-opentutor-password': 'shared' }],
    [403, DELETE_ME, { cookie: 'ot_legacy=shared' }],
    [403, DELETE_ME, { authorization: `Bearer ${token}` }],
    [403, DELETE_ME, { cookie: `ot_legacy=${token}` }],
  ]) {
    const res = await call(req(body, headers));
    expect([res.statusCode, res.headers['Set-Cookie']], JSON.stringify({ body, headers })).toEqual([
      status,
      undefined,
    ]);
  }
  expect(client.auth.admin.deleteUser).not.toHaveBeenCalled();
  expect(kept(alice)).toEqual(before);
  expect((await listStudents(store)).map((s) => s.id).sort()).toEqual([alice, bob, 'carol'].sort());
  expect((await authenticateStudent(store, token))?.id).toBe('carol');
});

it.each([
  ['throws', async () => { throw new Error('fetch failed'); }],
  ['returns an error', async () => ({ data: { user: null }, error: { message: 'Database error deleting user', status: 500 } })],
])('still wipes the data and signs out when deleting the Auth user %s (#160)', async (_how, deleteUser) => {
  const { alice } = await seed();
  client.auth.admin.deleteUser = vi.fn(deleteUser);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await call(req(DELETE_ME, { cookie: SESSION }));
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({ ok: true, authDeleted: false });
  expect(wiped(alice)).toBe(true);
  expect(JSON.parse(store.readKV(accountKey(alice))).status).toBe('disabled');
  for (const name of ['ot_access', 'ot_refresh']) expect(cleared(res, name), name).toBe(true);
  // The operator is told which Auth user is left to remove.
  const logged = log.mock.calls.map((args) => args.join(' ')).join('\n');
  expect(logged).toContain('[account] auth user not deleted:');
  expect(logged).toContain(user.id);
});

it('answers a generic 500 and keeps the Auth user when wiping the data fails (#160)', async () => {
  const { alice } = await seed();
  vi.spyOn(TutorStore.prototype, 'deleteAllStudentState').mockImplementation(() => {
    throw new Error('SQLITE_IOERR: disk I/O error at /srv/opentutor/data.db');
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await call(req(DELETE_ME, { cookie: SESSION }));
  expect(res.statusCode).toBe(500);
  expect(res.body).toEqual({ error: 'Your account could not be deleted. Please try again.' });
  expect(client.auth.admin.deleteUser).not.toHaveBeenCalled();
  expect(res.headers['Set-Cookie']).toBeUndefined();
  expect(log.mock.calls.flat().join(' ')).toContain('SQLITE_IOERR');
  // What docs/deployment.md tells the operator to do: decommission again, which finishes it.
  vi.restoreAllMocks();
  await decommissionStudent(store, alice);
  expect(wiped(alice)).toBe(true);
});

// #244: a refused signup or login used to leave no trace, and a rate limit read like a typo.
it.each(['signup', 'login'])('logs why Supabase refused a %s, without the email', async (action) => {
  const refusal = { data: { user: null, session: null }, error: { status: 422, code: 'weak_password', message: `Password for ${user.email} is weak` } };
  client.auth.signUp.mockResolvedValueOnce(refusal);
  client.auth.signInWithPassword.mockResolvedValueOnce(refusal);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await call(req({ action, ageStatement: true, email: user.email, password: 'long-password' }));
  expect(res.statusCode).toBe(400);
  expect(res.body.error).toMatch(action === 'signup' ? /Could not create the account/ : /Could not sign in/);
  const logged = log.mock.calls.map((args) => args.join(' ')).join('\n');
  expect(logged).toContain(`[account] ${action} refused: 422 weak_password`);
  expect(logged).not.toContain(user.email);
});

it.each(['signup', 'login'])('tells a rate-limited %s to wait, instead of blaming the details', async (action) => {
  const limited = { data: { user: null, session: null }, error: { status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' } };
  client.auth.signUp.mockResolvedValueOnce(limited);
  client.auth.signInWithPassword.mockResolvedValueOnce(limited);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await call(req({ action, ageStatement: true, email: user.email, password: 'long-password' }));
  expect(res.statusCode).toBe(429);
  expect(res.body.error).toBe('Too many sign-in attempts right now. Please wait a few minutes and try again.');
});

// #467: signup needs a self-declared age statement; only its acceptance and time are kept.
describe('age statement at signup (#467)', () => {
  it.each([undefined, false, 'true', 1, null])('refuses signup without the statement (%s) before any account is made', async (ageStatement) => {
    const res = await call(req({ action: 'signup', email: user.email, password: 'long-password', ageStatement }));
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/13 or older/);
    expect(client.auth.signUp).not.toHaveBeenCalled();
  });

  it('answers the same for a known and an unknown email', async () => {
    const a = await call(req({ action: 'signup', email: 'a@example.test', password: 'long-password' }));
    const b = await call(req({ action: 'signup', email: user.email, password: 'long-password' }));
    expect([a.statusCode, a.body]).toEqual([b.statusCode, b.body]);
  });

  it('keeps only that the statement was accepted, and when, and logging in needs none', async () => {
    await call(req({ action: 'signup', ageStatement: true, birthDate: '2010-01-01', email: user.email, password: 'long-password', name: 'Ada' }));
    const [{ options }] = client.auth.signUp.mock.calls[0];
    expect(Object.keys(options.data).sort()).toEqual(['age_statement_accepted_at', 'name']);
    expect(Date.parse(options.data.age_statement_accepted_at)).not.toBeNaN();
    const login = await call(req({ action: 'login', email: user.email, password: 'long-password' }));
    expect(login.statusCode).toBe(200);
  });
});

describe('new students need the age statement (#493)', () => {
  it('refuses to provision an identity with no acceptance, e.g. one made by parent signup', async () => {
    const parentMade = { ...user, id: '33333333-3333-4333-8333-333333333333', user_metadata: { name: 'Pat' } };
    await expect(ensureAccount(store, parentMade)).rejects.toMatchObject({ code: 'AGE_STATEMENT_REQUIRED' });
    expect(await store.readKV(accountKey(accountId(parentMade)))).toBeFalsy();
  });

  it('lets an account that already exists sign in without it', async () => {
    await ensureAccount(store, user);
    const later = { ...user, user_metadata: { name: 'Alice' } };
    await expect(ensureAccount(store, later)).resolves.toMatchObject({ status: 'active' });
  });
});

describe('accepting the age statement at login (#493)', () => {
  const old = () => { user = { ...user, user_metadata: { name: 'Old' } }; };
  const login = (extra = {}) => call(req({ action: 'login', email: user.email, password: 'long-password', ...extra }));

  it('answers a clear confirm-your-age state and creates nothing, until it is accepted', async () => {
    old();
    const res = await login();
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('age_statement_required');
    expect(await listStudents(store)).toEqual([]);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(JSON.stringify(res.headers)).not.toContain('ot_access=valid');
  });

  it('tells a parent identity to use the parent page, with or without the statement', async () => {
    user = { ...user, user_metadata: { name: 'Pat', signup_role: 'parent' } };
    for (const extra of [{}, { ageStatement: true }]) {
      const res = await login(extra);
      expect(res.statusCode).toBe(403);
      expect(res.body.code).toBe('parent_account');
      expect(res.body.error).toContain('/parent.html');
    }
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(await listStudents(store)).toEqual([]);
  });

  it('records acceptance on the verified Auth user and provisions', async () => {
    old();
    const res = await login({ ageStatement: true });
    expect(res.statusCode).toBe(200);
    const [id, patch] = client.auth.admin.updateUserById.mock.calls[0];
    expect(id).toBe(user.id);
    expect(Date.parse(patch.user_metadata.age_statement_accepted_at)).not.toBeNaN();
    expect(patch.user_metadata.name).toBe('Old');
    expect((await listStudents(store)).map((s) => s.id)).toEqual([accountId(user)]);
  });

  it('never lets a parent identity become a student', async () => {
    user = { ...user, user_metadata: { signup_role: 'parent' } };
    const res = await login({ ageStatement: true });
    expect(res.statusCode).toBe(403);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(await listStudents(store)).toEqual([]);
  });

  it('treats a pre-marker parent (observer record, no signup_role) as a parent', async () => {
    user = { ...user, user_metadata: { name: 'Pat' } };
    await store.insertParentObserver({ id: `obs-${accountId(user).slice(5)}`, name: 'Pat', email: user.email });
    for (const extra of [{}, { ageStatement: true }]) {
      const res = await login(extra);
      expect(res.statusCode).toBe(403);
      expect(res.body.code).toBe('parent_account');
    }
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(await listStudents(store)).toEqual([]);
  });

  it('still refuses a parent who already holds the reserved registry row', async () => {
    user = { ...user, user_metadata: { name: 'Pat' } };
    await ensureObserver(store, user);
    const res = await login({ ageStatement: true });
    expect(res.statusCode).toBe(403);
    expect(await listStudents(store)).toEqual([]);
    expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it('does not provision when recording acceptance fails', async () => {
    old();
    client.auth.admin.updateUserById.mockResolvedValue({ data: null, error: { message: 'x' } });
    const res = await login({ ageStatement: true });
    expect(res.statusCode).toBe(503);
    expect(await listStudents(store)).toEqual([]);
  });
});
