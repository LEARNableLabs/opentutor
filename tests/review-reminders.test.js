import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import { createHash } from 'node:crypto';
import os from 'os';
import path from 'path';
import { TutorStore } from '../lib/core/store.js';
import { decommissionStudent, provisionStudent } from '../lib/core/students.js';
import { authenticateStudent, issueStudentToken } from '../lib/core/student-auth.js';
import { accountKey } from '../lib/core/accounts.js';
import { registerConcepts } from '../lib/core/spaced-repetition.js';
import { PUSH_INDEX, pushRequest, sendDueReminders, validSubscription } from '../lib/core/review-reminders.js';
import { remindersHandler } from '../api/_lib/reminders.js';

// #593: review reminders by Web Push.

const ENV = { VAPID_PUBLIC_KEY: 'BPublicKeyForTests', VAPID_PRIVATE_KEY: 'private-key-for-tests' };
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } };
const NOON = new Date('2026-12-16T12:00:00Z');

let dir, root;
beforeEach(() => {
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-reminders-'));
  root = new TutorStore(dir);
});
afterEach(() => {
  root.close();
  fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const studentState = (id) => root.forStudent(id);
// An account (#129), as signup creates it; reminders are for accounts and the owner (#625).
const account = async (id, status = 'active') => root.writeKV(accountKey(id), JSON.stringify({ id, status, provisioned_at: '2026-12-01T00:00:00.000Z' }));
const setStatus = (id, status) => account(id, status);
const subscribe = (id, body = { subscription: SUB, timeZone: 'Europe/Rome' }) =>
  pushRequest({ state: id == null ? root : studentState(id), root, userId: id }, { method: 'POST', body, env: ENV });
// One concept due on the given day.
const dueOn = (state, day) => state.updateProgress((p) => {
  p.spaced_repetition = registerConcepts({}, 'game-theory', ['Nash equilibrium'], new Date('2026-12-01T12:00:00Z'));
  Object.values(p.spaced_repetition)[0].next_review = day;
});

describe('validSubscription', () => {
  it('accepts a push service subscription and nothing that points elsewhere', () => {
    expect(validSubscription(SUB)).toEqual(SUB);
    for (const endpoint of [
      'http://fcm.googleapis.com/x', 'https://example.com/push', 'https://fcm.googleapis.com.evil.com/x',
      'https://127.0.0.1/x', 'https://localhost/x', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x', 'not a url',
    ]) expect(validSubscription({ ...SUB, endpoint }), endpoint).toBeNull();
    expect(validSubscription({ ...SUB, endpoint: 'https://web.push.apple.com/abc' })).not.toBeNull();
    expect(validSubscription({ endpoint: SUB.endpoint, keys: { p256dh: 'x', auth: SUB.keys.auth } })).toBeNull();
    expect(validSubscription(null)).toBeNull();
  });
});

describe('pushRequest', () => {
  it('reports whether push is set up and whether this student is subscribed', async () => {
    await account('acct-ada');
    const get = (env) => pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'GET', env });
    expect((await get({})).body).toEqual({ configured: false, publicKey: null, subscribed: false, retired: false, endpoint: null });
    expect((await get(ENV)).body).toEqual({ configured: true, publicKey: ENV.VAPID_PUBLIC_KEY, subscribed: false, retired: false, endpoint: null });
    await subscribe('acct-ada');
    // The endpoint tells the browser holding it from another one, whose switch stays off.
    expect((await get(ENV)).body).toMatchObject({ subscribed: true, retired: false, endpoint: SUB.endpoint });
  });

  it('refuses a subscription when push is not set up, or when it is not one', async () => {
    const state = studentState('acct-ada');
    expect((await pushRequest({ state, root, userId: 'acct-ada' }, { method: 'POST', body: { subscription: SUB }, env: {} })).status).toBe(503);
    expect((await subscribe('acct-ada', { subscription: { ...SUB, endpoint: 'https://example.com/x' } })).status).toBe(400);
    expect(root.listKV(PUSH_INDEX)).toEqual([]);
  });

  it('keeps the subscription in the student\'s store and only an index row in the shared one', async () => {
    expect((await subscribe('acct-ada')).body).toEqual({ subscribed: true });
    expect(JSON.parse(studentState('acct-ada').readKV('push_subscription'))).toEqual({ subscription: SUB, timeZone: 'Europe/Rome', rev: expect.any(String) });
    const [row] = root.listKV(PUSH_INDEX);
    expect(row.key).toBe('push_sub:acct-ada');
    expect(JSON.parse(row.value)).toEqual({ sub: expect.stringMatching(/^[\w-]{22}$/), rev: expect.any(String) }); // no endpoint, no time zone
    expect(row.value).not.toContain('fcm.googleapis.com'); // no endpoint in the shared store
    expect(root.readKV('push_subscription')).toBeFalsy();

    await pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'DELETE', env: ENV });
    expect(studentState('acct-ada').readKV('push_subscription')).toBeFalsy();
    expect(JSON.parse(root.readKV('push_sub:acct-ada'))).toEqual({}); // no subscription left to name
  });

  it('drops a time zone the browser could not have sent', async () => {
    await subscribe('acct-ada', { subscription: SUB, timeZone: 'Not/AZone' });
    expect(JSON.parse(studentState('acct-ada').readKV('push_subscription'))).toEqual({ subscription: SUB, rev: expect.any(String) });
  });
});

describe('sendDueReminders', () => {
  const run = (send, options = {}) => sendDueReminders({ root, getState: async (id) => studentState(id), send, now: NOON, ...options });

  beforeEach(async () => {
    await account('acct-ada');
    await subscribe('acct-ada');
  });

  it('sends one reminder on a day something is due, and no second one that day', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ checked: 1, sent: 1 });
    expect(send).toHaveBeenCalledWith(SUB, expect.any(String));
    expect(JSON.parse(send.mock.calls[0][1])).toEqual({
      title: 'Time for a quick review', body: '“Nash equilibrium” is ready for a quick review.', url: '/learn.html?topic=game-theory',
    });
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(await run(send, { now: new Date('2026-12-17T12:00:00Z') })).toMatchObject({ sent: 1 });
  });

  const classOf = async (ids) => {
    for (const id of ids) {
      if (id !== 'acct-ada') await account(id);
      await subscribe(id, { subscription: { ...SUB, endpoint: `${SUB.endpoint}-${id}` }, timeZone: 'Europe/Rome' });
      dueOn(studentState(id), '2026-12-16');
    }
  };
  const hangsFor = (slow) => vi.fn((subscription) => (subscription.endpoint.endsWith(slow)
    ? new Promise(() => {}) // a push service that never answers
    : Promise.resolve()));

  it('keeps reminding others while a push service hangs', async () => {
    await classOf(['acct-ada', 'acct-bob', 'acct-cy', 'acct-dee']);
    const send = hangsFor('-ada');
    const job = run(send, { concurrency: 2 });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(4));
    expect(send.mock.calls.map(([sub]) => sub.endpoint.split('-').pop()).sort()).toEqual(['ada', 'bob', 'cy', 'dee']);
    void job;
  });

  it('starts no one after its time budget and leaves them for the next run', async () => {
    await classOf(['acct-ada', 'acct-bob', 'acct-cy']);
    let t = 0;
    const send = vi.fn(async () => { t += 1000; });
    expect(await run(send, { concurrency: 1, budgetMs: 1500, clock: () => t })).toMatchObject({ sent: 2, deferred: 1 });
    expect(await run(send, { concurrency: 1, budgetMs: 1500, clock: () => t })).toMatchObject({ sent: 1, deferred: 0 });
  });

  it('starts from a different student each day', async () => {
    await classOf(['acct-ada', 'acct-bob', 'acct-cy']);
    const first = async (now) => {
      const send = vi.fn(async () => {});
      await run(send, { concurrency: 1, now });
      return send.mock.calls[0][0].endpoint.split('-').pop();
    };
    const days = ['2026-12-16', '2026-12-17', '2026-12-18'].map((d) => new Date(`${d}T12:00:00Z`));
    const firsts = [];
    for (const day of days) {
      for (const id of ['acct-ada', 'acct-bob', 'acct-cy']) dueOn(studentState(id), day.toISOString().slice(0, 10));
      firsts.push(await first(day));
    }
    expect(new Set(firsts).size).toBe(3);
  });

  it('sends nothing when nothing is due', async () => {
    dueOn(studentState('acct-ada'), '2026-12-20');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('counts the day in the student\'s own time zone', async () => {
    // 23:30 UTC on the 15th is already the 16th in Rome.
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send, { now: new Date('2026-12-15T23:30:00Z') })).toMatchObject({ sent: 1 });
  });

  it('waits for the student\'s morning when asked to', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send, { now: new Date('2026-12-16T05:00:00Z'), fromHour: 9 })).toMatchObject({ sent: 0 }); // 06:00 in Rome
    expect(await run(send, { now: new Date('2026-12-16T08:30:00Z'), fromHour: 9 })).toMatchObject({ sent: 1 }); // 09:30 in Rome
  });

  const gone = () => Object.assign(new Error('Gone'), { statusCode: 410 });
  const get = async () => (await pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'GET', env: ENV })).body;

  it('retires a subscription its push service dropped, shows it, and takes a new one', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    expect(await run(vi.fn(async () => { throw gone(); }))).toMatchObject({ sent: 0, retired: 1 });
    expect(await get()).toMatchObject({ subscribed: false, retired: true, endpoint: null });
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 0 }); // nothing goes to a retired subscription
    await subscribe('acct-ada', { subscription: { ...SUB, endpoint: `${SUB.endpoint}-renewed` }, timeZone: 'Europe/Rome' });
    expect(await get()).toMatchObject({ subscribed: true, retired: false });
    expect(await run(send)).toMatchObject({ sent: 1 }); // the dropped send didn't use up the day
  });

  it('does not retire a subscription saved while an older one was being sent to', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const renewed = { ...SUB, endpoint: `${SUB.endpoint}-renewed` };
    expect(await run(vi.fn(async () => {
      await subscribe('acct-ada', { subscription: renewed, timeZone: 'Europe/Rome' }); // another browser, mid-send
      throw gone();
    }))).toMatchObject({ retired: 1 });
    expect(await get()).toMatchObject({ subscribed: true, retired: false, endpoint: renewed.endpoint });
  });

  it.each([[410], [500]])('gives the day back when a send fails (%i) while a new subscription is saved', async (statusCode) => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const renewed = { ...SUB, endpoint: `${SUB.endpoint}-renewed` };
    await run(vi.fn(async () => {
      await subscribe('acct-ada', { subscription: renewed, timeZone: 'Europe/Rome' }); // another browser, mid-send
      throw Object.assign(new Error('failed'), { statusCode });
    }));
    const row = JSON.parse(root.readKV('push_sub:acct-ada'));
    expect(row.last).toBeUndefined();
    expect(row.gone).toBeUndefined(); // the row names the new subscription, which isn't retired
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 1 });
    expect(send.mock.calls[0][0].endpoint).toBe(renewed.endpoint);
  });

  it('sends once to a subscriber when two runs overlap', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const send = vi.fn(async () => { await gate; });
    const first = run(send);
    const second = run(send);
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    const results = await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.sent).sort()).toEqual([0, 1]);
  });

  it('keeps the day\'s limit when reminders are turned off and on again', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 1 });
    await pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'DELETE', env: ENV });
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(JSON.parse(root.readKV('push_sub:acct-ada'))).toEqual({ last: '2026-12-16' }); // the row keeps the day
    await subscribe('acct-ada');
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(await run(send, { now: new Date('2026-12-17T12:00:00Z') })).toMatchObject({ sent: 1 });
  });

  it('tries again next run after a failed send', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run(vi.fn(async () => { throw Object.assign(new Error('Server error'), { statusCode: 500 }); }))).toMatchObject({ sent: 0, failed: 1 });
    expect(error.mock.calls.join(' ')).not.toContain('acct-ada'); // no student id in the log
    expect(await run(vi.fn(async () => {}))).toMatchObject({ sent: 1 });
  });

  it('keeps the day claimed when a send gets no answer, since it may have been delivered (#593)', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await run(vi.fn(async () => { throw new Error('socket hang up'); }))).toMatchObject({ sent: 0, failed: 1 });
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(await run(send, { now: new Date('2026-12-17T12:00:00Z') })).toMatchObject({ sent: 1 }); // tomorrow as usual
  });

  it('signing out of one browser leaves the subscription another browser saved since (#593)', async () => {
    const other = { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/other' };
    const remove = (endpoint) => pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'DELETE', endpoint, env: ENV });
    await subscribe('acct-ada', { subscription: other });
    const saved = root.readKV('push_sub:acct-ada');
    expect((await remove(SUB.endpoint)).body).toEqual({ subscribed: true });
    expect(JSON.parse(studentState('acct-ada').readKV('push_subscription')).subscription.endpoint).toBe(other.endpoint);
    expect(root.readKV('push_sub:acct-ada')).toBe(saved);
    expect(await run(vi.fn(async () => {}))).toMatchObject({ sent: 0 }); // nothing due yet
    expect((await remove(other.endpoint)).body).toEqual({ subscribed: false });
    expect(JSON.parse(root.readKV('push_sub:acct-ada'))).toEqual({});
    expect((await pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'GET', env: ENV })).body.subscribed).toBe(false);
  });

  it('keeps the index row of a subscription saved between removing and updating the row (#593)', async () => {
    const other = { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/other' };
    const state = studentState('acct-ada');
    const cas = state.compareAndSetKV.bind(state);
    state.compareAndSetKV = async (...args) => {
      const done = await cas(...args);
      await subscribe('acct-ada', { subscription: other }); // another browser saves right after
      return done;
    };
    await pushRequest({ state, root, userId: 'acct-ada' }, { method: 'DELETE', endpoint: SUB.endpoint, env: ENV });
    expect(JSON.parse(root.readKV('push_sub:acct-ada')).sub).toBeTruthy();
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 1 });
    expect(send.mock.calls[0][0].endpoint).toBe(other.endpoint);
  });

  it('sends nothing to a subscription the index row does not name (#593)', async () => {
    // ada opted in; then a late write the index never accepted (a revoked legacy token's save)
    // overwrote the store with another browser's subscription.
    await subscribe('acct-ada');
    const stray = { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/stray' };
    studentState('acct-ada').writeKV('push_subscription', JSON.stringify({ subscription: stray }));
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('a save landing inside an unconditional turn-off still ends up indexed and reminded (#593)', async () => {
    await subscribe('acct-ada');
    const other = { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/other' };
    const state = studentState('acct-ada');
    const del = state.deleteKV.bind(state);
    state.deleteKV = async (k) => { await del(k); await subscribe('acct-ada', { subscription: other }); };
    await pushRequest({ state, root, userId: 'acct-ada' }, { method: 'DELETE', env: ENV });
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 1 });
    expect(send.mock.calls[0][0].endpoint).toBe(other.endpoint);
  });

  it('a sync from an earlier save cannot land after the same subscription is saved again (#593)', async () => {
    await subscribe('acct-ada'); // A
    const other = { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/other' };
    const cas = root.compareAndSetKV.bind(root);
    let reached, resume;
    const atCas = new Promise((r) => { reached = r; });
    const gate = new Promise((r) => { resume = r; });
    root.compareAndSetKV = async (k, expected, next) => {
      if (k === 'push_sub:acct-ada' && reached) { const hit = reached; reached = null; hit(); await gate; }
      return cas(k, expected, next);
    };
    const saveB = subscribe('acct-ada', { subscription: other }); // its sync reads the row, then waits
    await atCas;
    await subscribe('acct-ada'); // A again, while B's sync is still pending
    resume();
    await saveB;
    root.compareAndSetKV = cas;
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 1 });
    expect(send.mock.calls[0][0].endpoint).toBe(SUB.endpoint);
  });

  it('never deletes a row itself: decommissioning removes it, while the account cannot subscribe', async () => {
    root.writeKV('push_sub:acct-nobody', '{}');
    await pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'DELETE', env: ENV });
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ checked: 2, sent: 0 });
    expect(root.listKV(PUSH_INDEX).map((r) => r.key)).toEqual(['push_sub:acct-ada', 'push_sub:acct-nobody']);
    await subscribe('acct-ada');
    await decommissionStudent(root, 'acct-ada');
    expect(root.readKV('push_sub:acct-ada')).toBeFalsy();
  });

  it('keeps today\'s claim when reminders go off and on again during a run (#593)', async () => {
    // Turned off yesterday after a reminder, then a run reads that row and pauses.
    dueOn(studentState('acct-ada'), '2026-12-15'); // due yesterday, still due today
    const send = vi.fn(async () => {});
    expect(await run(send, { now: new Date('2026-12-15T12:00:00Z') })).toMatchObject({ sent: 1 });
    await pushRequest({ state: studentState('acct-ada'), root, userId: 'acct-ada' }, { method: 'DELETE', env: ENV });
    const listKV = root.listKV.bind(root);
    let resume;
    const paused = new Promise((r) => { resume = r; });
    const slow = Object.create(root, { listKV: { value: async (p) => { const rows = listKV(p); await paused; return rows; } } });
    const stale = sendDueReminders({ root: slow, getState: async (id) => studentState(id), send, now: NOON });
    await subscribe('acct-ada'); // on again, and another run sends today's reminder
    expect(await run(send)).toMatchObject({ sent: 1 });
    resume();
    await stale;
    expect(await run(send)).toMatchObject({ sent: 0 }); // the claim survived
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('skips a disabled student, and reminds them again once re-enabled (#593)', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    const before = root.readKV('push_sub:acct-ada');
    setStatus('acct-ada', 'disabled');
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(root.readKV('push_sub:acct-ada')).toBe(before); // untouched: no delete to race a re-enable
    setStatus('acct-ada', 'active');
    expect(await run(send)).toMatchObject({ sent: 1 });
  });

  it('claims no one once its time budget is spent, even a student it had started on', async () => {
    dueOn(studentState('acct-ada'), '2026-12-16');
    let t = 0;
    const slowRoot = Object.create(root, { readKV: { value: (key) => { t += 600; return root.readKV(key); } } });
    const send = vi.fn(async () => {});
    const result = await sendDueReminders({ root: slowRoot, getState: async (id) => studentState(id), send, now: NOON, budgetMs: 500, clock: () => t });
    expect(result).toMatchObject({ sent: 0, deferred: 1 });
    expect(JSON.parse(root.readKV('push_sub:acct-ada')).last).toBeUndefined(); // the day is still free
    expect(await run(send)).toMatchObject({ sent: 1 });
  });

  it('never reminds someone who is not a student here, whatever their store still holds', async () => {
    await subscribe('acct-bob'); // never provisioned, or removed with their data left behind
    dueOn(studentState('acct-bob'), '2026-12-16');
    dueOn(studentState('acct-ada'), '2026-12-20');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ checked: 2, sent: 0 });
    expect(send).toHaveBeenCalledTimes(0); // bob's row stays, inert, until an operator removes bob
  });

  it('reminds the owner of a single-user install', async () => {
    await subscribe(null);
    dueOn(root, '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 1 });
    expect(root.listKV(PUSH_INDEX).map((r) => r.key)).toContain('push_sub:@owner');
  });
});

describe('the reminders cron route', () => {
  const call = async (handler, authorization) => {
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({ method: 'GET', headers: { authorization } }, res);
    return res;
  };

  it('stays shut without CRON_SECRET or with the wrong one', async () => {
    const handler = remindersHandler({ getStore: async () => root, sender: async () => vi.fn() });
    expect((await call(handler, 'Bearer x')).statusCode).toBe(503);
    vi.stubEnv('CRON_SECRET', 'right');
    expect((await call(handler, 'Bearer wrong')).statusCode).toBe(401);
  });

  it('does nothing without VAPID keys, and sends with them', async () => {
    vi.stubEnv('CRON_SECRET', 'right');
    expect((await call(remindersHandler({ getStore: async () => root, sender: async () => null }), 'Bearer right')).body)
      .toEqual({ ok: true, skipped: 'push is not configured' });
    await account('acct-ada');
    await subscribe('acct-ada');
    dueOn(studentState('acct-ada'), '2000-01-01');
    const send = vi.fn(async () => {});
    const getStore = async (id) => (id == null ? root : studentState(id));
    const res = await call(remindersHandler({ getStore, sender: async () => send }), 'Bearer right');
    expect(res.body).toMatchObject({ ok: true, checked: 1, sent: 1 });
  });

  it('counts its 40-second budget from the start of the request, setup included', async () => {
    vi.stubEnv('CRON_SECRET', 'right');
    await account('acct-ada');
    await subscribe('acct-ada');
    dueOn(studentState('acct-ada'), '2000-01-01');
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const send = vi.fn(async () => {});
    const getStore = async (id) => { if (id == null) now += 41_000; return id == null ? root : studentState(id); }; // a slow start
    const res = await call(remindersHandler({ getStore, sender: async () => send }), 'Bearer right');
    expect(res.body).toMatchObject({ ok: true, sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('webPushSender', () => {
  it('builds an encrypted, VAPID-signed request for the subscription with the installed web-push', async () => {
    const { generateVAPIDKeys, generateRequestDetails } = await import('web-push');
    const { webPushSender } = await import('../lib/core/review-reminders.js');
    const { createECDH, randomBytes } = await import('node:crypto');
    const keys = generateVAPIDKeys();
    const env = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey };
    expect(await webPushSender({})).toBeNull();
    const send = await webPushSender(env);
    expect(typeof send).toBe('function');
    // A real browser key pair, so the payload can be encrypted; nothing is sent here.
    const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
    const subscription = { endpoint: SUB.endpoint, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } };
    const request = generateRequestDetails(subscription, '{"title":"t"}', { vapidDetails: { subject: 'mailto:x@example.com', ...keys } });
    expect(request.headers['Content-Encoding']).toBe('aes128gcm');
    expect(request.headers.Authorization).toMatch(/^vapid t=/);
  });
});

// #625: a legacy `otst_` token has no workspace generation to fence its writes, so its reminder
// saves could interleave with the id being removed and provisioned again, or with turning
// reminders off. Legacy logins no longer save reminders, and the daily job skips legacy students.
describe('legacy logins (#625)', () => {
  const run = (send) => sendDueReminders({ root, getState: async (id) => studentState(id), send, now: NOON });
  const legacyPost = (id, subscription, stillSignedIn) =>
    pushRequest({ state: studentState(id), root, userId: id }, { method: 'POST', body: { subscription, timeZone: 'Europe/Rome' }, stillSignedIn, env: ENV });
  const gate = () => { let open; const shut = new Promise((r) => { open = r; }); return { shut, open }; };
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it('a save from a removed student, interleaved with the reprovisioned student\'s own, reaches no browser', async () => {
    await provisionStudent(root, 'ada');
    const oldToken = await issueStudentToken(root, 'ada');
    const fresh = { ...SUB, endpoint: 'https://fcm.googleapis.com/fcm/send/new-ada' };
    const [g1, g2, g3] = [gate(), gate(), gate()];
    // 1. The old student's save passes its first check and pauses before writing.
    let oldChecks = 0;
    const oldSave = legacyPost('ada', SUB, async () => {
      const ok = (await authenticateStudent(root, oldToken))?.id === 'ada';
      if (++oldChecks === 1) await g1.shut; else await g3.shut;
      return ok;
    });
    await tick();
    // 2. The operator removes ada and provisions the id again; the new student opts in, and
    //    pauses after its checks, before the index is written.
    await decommissionStudent(root, 'ada');
    await provisionStudent(root, 'ada');
    const newToken = await issueStudentToken(root, 'ada');
    let newChecks = 0;
    const newSave = legacyPost('ada', fresh, async () => {
      const ok = (await authenticateStudent(root, newToken))?.id === 'ada';
      if (++newChecks === 2) await g2.shut;
      return ok;
    });
    await tick();
    // 3. The old save writes, and pauses before its second check.
    g1.open(); await tick();
    // 4. The new student's index write reads the store, now holding the old subscription.
    g2.open(); await tick();
    dueOn(studentState('ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    await run(send);
    g3.open();
    const answers = await Promise.all([oldSave, newSave]);
    expect(answers.map((a) => a.status)).toEqual([403, 403]); // neither legacy save is taken
    expect(studentState('ada').readKV('push_subscription')).toBeFalsy();
    expect(send.mock.calls.map(([s]) => s.endpoint)).not.toContain(SUB.endpoint);
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(send.mock.calls.map(([s]) => s.endpoint)).not.toContain(SUB.endpoint);
  });

  it('a save overlapping a sign-out\'s turn-off leaves nothing to remind', async () => {
    await provisionStudent(root, 'ada');
    const token = await issueStudentToken(root, 'ada');
    const g = gate();
    // The opt-in passed its check and is still writing when the sign-out removes this browser.
    let checks = 0;
    const save = legacyPost('ada', SUB, async () => {
      const ok = (await authenticateStudent(root, token))?.id === 'ada';
      if (++checks === 1) await g.shut;
      return ok;
    });
    await tick();
    await pushRequest({ state: studentState('ada'), root, userId: 'ada' }, { method: 'DELETE', endpoint: SUB.endpoint, env: ENV });
    g.open();
    expect((await save).status).toBe(403);
    expect(studentState('ada').readKV('push_subscription')).toBeFalsy();
    dueOn(studentState('ada'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('a legacy subscription saved before this change is never reminded, shows as off, and can still be removed', async () => {
    await provisionStudent(root, 'ada');
    // What an earlier version saved and indexed for a legacy login.
    studentState('ada').writeKV('push_subscription', JSON.stringify({ subscription: SUB, timeZone: 'Europe/Rome', rev: 'r1' }));
    await account('acct-bob');
    const bobs = { ...SUB, endpoint: `${SUB.endpoint}-bob` };
    await subscribe('acct-bob', { subscription: bobs, timeZone: 'Europe/Rome' });
    // Index ada's row at her own subscription, as the old save did.
    root.writeKV('push_sub:ada', JSON.stringify({ sub: createHash('sha256').update(SUB.endpoint).digest('base64url').slice(0, 22), rev: 'r1' }));
    dueOn(studentState('ada'), '2026-12-16');
    dueOn(studentState('acct-bob'), '2026-12-16');
    const send = vi.fn(async () => {});
    expect(await run(send)).toMatchObject({ checked: 2, sent: 1 });
    expect(send.mock.calls.map(([s]) => s.endpoint)).toEqual([bobs.endpoint]); // the account still gets its reminder
    const legacy = (method, extra = {}) => pushRequest({ state: studentState('ada'), root, userId: 'ada' }, { method, env: ENV, ...extra });
    expect((await legacy('GET')).body).toMatchObject({ configured: true, legacy: true, subscribed: false, endpoint: null, reason: expect.stringMatching(/account/) });
    expect((await legacy('DELETE', { endpoint: SUB.endpoint })).body).toEqual({ subscribed: false });
    expect(JSON.parse(studentState('ada').readKV('push_subscription')).subscription).toBeUndefined();
  });

  it('a reprovisioned id starts without a removed student\'s reminders (#593)', async () => {
    await provisionStudent(root, 'ada');
    await decommissionStudent(root, 'ada');
    // A row an earlier version's in-flight opt-in left after the wipe.
    studentState('ada').writeKV('push_subscription', JSON.stringify({ subscription: SUB }));
    root.writeKV('push_sub:ada', '{}');
    await provisionStudent(root, 'ada');
    expect(root.readKV('push_sub:ada')).toBeFalsy();
    expect(studentState('ada').readKV('push_subscription')).toBeFalsy();
  });
});
