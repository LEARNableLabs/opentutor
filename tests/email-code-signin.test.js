import { describe, beforeEach, afterEach, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { accountId, accountKey, ensureAccount, verifyAccountRequest } from '../lib/core/accounts.js';
import { listStudents } from '../lib/core/students.js';
import { accountHandler } from '../api/account.js';

// #354: sign-in and signup with an emailed code, against a mocked Supabase Auth client.
let root, store, client, user, session;
const response = () => ({
  headers: {},
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  setHeader(k, v) { this.headers[k] = v; },
  getHeader(k) { return this.headers[k]; },
});
const req = (body, headers = {}, ip = '192.0.2.1') => ({
  method: body ? 'POST' : 'GET',
  body,
  headers: { host: 'localhost:3000', origin: 'http://localhost:3000', ...headers },
  socket: { remoteAddress: ip },
});
const call = async (request) => {
  const res = response();
  await accountHandler({ getStore: async () => store, clientFactory: () => client })(request, res);
  return res;
};
const send = (email = user.email, ip) => call(req({ action: 'email-code', email }, {}, ip));
const verify = (code = '123456', extra = {}, ip) => call(req({ action: 'email-verify', email: user.email, code, ...extra }, {}, ip));
const cookieHeader = (res) => [res.headers['Set-Cookie'] || []].flat().join('\n');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-email-code-'));
  store = new TutorStore(root, { domains: path.resolve('skills/tutor/domains') });
  vi.stubEnv('SUPABASE_URL', 'http://supabase.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'server-secret');
  vi.stubEnv('OPENTUTOR_PASSWORD', '');
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('OPENTUTOR_EMAIL_CODE_SIGNIN', '1');
  user = {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'learner@example.test',
    email_confirmed_at: '2026-01-01',
    user_metadata: { name: 'Lee', age_statement_accepted_at: '2026-01-01T00:00:00Z' },
  };
  session = { access_token: 'valid', refresh_token: 'refresh', expires_in: 3600 };
  client = {
    auth: {
      getUser: vi.fn(async (token) =>
        token === 'valid'
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'bad', status: 401 } }),
      signInWithPassword: vi.fn(async () => ({ data: { session, user }, error: null })),
      signInWithOtp: vi.fn(async () => ({ data: { user: null, session: null }, error: null })),
      verifyOtp: vi.fn(async ({ token }) => token === '123456'
        ? { data: { session, user }, error: null }
        : { data: { session: null, user: null }, error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } }),
      refreshSession: vi.fn(async () => ({ data: { session, user }, error: null })),
      admin: { updateUserById: vi.fn(async (_id, patch) => ({ data: { user: { ...user, ...patch } }, error: null })) },
    },
  };
});
afterEach(() => {
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('switching it on', () => {
  it('advertises the code option only with the flag and Supabase Auth', async () => {
    expect((await call(req())).body).toMatchObject({ available: true, emailCode: true });
    vi.stubEnv('OPENTUTOR_EMAIL_CODE_SIGNIN', '');
    expect((await call(req())).body).toMatchObject({ available: true, emailCode: false });
    vi.stubEnv('OPENTUTOR_EMAIL_CODE_SIGNIN', '1');
    vi.stubEnv('SUPABASE_URL', '');
    expect((await call(req())).body).toMatchObject({ available: false, emailCode: false });
  });

  it.each(['email-code', 'email-verify'])('refuses %s while it ships dark, before asking Supabase', async (action) => {
    vi.stubEnv('OPENTUTOR_EMAIL_CODE_SIGNIN', '0');
    const res = await call(req({ action, email: user.email, code: '123456' }));
    expect(res.statusCode).toBe(404);
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('refuses cross-origin sends', async () => {
    const res = await call(req({ action: 'email-code', email: user.email }, { origin: 'https://evil.test' }));
    expect(res.statusCode).toBe(403);
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
  });
});

describe('sending a code', () => {
  it('asks Supabase for a code that may create the user, and says how long it lasts', async () => {
    const res = await send();
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ expiresInMinutes: 60, resendAfterSeconds: 60 });
    expect(client.auth.signInWithOtp).toHaveBeenCalledWith({
      email: user.email,
      options: { shouldCreateUser: true, emailRedirectTo: 'http://localhost:3000/login.html' },
    });
    expect(await listStudents(store)).toEqual([]); // nothing exists until the code is entered
  });

  it('answers the same for a new address, a registered one and one Supabase rate-limited', async () => {
    await ensureAccount(store, user);
    const known = await send(user.email, '192.0.2.1');
    const unknown = await send('new@example.test', '192.0.2.2');
    client.auth.signInWithOtp.mockResolvedValueOnce({ data: {}, error: { status: 429, code: 'over_email_send_rate_limit' } });
    const limited = await send('busy@example.test', '192.0.2.3');
    for (const res of [unknown, limited]) {
      expect(res.statusCode).toBe(known.statusCode);
      expect(res.body).toEqual(known.body);
      expect(cookieHeader(res).replace(/=[^;]*/g, '')).toBe(cookieHeader(known).replace(/=[^;]*/g, ''));
    }
  });

  it('answers 503 when Supabase refuses for another reason, and never logs the address', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    client.auth.signInWithOtp.mockResolvedValueOnce({ data: {}, error: { status: 400, code: 'email_address_not_authorized', message: `Email address ${user.email} not authorized` } });
    const res = await send();
    expect(res.statusCode).toBe(503);
    expect(JSON.stringify(log.mock.calls)).not.toContain(user.email);
  });

  it.each(['', 'not-an-email', 'a@b', `${'x'.repeat(250)}@example.test`])('rejects %j before asking Supabase', async (email) => {
    expect((await send(email)).statusCode).toBe(400);
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('limits sends per address, the same for every address, and renews them next window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    for (let i = 0; i < 3; i++) expect((await send(user.email, `192.0.2.${i + 1}`)).statusCode).toBe(200);
    const blocked = await send('LEARNER@example.test', '192.0.2.9');
    expect(blocked.statusCode).toBe(429);
    expect(client.auth.signInWithOtp).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 3; i++) await send('nobody@example.test', `198.51.100.${i + 1}`);
    expect((await send('nobody@example.test', '198.51.100.9')).body).toEqual(blocked.body);
    // No address is kept in the store.
    expect(JSON.stringify(store.listKV('email-code:'))).not.toMatch(/example\.test/i);
    vi.setSystemTime(new Date('2026-12-01T12:15:00Z'));
    expect((await send(user.email, '192.0.2.9')).statusCode).toBe(200);
    vi.setSystemTime(new Date('2026-12-01T12:30:00Z'));
    await send(user.email, '192.0.2.9');
    expect(store.listKV('email-code:send:email:').every(({ key }) => !key.includes('12:00:00'))).toBe(true);
  });

  it('limits sends per client address', async () => {
    for (let i = 0; i < 5; i++) expect((await send(`l${i}@example.test`)).statusCode).toBe(200);
    expect((await send('l9@example.test')).statusCode).toBe(429);
    expect((await send('l9@example.test', '192.0.2.50')).statusCode).toBe(200);
  });
});

describe('entering the code', () => {
  it('issues the same session cookies and answer as a password login', async () => {
    const byCode = await verify();
    const byPassword = await call(req({ action: 'login', email: user.email, password: 'long-password' }));
    expect(byCode.statusCode).toBe(200);
    expect(byCode.body).toEqual(byPassword.body);
    expect(byCode.body.user.id).toBe(accountId(user));
    expect(cookieHeader(byCode)).toBe(cookieHeader(byPassword));
    expect(cookieHeader(byCode)).toMatch(/ot_access=valid; Path=\/; HttpOnly; SameSite=Lax/);
    expect(JSON.stringify(byCode.body)).not.toMatch(/valid|refresh|server-secret/);
    expect(client.auth.verifyOtp).toHaveBeenCalledWith({ email: user.email, token: '123456', type: 'email' });
  });

  it('keeps an existing account and its progress: the same Supabase user is the same student', async () => {
    const before = await ensureAccount(store, user);
    store.forStudent(before.id, before.provisioned_at).markLessonComplete('game-theory', 1, 'high');
    const res = await verify(' 123 456 ');
    expect(res.body.user.id).toBe(before.id);
    expect(await listStudents(store)).toHaveLength(1);
    expect(JSON.parse(store.readKV(accountKey(before.id))).provisioned_at).toBe(before.provisioned_at);
    expect(store.forStudent(before.id, before.provisioned_at).readCompletions()).toMatchObject({ 'game-theory': { 1: {} } });
  });

  it('answers a wrong and an expired code the same way, and creates nothing', async () => {
    const wrong = await verify('000000');
    client.auth.verifyOtp.mockResolvedValueOnce({ data: {}, error: { status: 403, code: 'otp_expired' } });
    const expired = await verify('123456');
    for (const res of [wrong, expired]) {
      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe('invalid_code');
      expect(res.body.error).toMatch(/wrong or has expired/);
      expect(res.headers['Set-Cookie']).toBeUndefined();
    }
    expect(wrong.body).toEqual(expired.body);
    expect(await listStudents(store)).toEqual([]);
  });

  it('passes on rate limits and outages without signing in', async () => {
    client.auth.verifyOtp.mockResolvedValueOnce({ data: {}, error: { status: 429, code: 'over_request_rate_limit' } });
    expect((await verify()).statusCode).toBe(429);
    client.auth.verifyOtp.mockResolvedValueOnce({ data: {}, error: { status: 502, message: 'down' } });
    const down = await verify();
    expect(down.statusCode).toBe(503);
    expect(down.headers['Set-Cookie']).toBeUndefined();
  });

  it.each(['', '12345', 'abcdef', '1234567890123'])('rejects code %j without asking Supabase', async (code) => {
    const res = await verify(code);
    expect(res.statusCode).toBe(400);
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('limits guesses per address before asking Supabase', async () => {
    for (let i = 0; i < 5; i++) await verify('000000', {}, `192.0.2.${i + 1}`);
    const blocked = await verify('123456', {}, '192.0.2.99');
    expect(blocked.statusCode).toBe(429);
    expect(client.auth.verifyOtp).toHaveBeenCalledTimes(5);
  });
});

describe('a new learner (age statement, #467)', () => {
  beforeEach(() => { user = { ...user, user_metadata: {} }; });

  it('keeps the verified session and asks for the statement, creating nothing yet', async () => {
    const res = await verify();
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('age_statement_required');
    expect(cookieHeader(res)).toContain('ot_access=valid');
    expect(await listStudents(store)).toEqual([]);
    // That session opens no workspace while no account exists.
    const pending = { headers: { cookie: 'ot_access=valid; ot_refresh=refresh' } };
    expect(await verifyAccountRequest(pending, store, client)).toBeNull();
  });

  it('finishes the account once the statement is accepted, with the name given', async () => {
    await verify();
    const res = await call(req({ action: 'refresh', ageStatement: true, name: '  Robin  ' }, { cookie: 'ot_refresh=refresh' }));
    expect(res.statusCode).toBe(200);
    const [, patch] = client.auth.admin.updateUserById.mock.calls[0];
    expect(patch.user_metadata.name).toBe('Robin');
    expect(Date.parse(patch.user_metadata.age_statement_accepted_at)).not.toBeNaN();
    expect((await listStudents(store)).map((s) => s.id)).toEqual([accountId(user)]);
  });

  it('never replaces a name the identity already has', async () => {
    user = { ...user, user_metadata: { name: 'Kept' } };
    await verify('123456', { ageStatement: true, name: 'Other' });
    expect(client.auth.admin.updateUserById.mock.calls[0][1].user_metadata.name).toBe('Kept');
  });

  it('sends a parent identity to the parent page and keeps no session', async () => {
    user = { ...user, user_metadata: { signup_role: 'parent' } };
    const res = await verify();
    expect(res.body.code).toBe('parent_account');
    expect(res.headers['Set-Cookie']).toBeUndefined();
  });

  it('keeps no session from a password login that needs the statement (#493 unchanged)', async () => {
    const res = await call(req({ action: 'login', email: user.email, password: 'long-password' }));
    expect(res.body.code).toBe('age_statement_required');
    expect(res.headers['Set-Cookie']).toBeUndefined();
  });
});

describe('with the real Supabase client', () => {
  it('sets the same cookies whether Supabase sends the code or rate-limits the address', async () => {
    const cookiesFor = async (status, ip) => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(
        JSON.stringify(status === 200 ? {} : { code: 'over_email_send_rate_limit', msg: 'rate limited' }),
        { status, headers: { 'content-type': 'application/json' } })));
      const res = response();
      await accountHandler({ getStore: async () => store })(req({ action: 'email-code', email: `a${ip}@example.test` }, {}, `192.0.2.${ip}`), res);
      vi.unstubAllGlobals();
      expect(res.statusCode).toBe(200);
      return cookieHeader(res).replace(/=[^;]*;/g, '=;');
    };
    expect(await cookiesFor(429, 2)).toBe(await cookiesFor(200, 1));
  });
});
