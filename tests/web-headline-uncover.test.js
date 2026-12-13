import { addCourseBrowser, browserSource } from './helpers/browser-scripts.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

// #304: "deliberate curiosity" starts covered and the visitor uncovers it. Runs the landing
// page's real script against a small DOM double; the look itself needs a browser.
const read = (file) => fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');

function node(extra = {}) {
  const listeners = {}, classes = new Set(), properties = new Map();
  const self = {
    textContent: '', value: '', hidden: false, dataset: {}, attributes: {}, children: [], removed: false,
    classList: { add: (...n) => n.forEach((c) => classes.add(c)), remove: (...n) => n.forEach((c) => classes.delete(c)), contains: (c) => classes.has(c) },
    style: { setProperty: (k, v) => properties.set(k, v), removeProperty: (k) => properties.delete(k) },
    properties,
    addEventListener: (name, fn) => (listeners[name] ??= []).push(fn),
    dispatch: (name, event = {}) => listeners[name]?.forEach((fn) => fn(event)),
    setAttribute: (k, v) => { self.attributes[k] = v; },
    append: (...n) => self.children.push(...n),
    remove: () => { self.removed = true; },
    replaceChildren() {},
    ...extra,
  };
  return self;
}

// The phrase as two wrapped lines, 400px and 300px wide, in a box that starts at (100, 200).
const LINES = [{ left: 100, top: 200, width: 400, height: 80 }, { left: 100, top: 280, width: 300, height: 80 }];

function headline({ motion = true, hover = true } = {}) {
  const hero = node();
  const phrase = node({ closest: () => hero });
  const words = node({ textContent: 'deliberate curiosity', getBoundingClientRect: () => ({ left: 100, top: 200 }) });
  const observers = [], nodes = new Map([['#curious', phrase], ['#curious-words', words]]);
  const context = vm.createContext({
    document: {
      querySelector: (s) => nodes.get(s) ?? (nodes.set(s, node()), nodes.get(s)),
      createElement: () => node(),
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => LINES }),
    },
    matchMedia: (q) => ({ matches: q.includes('reduced-motion') ? motion : !hover }),
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe() {}
    },
    fetch: () => new Promise(() => {}),
    location: { search: '', pathname: '/', hash: '' },
    history: { replaceState() {} },
    URLSearchParams, setTimeout, clearTimeout,
  });
  context.window = context;
  addCourseBrowser(context);
  vm.runInContext(browserSource(read('welcome.js')), context);
  const move = (x, y, pointerType = 'mouse') => phrase.dispatch('pointermove', { clientX: x, clientY: y, pointerType });
  return {
    hero, phrase, words, observers, move,
    covered: () => phrase.classList.contains('is-covered') && !phrase.classList.contains('is-uncovered'),
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the markup and styles (#304)', () => {
  it('keeps the phrase as real text in the h1, with no cover until a script adds one', () => {
    const h1 = read('index.html').match(/<h1>([\s\S]*?)<\/h1>/)[1];
    expect(h1).toBe('Compounding<br /><em>deliberate <span id="curious" class="curious"><span id="curious-words">curiosity</span></span></em>'); // #466
    expect(read('index.html')).not.toContain('is-covered');
  });

  it('covers only on screen, with motion allowed and system colours not forced', () => {
    const css = read('welcome.css');
    const query = '@media screen and (prefers-reduced-motion: no-preference) and (forced-colors: none) {';
    const start = css.indexOf(query);
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n}\n', start));
    expect(block).toMatch(/mask-image: radial-gradient\(\s*circle at var\(--x\) var\(--y\)/);
    expect(block).toMatch(/filter: blur\(/);
    expect(block).toContain('display: inline-block'); // keeps only "curiosity" inline with zero height shift
    // A browser without @property must still start covered, not drop the mask.
    expect(block).not.toContain('var(--curious-shown)');
    // Nothing that hides or blurs the headline lives outside that query.
    expect(css.replace(block, '')).not.toMatch(/\.is-covered|\.curious-c/);
  });
});

describe('the cover (#304)', () => {
  it('adds a decorative layer and cue that put no extra text in the headline', () => {
    const page = headline();
    expect(page.covered()).toBe(true);
    const [cover, cue] = page.phrase.children;
    expect(cover.attributes).toEqual({ 'aria-hidden': 'true', 'data-text': 'deliberate curiosity' });
    expect(cue.attributes).toEqual({ 'aria-hidden': 'true' });
    expect(cover.textContent + cue.textContent).toBe('');
  });

  it('is never added when the visitor asked for reduced motion', () => {
    const page = headline({ motion: false });
    expect(page.phrase.classList.contains('is-covered')).toBe(false);
    expect(page.phrase.children).toEqual([]);
  });

  it('moves the flashlight with the pointer and puts it out when the pointer leaves', () => {
    const page = headline();
    page.move(150, 240);
    expect(Object.fromEntries(page.phrase.properties)).toEqual({ '--x': '50px', '--y': '40px' });
    page.phrase.dispatch('pointerleave');
    expect(page.phrase.properties.size).toBe(0);
    page.move(150, 240, 'touch'); // a scrolling finger is not a flashlight
    expect(page.phrase.properties.size).toBe(0);
  });

  it('uncovers for good once the pointer has passed over most of the words', () => {
    const page = headline();
    for (let x = 100; x <= 500; x += 20) page.move(x, 240); // the first line only
    expect(page.covered()).toBe(true);
    for (let x = 100; x <= 400; x += 20) page.move(x, 320);
    expect(page.covered()).toBe(false);
    const [cover, cue] = page.phrase.children;
    vi.advanceTimersByTime(1000);
    expect([page.phrase.classList.contains('is-covered'), cover.removed, cue.removed]).toEqual([false, true, true]);
  });

  it('uncovers after a few seconds of hovering, counted from when the pointer arrived', () => {
    const page = headline();
    page.phrase.dispatch('pointerenter', { pointerType: 'mouse' });
    vi.advanceTimersByTime(2000);
    page.phrase.dispatch('pointerleave');
    vi.advanceTimersByTime(10_000);
    expect(page.covered()).toBe(true); // left early, and nobody on a desktop is timed out
    page.phrase.dispatch('pointerenter', { pointerType: 'mouse' });
    vi.advanceTimersByTime(2900);
    expect(page.covered()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(page.covered()).toBe(false);
  });

  it('uncovers on a tap', () => {
    const page = headline({ hover: false });
    expect(page.covered()).toBe(true);
    page.phrase.dispatch('click');
    expect(page.covered()).toBe(false);
  });

  it('uncovers when the hero receives focus', () => {
    const page = headline();
    expect(page.covered()).toBe(true);
    page.hero.dispatch('focusin');
    expect(page.covered()).toBe(false);
  });

  it('without hover, uncovers itself shortly after the headline scrolls into view', () => {
    const page = headline({ hover: false });
    const [observer] = page.observers;
    observer.callback([{ isIntersecting: false }]);
    vi.advanceTimersByTime(10_000);
    expect(page.covered()).toBe(true);
    observer.callback([{ isIntersecting: true }]);
    vi.advanceTimersByTime(1000);
    observer.callback([{ isIntersecting: false }]); // gone again before it was seen for long
    vi.advanceTimersByTime(10_000);
    expect(page.covered()).toBe(true);
    observer.callback([{ isIntersecting: true }]);
    expect(page.covered()).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(page.covered()).toBe(false);
  });

  it('with hover, scrolling into view uncovers nothing', () => {
    const page = headline();
    expect([page.covered(), page.observers]).toEqual([true, []]);
  });
});
