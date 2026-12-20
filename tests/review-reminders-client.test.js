// #593: the browser side of review reminders, with the browser's push objects stubbed.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// reminders.js uses only `$` from the page's shared module.
vi.mock('../public/js/state.js', () => ({ $: (sel) => document.querySelector(sel) }));

const KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const bytes = (b64) => Uint8Array.from(Buffer.from(b64, 'base64url'));

function browser({ held, server = {}, hold }) {
  const calls = [];
  const local = held && { endpoint: held.endpoint, options: { applicationServerKey: held.key.buffer }, unsubscribe: vi.fn(async () => true), toJSON: () => ({ endpoint: held.endpoint }) };
  const fresh = { endpoint: 'https://fcm.googleapis.com/fcm/send/fresh', unsubscribe: vi.fn(async () => true), toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/fresh' }) };
  let current = local || null;
  for (const sub of [local, fresh]) if (sub) sub.unsubscribe = vi.fn(async () => { if (current === sub) current = null; return true; });
  const pushManager = { getSubscription: vi.fn(async () => current), subscribe: vi.fn(async () => (current = fresh)) };
  const registration = { pushManager };
  const nodes = {};
  const node = (id) => (nodes[id] ||= { id, hidden: true, checked: false, disabled: false, textContent: '', dataset: {}, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
  vi.stubGlobal('document', { querySelector: (sel) => node(sel.slice(1)), getElementById: (id) => node(id), addEventListener() {} });
  const fetchStub = vi.fn(async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
    if (init.method === 'DELETE' && server.deleteFails) throw new TypeError('Failed to fetch');
    if (init.method === 'POST' && server.postFails) throw new TypeError('Failed to fetch');
    if (init.method === 'POST' && hold) { await hold; calls.push({ url, method: 'POST saved' }); }
    if (server.legacy) return { ok: true, json: async () => ({ configured: true, publicKey: null, subscribed: false, retired: false, endpoint: null, legacy: true, reason: 'Review reminders need an account.' }) };
    return { ok: true, json: async () => ({ configured: true, publicKey: KEY, subscribed: !!server.endpoint, retired: false, endpoint: server.endpoint ?? null }) };
  });
  vi.stubGlobal('window', { PushManager: function PushManager() {}, Notification: {}, fetch: fetchStub, location: { search: '', hash: '' }, addEventListener() {} });
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
  vi.stubGlobal('navigator', { serviceWorker: { register: async () => registration, ready: Promise.resolve(registration), getRegistration: async () => registration } });
  vi.stubGlobal('fetch', fetchStub);
  vi.stubGlobal('Intl', Intl);
  return { calls, local, fresh, pushManager, node };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

it('signing out turns reminders off when this browser holds them, and drops its subscription', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/mine', key: bytes(KEY) }, server: { endpoint: 'https://fcm.googleapis.com/fcm/send/mine' } });
  const { forgetRemindersHere } = await import('../public/js/reminders.js');
  await forgetRemindersHere();
  // The server removes it only if it is still this browser's, so another browser's stays.
  expect(b.calls.map((c) => [c.method, c.url])).toEqual([['DELETE', `/api/user?push=1&endpoint=${encodeURIComponent(b.local.endpoint)}`]]);
  expect(b.local.unsubscribe).toHaveBeenCalled();
});

it('signing out while an opt-in is pending saves nothing for the student who is leaving', async () => {
  const b = browser({});
  const { loadReminders, forgetRemindersHere } = await import('../public/js/reminders.js');
  await loadReminders();
  let answer;
  b.pushManager.subscribe.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  const opting = toggle.listeners.change({ currentTarget: toggle });
  await vi.waitFor(() => expect(answer).toBeDefined());
  const leaving = forgetRemindersHere();
  answer(b.fresh);
  await Promise.all([opting, leaving]);
  expect(b.calls.some((c) => c.method === 'POST')).toBe(false);
  expect(b.fresh.unsubscribe).toHaveBeenCalled();
  expect(toggle.checked).toBe(false);
});

it('replaces a subscription made for other keys when turning reminders on', async () => {
  const other = new Uint8Array(65).fill(4);
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/old-key', key: other } });
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  expect(b.local.unsubscribe).toHaveBeenCalled();
  expect(b.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: bytes(KEY) });
  expect(JSON.parse(b.calls.find((c) => c.method === 'POST').body).subscription.endpoint).toBe(b.fresh.endpoint);
});

it('keeps a subscription made for the same keys that this student already saved', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/same', key: bytes(KEY) }, server: { endpoint: 'https://fcm.googleapis.com/fcm/send/same' } });
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  expect(b.local.unsubscribe).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
});

it('signing out while an opt-in is saving removes what it saved', async () => {
  let release;
  const b = browser({ hold: new Promise((resolve) => { release = resolve; }) });
  const { loadReminders, forgetRemindersHere } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  const opting = toggle.listeners.change({ currentTarget: toggle });
  await vi.waitFor(() => expect(b.calls.some((c) => c.method === 'POST')).toBe(true));
  const leaving = forgetRemindersHere();
  await new Promise((resolve) => setTimeout(resolve, 20)); // the save is still on its way
  expect(b.fresh.unsubscribe).toHaveBeenCalled(); // without waiting for it
  release();
  await Promise.all([opting, leaving]);
  expect(b.calls.map((c) => c.method).slice(-3)).toEqual(['POST', 'POST saved', 'DELETE']); // removed after it was saved
  expect(b.calls.at(-1).url).toContain(encodeURIComponent(b.fresh.endpoint));
  expect(b.fresh.unsubscribe).toHaveBeenCalled();
});

it('signing out drops this browser\'s subscription even when the server can\'t be reached', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/mine', key: bytes(KEY) }, server: { deleteFails: true } });
  const { forgetRemindersHere } = await import('../public/js/reminders.js');
  await forgetRemindersHere();
  expect(b.calls.map((c) => c.method)).toEqual(['DELETE']);
  expect(b.local.unsubscribe).toHaveBeenCalled();
});

it('renews a subscription left on this browser by someone else, so one browser never gets two students\' reminders', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/alice', key: bytes(KEY) } });
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  expect(b.local.unsubscribe).toHaveBeenCalled();
  expect(JSON.parse(b.calls.find((c) => c.method === 'POST').body).subscription.endpoint).toBe(b.fresh.endpoint);
});

it('after a failed logout, reminders can be turned on again', async () => {
  const b = browser({});
  const { loadReminders, forgetRemindersHere, signOutFailed } = await import('../public/js/reminders.js');
  await loadReminders();
  await forgetRemindersHere();
  await signOutFailed();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  expect(b.calls.some((c) => c.method === 'POST')).toBe(true);
  expect(toggle.checked).toBe(true);
});

it('a stalled cleanup from a failed sign-out leaves a later opt-in alone', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/old', key: bytes(KEY) } });
  const { loadReminders, forgetRemindersHere, signOutFailed } = await import('../public/js/reminders.js');
  await loadReminders();
  const real = navigator.serviceWorker.getRegistration;
  let resume;
  navigator.serviceWorker.getRegistration = () => {
    navigator.serviceWorker.getRegistration = real; // only this first call stalls
    return new Promise((resolve) => { resume = () => resolve(real()); });
  };
  const stale = forgetRemindersHere(); // stalls; the sign-out times out and logout fails
  await signOutFailed();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle }); // replaces the old subscription
  resume();
  await stale;
  expect(b.fresh.unsubscribe).not.toHaveBeenCalled();
  expect(b.calls.some((c) => c.method === 'DELETE')).toBe(false);
});

it('a slow load does not uncheck a switch the student turned on meanwhile', async () => {
  const b = browser({});
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  let answer;
  const slow = new Promise((resolve) => { answer = resolve; });
  fetch.mockImplementationOnce(async () => { await slow; return { ok: true, json: async () => ({ configured: true, publicKey: KEY, subscribed: false, retired: false, endpoint: null }) }; });
  const loading = loadReminders();
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  answer();
  await loading;
  expect(toggle.checked).toBe(true);
});

it('an opt-in saving across a failed sign-out takes back what the sign-out unsubscribed', async () => {
  let release;
  const b = browser({ hold: new Promise((resolve) => { release = resolve; }) });
  const { loadReminders, forgetRemindersHere, signOutFailed } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  b.node('reminders-status').textContent = 'On. You’ll get one reminder on days when something is ready to review.';
  const opting = toggle.listeners.change({ currentTarget: toggle });
  await vi.waitFor(() => expect(b.calls.some((c) => c.method === 'POST')).toBe(true));
  const leaving = forgetRemindersHere(); // unsubscribes, then waits on the save
  await vi.waitFor(() => expect(b.fresh.unsubscribe).toHaveBeenCalled());
  await signOutFailed(); // the sign-out timed out and logout failed: its cleanup stops
  release();
  await Promise.all([opting, leaving]);
  expect(b.calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual([`/api/user?push=1&endpoint=${encodeURIComponent(b.fresh.endpoint)}`]);
  expect(toggle.checked).toBe(false);
  expect(toggle.disabled).toBe(false);
});

it('a load that finds reminders off clears an earlier "On." message', async () => {
  const b = browser({});
  const { loadReminders } = await import('../public/js/reminders.js');
  b.node('reminders-status').textContent = 'On. You’ll get one reminder on days when something is ready to review.';
  await loadReminders();
  expect(b.node('reminders-toggle').checked).toBe(false);
  expect(b.node('reminders-status').textContent).toBe('');
});

it('after logout, drops a subscription another tab made while this one signed out', async () => {
  const b = browser({});
  const { forgetRemindersHere, dropBrowserSubscription } = await import('../public/js/reminders.js');
  await forgetRemindersHere(); // nothing here yet
  await b.pushManager.subscribe({}); // another tab subscribes and saves
  await dropBrowserSubscription();
  expect(b.fresh.unsubscribe).toHaveBeenCalled();
  expect(await b.pushManager.getSubscription()).toBeNull();
});

it('a save whose answer never arrives leaves this browser unsubscribed', async () => {
  const b = browser({ server: { postFails: true } });
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  expect(b.fresh.unsubscribe).toHaveBeenCalled();
  expect(toggle.checked).toBe(false);
  expect(toggle.disabled).toBe(false);
});

it('an opt-in stuck before saving is cancelled by a failed sign-out, and the switch works again', async () => {
  const b = browser({});
  const { loadReminders, forgetRemindersHere, signOutFailed } = await import('../public/js/reminders.js');
  await loadReminders();
  let ready;
  const registration = await navigator.serviceWorker.getRegistration();
  navigator.serviceWorker.ready = new Promise((resolve) => { ready = () => resolve(registration); });
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  const stuck = toggle.listeners.change({ currentTarget: toggle });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(toggle.disabled).toBe(true);
  const leaving = forgetRemindersHere(); // waits on the stuck opt-in; sign-out times out, logout fails
  await new Promise((resolve) => setTimeout(resolve, 10));
  await signOutFailed();
  expect(toggle.disabled).toBe(false); // the student can try again
  ready();
  await Promise.all([stuck, leaving]);
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
  expect(b.calls.some((c) => c.method === 'POST')).toBe(false);
});

it('after logout, keeps a subscription someone signed in on another tab has saved', async () => {
  const b = browser({ server: { endpoint: 'https://fcm.googleapis.com/fcm/send/fresh' } });
  const { dropBrowserSubscription } = await import('../public/js/reminders.js');
  await b.pushManager.subscribe({}); // the new student's, saved on the server
  const theirs = { close: vi.fn() };
  (await navigator.serviceWorker.getRegistration()).getNotifications = async () => [theirs];
  await dropBrowserSubscription();
  expect(b.fresh.unsubscribe).not.toHaveBeenCalled();
  expect(theirs.close).not.toHaveBeenCalled(); // their reminder on screen stays too
});

it('an opt-in stalled on its status check leaves alone the subscription a retry saved after a failed sign-out', async () => {
  const b = browser({});
  const { loadReminders, forgetRemindersHere, signOutFailed } = await import('../public/js/reminders.js');
  await loadReminders();
  let answer;
  const slow = new Promise((resolve) => { answer = resolve; });
  fetch.mockImplementationOnce(async () => { await slow; return { ok: true, json: async () => ({ configured: true, publicKey: KEY, subscribed: false, retired: false, endpoint: null }) }; });
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  const first = toggle.listeners.change({ currentTarget: toggle }); // stalls on its status check
  await new Promise((resolve) => setTimeout(resolve, 10));
  const leaving = forgetRemindersHere();
  await new Promise((resolve) => setTimeout(resolve, 10));
  await signOutFailed();
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle }); // the retry saves a subscription
  expect(b.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  answer(); // the first one's old status arrives
  await Promise.all([first, leaving]);
  expect(b.fresh.unsubscribe).not.toHaveBeenCalled();
  expect(toggle.checked).toBe(true);
});

it('after logout, a lookup that does not answer within a second does not keep the subscription', async () => {
  const b = browser({});
  const { dropBrowserSubscription } = await import('../public/js/reminders.js');
  await b.pushManager.subscribe({});
  fetch.mockImplementationOnce(() => new Promise(() => {}));
  const started = Date.now();
  await dropBrowserSubscription();
  expect(b.fresh.unsubscribe).toHaveBeenCalled();
  expect(Date.now() - started).toBeLessThan(1900);
});

it('after logout, closes a reminder still on screen', async () => {
  const b = browser({});
  const { dropBrowserSubscription } = await import('../public/js/reminders.js');
  const shown = { close: vi.fn() };
  const registration = await navigator.serviceWorker.getRegistration();
  registration.getNotifications = vi.fn(async () => [shown]);
  await dropBrowserSubscription();
  expect(registration.getNotifications).toHaveBeenCalledWith({ tag: 'review-reminder' });
  expect(shown.close).toHaveBeenCalled();
  expect(b.pushManager.getSubscription).toHaveBeenCalled();
});

it('after logout, unsubscribes before looking for reminders on screen', async () => {
  const b = browser({});
  const { dropBrowserSubscription } = await import('../public/js/reminders.js');
  await b.pushManager.subscribe({});
  const registration = await navigator.serviceWorker.getRegistration();
  registration.getNotifications = vi.fn(() => new Promise(() => {})); // never answers
  const dropping = dropBrowserSubscription();
  await vi.waitFor(() => expect(b.fresh.unsubscribe).toHaveBeenCalled());
  expect(registration.getNotifications).toHaveBeenCalled();
  void dropping;
});

it('a legacy access-token login sees the switch off and disabled, with the reason (#625)', async () => {
  const b = browser({ server: { legacy: true } });
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  expect(b.node('review-reminders').hidden).toBe(false);
  expect(toggle.checked).toBe(false);
  expect(toggle.disabled).toBe(true);
  expect(b.node('reminders-status').textContent).toBe('Review reminders need an account.');
  expect(b.calls.some((c) => c.method === 'POST')).toBe(false);
});
