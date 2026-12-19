import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

// login.js against a DOM double: where a visitor who is already signed in ends up. Codex on
// #176: a signup link followed before the landing page's account check settles must not
// leave a signed-in student on a redundant signup form.
function loginPage(search, account, options = {}) {
  const html = fs.readFileSync(new URL('../public/login.html', import.meta.url), 'utf8');
  const source = fs.readFileSync(new URL('../public/login.js', import.meta.url), 'utf8');
  const element = () => ({
    textContent: '', hidden: false, children: [],
    setAttribute() {},
    addEventListener(name, fn) { this[name] = fn; },
    append(...n) { this.children.push(...n); }, replaceChildren(...n) { this.children = n; },
  });
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [`#${id}`, element()]));
  const storage = new Map();
  const context = vm.createContext({
    document: { querySelector: (s) => nodes.get(s) ?? null, createElement: () => element() },
    location: { search, replace: vi.fn(), assign: vi.fn(), reload: vi.fn() },
    listeners: {},
    addEventListener(name, fn) { this.listeners[name] = fn; },
    history: { replaceState: vi.fn() },
    localStorage: options.storage ?? { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    fetch: options.fetch ?? (async () => Response.json(account)),
    Response, URLSearchParams, console,
  });
  context.window = context;
  vm.runInContext(source, context);
  return context;
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(setImmediate); };

it.each(['login', 'signup'])('sends a signed-in visitor on the %s form straight to their lessons, keeping the topic', async (mode) => {
  const page = loginPage(`?mode=${mode}&topic=game-theory`, { user: { id: 'acct-1' }, available: true });
  await settle();
  expect(page.location.replace).toHaveBeenCalledWith('/learn.html?topic=game-theory');
});

it('uses POST for native login form submissions if the script fails to run (#323)', () => {
  const html = fs.readFileSync(new URL('../public/login.html', import.meta.url), 'utf8');
  expect(html.match(/<form\b[^>]*\bid="account-form"[^>]*>/)?.[0]).toMatch(/\bmethod="post"/i);
});

it.each([
  ['', '/learn.html'],
  ['?topic=game-theory', '/learn.html?topic=game-theory'],
])('submits and redirects with blocked storage and search %j (#323)', async (search, next) => {
  const blocked = () => { throw new DOMException('Storage is blocked', 'SecurityError'); };
  const fetch = vi.fn(async (_url, init) => Response.json(init ? {} : { available: true, user: null }));
  const page = loginPage(search, null, {
    storage: { getItem: blocked, setItem: blocked, removeItem: blocked },
    fetch,
  });
  await settle();
  const preventDefault = vi.fn();
  await page.document.querySelector('#account-form').submit({ preventDefault });
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/account', expect.objectContaining({ method: 'POST' }));
  expect(page.location.replace).toHaveBeenCalledWith(next); // #193: Back skips the spent form
});

it('redirects after an email callback even when removing the old credential fails (#323)', async () => {
  const page = loginPage('?code=fixture', {}, {
    storage: {
      getItem: () => null,
      removeItem() { throw new DOMException('Storage is blocked', 'SecurityError'); },
    },
  });
  await settle();
  expect(page.location.replace).toHaveBeenCalledWith('/learn.html');
});

it('leaves a signed-out visitor on the signup form', async () => {
  const page = loginPage('?mode=signup', { user: null, available: true });
  await settle();
  expect(page.location.replace).not.toHaveBeenCalled();
});

it('checks the sign-in again when Back restores the page (#193)', async () => {
  const page = loginPage('', { user: null, available: true });
  expect(page.listeners.pageshow).toBeTypeOf('function');
  page.listeners.pageshow({ persisted: false });
  expect(page.location.reload).not.toHaveBeenCalled();
  page.listeners.pageshow({ persisted: true });
  expect(page.location.reload).toHaveBeenCalledOnce();
});

// #354: sign-in with an emailed code is offered only when the server says it is on.
it('falls back to the password form when the server has no emailed-code sign-in', async () => {
  const page = loginPage('?mode=code', { user: null, available: true, emailCode: false });
  await settle();
  expect(page.document.querySelector('#auth-submit').textContent).toBe('Log in');
  expect(page.document.querySelector('#code-link').hidden).toBe(true);
  expect(page.document.querySelector('#password-field').hidden).toBe(false);
});

it('offers the code, keeping the chosen topic and demo, when the server has it', async () => {
  const page = loginPage('?mode=signup&topic=game-theory&demo=1', { user: null, available: true, emailCode: true });
  await settle();
  const link = page.document.querySelector('#code-link');
  expect(link.hidden).toBe(false);
  expect(link.href).toBe('?mode=code&topic=game-theory&demo=1');
});

it('asks for the email first in code mode, without a password', async () => {
  const page = loginPage('?mode=code', { user: null, available: true, emailCode: true });
  await settle();
  const $ = (s) => page.document.querySelector(s);
  expect($('#auth-submit').textContent).toBe('Send me a code');
  expect($('#password-field').hidden).toBe(true);
  expect($('#password').required).toBe(false);
  expect($('#code-field').hidden).toBe(true);
  expect($('#email-field').hidden).toBe(false);
});
