// #593: a stalled reminder cleanup must not hold up signing out.
import { afterEach, expect, it, vi } from 'vitest';

const nodes = {};
const node = (sel) => (nodes[sel] ||= { listeners: {}, dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener(type, fn) { this.listeners[type] = fn; }, querySelector: () => node(`${sel} *`), querySelectorAll: () => [] });
const nativeFetch = vi.fn(async () => ({ ok: false }));

vi.mock('../public/js/state.js', () => ({
  $: node, storage: { remove() {} }, clearDemoDraft() {}, clearLessonDrafts() {}, nativeFetch, postAccountAction: vi.fn(),
}));
const signOutFailed = vi.fn();
vi.mock('../public/js/reminders.js', () => ({ forgetRemindersHere: () => new Promise(() => {}), signOutFailed }));

afterEach(() => vi.useRealTimers());

it('signs out after five seconds when reminder cleanup stalls', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { location: { assign() {} }, addEventListener() {} });
  vi.stubGlobal('document', { addEventListener() {}, querySelector: node, getElementById: (id) => node(`#${id}`) });
  const { initAccount } = await import('../public/js/account.js');
  initAccount(new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } }));
  const clicked = node('#btn-signout').listeners.click();
  await vi.advanceTimersByTimeAsync(4900);
  expect(nativeFetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  await clicked;
  expect(nativeFetch).toHaveBeenCalledWith('/api/account', expect.objectContaining({ method: 'POST' }));
  expect(signOutFailed).toHaveBeenCalled(); // the logout answered 500: still signed in
  vi.unstubAllGlobals();
});
