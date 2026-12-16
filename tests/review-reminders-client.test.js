// #593: the browser side of review reminders, with the browser's push objects stubbed.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// reminders.js uses only `$` from the page's shared module.
vi.mock('../public/js/state.js', () => ({ $: (sel) => document.querySelector(sel) }));

const KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const bytes = (b64) => Uint8Array.from(Buffer.from(b64, 'base64url'));

function browser({ held, server = {} }) {
  const calls = [];
  const local = held && { endpoint: held.endpoint, options: { applicationServerKey: held.key.buffer }, unsubscribe: vi.fn(async () => true), toJSON: () => ({ endpoint: held.endpoint }) };
  const fresh = { endpoint: 'https://fcm.googleapis.com/fcm/send/fresh', unsubscribe: vi.fn(async () => true), toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/fresh' }) };
  const pushManager = { getSubscription: vi.fn(async () => local || null), subscribe: vi.fn(async () => fresh) };
  const registration = { pushManager };
  const nodes = {};
  const node = (id) => (nodes[id] ||= { id, hidden: true, checked: false, disabled: false, textContent: '', dataset: {}, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
  vi.stubGlobal('document', { querySelector: (sel) => node(sel.slice(1)), getElementById: (id) => node(id), addEventListener() {} });
  const fetchStub = vi.fn(async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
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
  expect(b.calls.map((c) => c.method)).toEqual(['GET', 'DELETE']);
  expect(b.local.unsubscribe).toHaveBeenCalled();
});

it('signing out leaves another browser\'s reminders on, and still drops this one\'s subscription', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/old', key: bytes(KEY) }, server: { endpoint: 'https://fcm.googleapis.com/fcm/send/other' } });
  const { forgetRemindersHere } = await import('../public/js/reminders.js');
  await forgetRemindersHere();
  expect(b.calls.map((c) => c.method)).toEqual(['GET']);
  expect(b.local.unsubscribe).toHaveBeenCalled();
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

it('keeps a subscription made for the same keys', async () => {
  const b = browser({ held: { endpoint: 'https://fcm.googleapis.com/fcm/send/same', key: bytes(KEY) } });
  const { loadReminders } = await import('../public/js/reminders.js');
  await loadReminders();
  const toggle = b.node('reminders-toggle');
  toggle.checked = true;
  await toggle.listeners.change({ currentTarget: toggle });
  expect(b.local.unsubscribe).not.toHaveBeenCalled();
  expect(b.pushManager.subscribe).not.toHaveBeenCalled();
});
