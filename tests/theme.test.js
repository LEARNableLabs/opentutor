import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { readStylesheet } from './helpers/browser-scripts.js';

// #459: one theme preference for every page, applied before first paint.
const read = (file) => fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
const PAGES = ['index', 'login', 'parent', 'learn', 'admin', '404', 'privacy'].map((n) => `${n}.html`);

function page({ saved = {}, blocked = false, loading = false } = {}) {
  const store = new Map(Object.entries(saved)), attrs = new Map(), listeners = {}, win = {};
  const button = { textContent: 'Theme: System', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, click() { listeners.click.forEach((f) => f()); }, addEventListener: (n, f) => (listeners[n] ??= []).push(f) };
  const doc = {
    readyState: loading ? 'loading' : 'complete',
    documentElement: { setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k) },
    querySelector: (s) => (s === '#theme-toggle' ? button : null),
    addEventListener: (n, f) => { doc[`on${n}`] = f; },
  };
  const boom = () => { throw new DOMException('blocked', 'SecurityError'); };
  const localStorage = blocked
    ? { getItem: boom, setItem: boom, removeItem: boom }
    : { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  win.addEventListener = (n, f) => { win[`on${n}`] = f; };
  const context = vm.createContext({ document: doc, localStorage, window: win });
  vm.runInContext(read('theme.js'), context);
  return { store, attrs, button, doc, win };
}

describe('theme.js (#459)', () => {
  it('follows the system until the visitor chooses, then cycles System → Light → Dark → System', () => {
    const { attrs, button, store } = page();
    expect(attrs.has('data-theme')).toBe(false);
    expect([button.textContent, button.attrs['aria-label']]).toEqual(['◐', 'Theme: System']);
    button.click();
    expect([attrs.get('data-theme'), store.get('theme'), button.textContent, button.attrs['aria-label']]).toEqual(['light', 'light', '☀', 'Theme: Light']);
    button.click();
    expect([attrs.get('data-theme'), store.get('theme'), button.textContent, button.attrs['aria-label']]).toEqual(['dark', 'dark', '☾', 'Theme: Dark']);
    button.click();
    expect([attrs.has('data-theme'), store.has('theme'), button.textContent, button.attrs['aria-label']]).toEqual([false, false, '◐', 'Theme: System']);
  });

  it('applies a saved choice at once, before the page body exists', () => {
    const { attrs, doc } = page({ saved: { theme: 'dark' }, loading: true });
    expect(attrs.get('data-theme')).toBe('dark'); // set while readyState is still loading
    expect(doc.onDOMContentLoaded).toBeTypeOf('function'); // the button is wired later
  });

  it("keeps the admin page's old key until a shared choice exists (#323)", () => {
    expect(page({ saved: { 'opentutor-theme': 'dark' } }).attrs.get('data-theme')).toBe('dark');
    expect(page({ saved: { theme: 'light', 'opentutor-theme': 'dark' } }).attrs.get('data-theme')).toBe('light');
  });

  it('works when storage is blocked, and ignores a stored value it does not know', () => {
    const { attrs, button } = page({ blocked: true });
    button.click();
    expect(attrs.get('data-theme')).toBe('light'); // lasts this page
    expect(page({ saved: { theme: 'sepia' } }).attrs.has('data-theme')).toBe(false);
  });

  it("follows another tab's change", () => {
    const { attrs, store, win } = page();
    store.set('theme', 'dark');
    win.onstorage({ key: 'theme' });
    expect(attrs.get('data-theme')).toBe('dark');
  });
});

describe('every page carries the toggle and the script (#459)', () => {
  it.each(PAGES)('%s loads theme.js in <head>, before any stylesheet, and has one toggle', (file) => {
    const html = read(file);
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
    const script = head.search(/<script src="\/theme\.js"><\/script>/);
    expect(script).toBeGreaterThan(-1); // not deferred: it must run before first paint
    expect(head.indexOf('rel="stylesheet"')).toBeGreaterThan(script);
    expect(html.match(/id="theme-toggle"/g)).toHaveLength(1);
    if (file === 'learn.html') {
      const account = html.match(/<dialog id="view-account"[^>]*>[\s\S]*?<\/dialog>/)?.[0];
      expect(account).toContain('id="theme-toggle"');
      expect(html).not.toMatch(/<footer\b/);
    } else {
      expect(html.indexOf('id="theme-toggle"')).toBeLessThan(html.indexOf('</header>'));
    }
    expect(html).not.toContain('system-theme');
  });
});

describe('the stylesheets (#459)', () => {
  it('follows the device by default and honours an explicit choice', () => {
    const css = read('controls.css');
    expect(css).toMatch(/:root \{\s*color-scheme: light dark;/);
    expect(css).toMatch(/:root\[data-theme='light'\] \{\s*color-scheme: light;/);
    expect(css).toMatch(/:root\[data-theme='dark'\] \{\s*color-scheme: dark;/);
  });

  it('has no colour that only one theme can show, outside the self-contained paper panels', () => {
    const style = readStylesheet('style.css');
    expect(style).not.toMatch(/\[data-theme='dark'\] #onboarding-overlay/); // that left the system's dark with a light scrim
    expect(style).toMatch(/#onboarding-overlay[\s\S]*?background: light-dark\(/);
  });
});

// WCAG AA on the tokens every page shares, in both themes.
function channel(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
function lum(hex) {
  const n = parseInt(hex.length === 4 ? hex.replace(/#(.)(.)(.)/, '#$1$1$2$2$3$3').slice(1) : hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
describe('contrast (#459)', () => {
  const tokens = {};
  for (const [, name, light, dark] of read('controls.css').matchAll(/--([\w-]+): light-dark\((#\w+), (#\w+)\)/g)) tokens[name] = { light, dark };
  const pairs = [['text', 'bg', 4.5], ['text', 'surface', 4.5], ['text', 'surface-2', 4.5], ['text-dim', 'bg', 4.5], ['text-dim', 'surface', 4.5],
    ['accent', 'bg', 4.5], ['accent', 'surface', 4.5], ['accent-dim', 'bg', 4.5], ['accent', 'accent-soft', 4.5], ['on-accent', 'accent', 4.5],
    ['on-accent', 'accent-dim', 4.5], ['error', 'bg', 4.5], ['error', 'surface', 4.5], ['field', 'bg', 3], ['field', 'surface-2', 3]];
  it.each(['light', 'dark'])('every text and control pair passes AA in %s', (mode) => {
    for (const [fg, bg, min] of pairs) {
      expect(ratio(tokens[fg][mode], tokens[bg][mode]), `${fg} on ${bg} (${mode})`).toBeGreaterThanOrEqual(min);
    }
  });
});
