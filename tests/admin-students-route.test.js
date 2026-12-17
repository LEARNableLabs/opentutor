import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TutorState } from '../lib/core/state.js';
import { TutorStore } from '../lib/core/store.js';
import { accountId, accountKey, ensureAccount } from '../lib/core/accounts.js';

// #80 — the provisioning route. It creates and destroys students, so the tests
// that matter most are the ones about who is allowed to call it.

let root, store;

vi.mock('../api/_lib/init.js', () => ({
  getState: async () => store,
  getAdapter: () => ({ generate: async () => ({ text: '' }) }),
  getSkills: () => new Map(),
}));

const handler = (await import('../api/admin/students.js')).default;

const res = () => {
  const r = { statusCode: null, body: null };
  const headers = new Map();
  r.setHeader = (name, value) => headers.set(name, value);
  r.getHeader = (name) => headers.get(name);
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
};

const ADMIN = { authorization: 'Bearer admin-secret' };
const call = async (req) => { const r = res(); await handler(req, r); return r; };

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-admin-'));
  store = new TutorState(root);
  vi.stubEnv('OPENTUTOR_ADMIN_PASSWORD', 'admin-secret');
  vi.stubEnv('OPENTUTOR_PASSWORD', 'student-secret');
});
afterEach(() => {
  store.close?.();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('issues a secure browser session on Vercel and invalidates it on password rotation (#468)', async () => {
  vi.stubEnv('VERCEL', '1');
  const headers = { host: 'tutor.example', origin: 'https://tutor.example' };
  const post = (action, body) => call({ method: 'POST', headers, query: { action }, body });
  const login = await post('login', { password: 'admin-secret' });
  expect(login.statusCode).toBe(200);
  expect(login.body).toEqual({ ok: true });
  const [issued] = login.getHeader('Set-Cookie');
  expect(issued).toMatch(/^ot_admin=[^;]+; Path=\/api\/admin\/students; HttpOnly; SameSite=Strict; Secure$/);
  const cookie = issued.split(';')[0];
  const list = () => call({ method: 'GET', headers: { cookie } });
  expect((await list()).statusCode).toBe(200);
  const logout = await post('logout', {});
  expect(logout.getHeader('Set-Cookie')).toEqual(['ot_admin=; Path=/api/admin/students; HttpOnly; SameSite=Strict; Max-Age=0; Secure']);
  vi.stubEnv('OPENTUTOR_ADMIN_PASSWORD', 'rotated-admin-secret');
  expect((await list()).statusCode).toBe(401);
});

describe('disabled accounts (#131)', () => {
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.test', user_metadata: { age_statement_accepted_at: '2026-01-01T00:00:00Z' } };
  const id = accountId(user);
  const change = (method, headers = ADMIN, query = { id }) => call({ method, headers, query });
  const reenable = (headers = ADMIN) => change('PATCH', headers, { id, action: 'reenable' });

  beforeEach(async () => {
    store = new TutorStore(root);
    await ensureAccount(store, user);
    store.forStudent(id).writeKV('private', 'former state');
  });

  it('shows the tombstone to admins and restores only registry status', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect((await change('DELETE')).statusCode).toBe(200);
    const disabled = { id, status: 'disabled', wipe: 'complete' };
    expect((await call({ method: 'GET', headers: ADMIN })).body).toEqual({ students: [disabled] });
    expect((await change('GET')).body).toEqual(disabled);
    expect((await call({ method: 'GET', headers: {} })).statusCode).toBe(401);
    expect((await reenable({})).statusCode).toBe(401);
    expect((await reenable({ authorization: 'Bearer student-secret' })).statusCode).toBe(401);
    expect(JSON.parse(store.readKV(accountKey(id)))).toEqual(disabled);

    const active = { id, status: 'active' };
    const restores = await Promise.all([reenable(), reenable()]);
    expect(restores.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    expect(restores.find((res) => res.statusCode === 200).body).toEqual(active);
    expect(JSON.parse(store.readKV(accountKey(id)))).toEqual({
      ...active, provisioned_at: expect.any(String), workspace_generation: expect.any(String),
    });
    expect(store.forStudent(id).readKV('private')).toBeNull();
    expect(log.mock.calls).toEqual([['[admin/students] re-enabled account', id]]);
  });

  it('refuses an older tombstone with no wipe marker, since it may be an owner deletion', async () => {
    const legacy = JSON.stringify({ id, status: 'disabled' });
    store.writeKV(accountKey(id), legacy);
    expect(await reenable()).toMatchObject({ statusCode: 409 });
    expect(store.readKV(accountKey(id))).toBe(legacy);
  });

  it('retries removal after writing the completion marker fails', async () => {
    const writeKV = store.writeKV.bind(store);
    vi.spyOn(store, 'writeKV').mockImplementation((key, value) => {
      if (key === accountKey(id) && JSON.parse(value).wipe === 'complete') {
        store.writeKV.mockRestore();
        throw new Error('completion marker write failed');
      }
      return writeKV(key, value);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});

    expect((await change('DELETE')).statusCode).toBe(500);
    expect((await reenable()).statusCode).toBe(409);
    expect(store.forStudent(id).readKV('private')).toBe('former state');
    expect((await change('DELETE')).statusCode).toBe(200);
    expect((await reenable()).statusCode).toBe(200);
    expect(store.forStudent(id).readKV('private')).toBeNull();
  });

  it('finishes an abandoned owner wipe without allowing restoration', async () => {
    store.writeKV(accountKey(id), JSON.stringify({ id, status: 'disabled', selfDeleted: true, wipe: 'pending' }));
    expect((await reenable()).statusCode).toBe(409);
    expect((await change('DELETE')).statusCode).toBe(200);
    expect(JSON.parse(store.readKV(accountKey(id)))).toEqual({ id, status: 'disabled', selfDeleted: true, wipe: 'complete' });
    expect((await reenable()).statusCode).toBe(409);
    expect(store.forStudent(id).readKV('private')).toBeNull();
  });

  it('keeps the account disabled until a retry completes and fences out the displaced wipe', async () => {
    let releaseWipe;
    let startWipe;
    const wiping = new Promise((resolve) => { startWipe = resolve; });
    const blocked = new Promise((resolve) => { releaseWipe = resolve; });
    const finish = store.finishAccountWipe.bind(store);
    vi.spyOn(store, 'finishAccountWipe').mockImplementationOnce(async (...args) => {
      startWipe();
      await blocked;
      return finish(...args);
    });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const removed = change('DELETE');
    await wiping;
    try {
      expect((await reenable()).statusCode).toBe(409);
      expect((await change('DELETE')).statusCode).toBe(200);
      expect((await reenable()).statusCode).toBe(200);
      store.forStudent(id).writeKV('private', 'new state');
    } finally {
      releaseWipe();
      await removed;
    }
    expect((await removed).statusCode).toBe(409);
    expect(JSON.parse(store.readKV(accountKey(id))).status).toBe('active');
    expect(store.forStudent(id).readKV('private')).toBe('new state');
  });

  it('leaves a re-enabled account its new review reminders when a displaced wipe resumes (#593)', async () => {
    const row = `push_sub:${id}`;
    store.writeKV(row, JSON.stringify({ sub: 'old' }));
    let releaseWipe;
    let claimed;
    const claiming = new Promise((resolve) => { claimed = resolve; });
    const blocked = new Promise((resolve) => { releaseWipe = resolve; });
    const cas = store.compareAndSetKV.bind(store);
    vi.spyOn(store, 'compareAndSetKV').mockImplementationOnce(async (...args) => {
      const done = await cas(...args);
      claimed();
      await blocked;
      return done;
    });
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const removed = change('DELETE');
    await claiming;
    try {
      expect((await change('DELETE')).statusCode).toBe(200);
      expect(store.readKV(row)).toBeNull();
      expect((await reenable()).statusCode).toBe(200);
      store.writeKV(row, JSON.stringify({ sub: 'new' }));
    } finally {
      releaseWipe();
      await removed;
    }
    expect((await removed).statusCode).toBe(409);
    expect(JSON.parse(store.readKV(row))).toEqual({ sub: 'new' });
  });
});

describe('who may provision', () => {
  it('turns away a request with no credentials', async () => {
    const r = await call({ method: 'GET', headers: {} });
    expect(r.statusCode).toBe(401);
  });

  it('turns away a student holding the ordinary password', async () => {
    const r = await call({ method: 'POST', headers: { authorization: 'Bearer student-secret' }, body: { userId: 'mallory' } });
    expect(r.statusCode).toBe(401);
    expect(await new TutorState(root).readKV('students')).toBeNull();
  });

  it('refuses outright when no admin password is configured', async () => {
    vi.stubEnv('OPENTUTOR_ADMIN_PASSWORD', '');
    const r = await call({ method: 'GET', headers: ADMIN });
    expect(r.statusCode).toBe(503);
  });

  it('lets the admin in', async () => {
    const r = await call({ method: 'GET', headers: ADMIN });
    expect(r.statusCode).toBe(200);
    expect(r.body).toEqual({ students: [] });
  });
});

describe('provisioning', () => {
  it('creates a student and lists them afterwards', async () => {
    const created = await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice', name: 'Alice' } });
    expect(created.statusCode).toBe(201);
    expect(created.body).toMatchObject({ id: 'alice', name: 'Alice', status: 'active' });

    const listed = await call({ method: 'GET', headers: ADMIN });
    expect(listed.body.students.map((s) => s.id)).toEqual(['alice']);
  });

  it('rejects a bad id with 400, not 500', async () => {
    const r = await call({ method: 'POST', headers: ADMIN, body: { userId: '../etc/passwd' } });
    expect(r.statusCode).toBe(400);
    expect(r.body.error).toMatch(/Invalid student id/);
  });

  it('rejects a duplicate with 409 rather than resetting the existing student', async () => {
    await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice', name: 'Alice' } });
    const again = await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice', name: 'Impostor' } });

    expect(again.statusCode).toBe(409);
    const listed = await call({ method: 'GET', headers: ADMIN });
    expect(listed.body.students[0].name).toBe('Alice');
  });

  it('requires a userId', async () => {
    const r = await call({ method: 'POST', headers: ADMIN, body: {} });
    expect(r.statusCode).toBe(400);
  });
});

describe('decommissioning', () => {
  beforeEach(async () => {
    await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice', name: 'Alice' } });
    new TutorState(root, { userId: 'alice' }).writeUser('# Student Profile\n- **Name:** Alice');
  });

  it('removes the student and their work', async () => {
    const r = await call({ method: 'DELETE', headers: ADMIN, query: { id: 'alice' } });

    expect(r.statusCode).toBe(200);
    expect(fs.existsSync(path.join(root, 'workspace', 'students', 'alice'))).toBe(false);
    expect((await call({ method: 'GET', headers: ADMIN })).body.students).toEqual([]);
  });

  it('404s on someone who does not exist, rather than reporting success', async () => {
    expect((await call({ method: 'DELETE', headers: ADMIN, query: { id: 'nobody' } })).statusCode).toBe(404);
  });

  it('refuses a traversal id with 400 before it reaches a recursive delete', async () => {
    const r = await call({ method: 'DELETE', headers: ADMIN, query: { id: '../../etc' } });
    expect(r.statusCode).toBe(400);
  });

  it('cannot be called by a student', async () => {
    const r = await call({ method: 'DELETE', headers: { authorization: 'Bearer student-secret' }, query: { id: 'alice' } });
    expect(r.statusCode).toBe(401);
    expect(fs.existsSync(path.join(root, 'workspace', 'students', 'alice'))).toBe(true);
  });
});

describe('per-student stats', () => {
  it('reports what one student has done', async () => {
    await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice' } });
    const alice = new TutorState(root, { userId: 'alice' });
    alice.writeCurriculum('knot-theory', { topic: 'Knot theory', lessons: [{ lesson: 1, title: 'A' }, { lesson: 2, title: 'B' }] });
    alice.writeProgress({ active_topics: ['knot-theory'], schedule: {}, history: [] });
    alice.markLessonComplete('knot-theory', 1, 'engaged');

    const r = await call({ method: 'GET', headers: ADMIN, query: { id: 'alice' } });

    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ id: 'alice', active_topics: ['knot-theory'] });
    expect(r.body.topics[0]).toMatchObject({ slug: 'knot-theory', completed: 1, total: 2 });
  });

  it('404s for a student who was never provisioned', async () => {
    expect((await call({ method: 'GET', headers: ADMIN, query: { id: 'ghost' } })).statusCode).toBe(404);
  });

  it('keeps upstream error text out of a failed read (#144)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice' } });
    store.forStudent = () => ({ readProgress: async () => { throw new Error('relation "kv" does not exist'); } });

    const r = await call({ method: 'GET', headers: ADMIN, query: { id: 'alice' } });
    expect(r.statusCode).toBe(500);
    expect(JSON.stringify(r.body)).not.toMatch(/relation|kv/);
  });
});

// #144 — which failures the caller sees is decided by where the error was thrown,
// never by what its text happens to say.
describe('what a failure tells the admin', () => {
  it.each([
    [{ method: 'POST', body: { userId: '../etc/passwd' } }, 400, 'Invalid student id: "../etc/passwd" (letters, digits, - and _, max 64)'],
    [{ method: 'POST', body: { userId: 'acct-1' } }, 400, 'Invalid student id: acct- is reserved for accounts'],
    [{ method: 'POST', body: { userId: 'alice' } }, 409, 'Student alice already exists'],
    [{ method: 'DELETE', query: { id: 'nobody' } }, 404, 'Student nobody not found'],
    [{ method: 'PATCH', query: { id: 'nobody' } }, 404, 'Student nobody not found'],
  ])('a validation error keeps its status and its text: %j', async (req, statusCode, error) => {
    await call({ method: 'POST', headers: ADMIN, body: { userId: 'alice' } });
    expect(await call({ headers: ADMIN, ...req })).toMatchObject({ statusCode, body: { error } });
  });

  it.each(['relation "students" not found', 'kv row already exists', 'Invalid student id column'])(
    'a database error gets the generic 500, however it reads: %s', async (text) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      store.readKV = async () => { throw new Error(text); };
      expect(await call({ method: 'GET', headers: ADMIN })).toMatchObject({ statusCode: 500, body: { error: 'Provisioning failed. See the server log.' } });
    });
});

describe('unsupported methods', () => {
  it('405s rather than falling through', async () => {
    expect((await call({ method: 'PUT', headers: ADMIN })).statusCode).toBe(405);
  });
});


it('serves aggregate model costs only to admins (#298)', async () => {
  store.readModelCalls = vi.fn(async () => [{
    called_at: new Date().toISOString(), purpose: 'demo', model: 'gpt-4o-mini',
    payer: 'deployment', input_tokens: 1_000_000, output_tokens: 0,
  }]);
  const query = { view: 'cost' };
  expect((await call({ method: 'GET', query, headers: { authorization: 'Bearer student-secret' } })).statusCode).toBe(401);
  expect((await call({ method: 'POST', query, headers: ADMIN })).statusCode).toBe(405);
  expect(store.readModelCalls).not.toHaveBeenCalled();
  expect(await call({ method: 'GET', query, headers: ADMIN })).toMatchObject({
    statusCode: 200,
    body: { byPurpose: [{ label: 'demo', calls: 1, estimatedUsd: 0.15 }] },
  });
});
