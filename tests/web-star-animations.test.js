import { addCourseBrowser, browserSource } from './helpers/browser-scripts.js';
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

// #303: the star's small motions. The stylesheets and the landing page's real script; how it
// looks needs a browser. app.js's two classes are covered in web-welcome-demo.test.js.
const read = (file) => fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
const QUERY = '@media (prefers-reduced-motion: no-preference) {';

// The #303 block of a stylesheet, and its rules as [selector, declarations].
function motion(file) {
  const css = read(file);
  const section = css.indexOf('The star comes alive (#303)');
  const start = css.indexOf(QUERY, section);
  const block = section < 0 ? '' : css.slice(start + QUERY.length, css.indexOf('\n}\n', start));
  const rules = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => [selector.trim().replace(/\s+/g, ' '), body.trim().replace(/\s+/g, ' ')]);
  return { css, block, rules, outside: css.replace(block || /$^/, '') };
}
const keyframes = (css, name) => {
  const start = css.indexOf(`@keyframes ${name} {`);
  if (start < 0) return null;
  let depth = 0, end = css.indexOf('{', start);
  do depth += { '{': 1, '}': -1 }[css[end++]] ?? 0; while (depth);
  return css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '').replace(/[\s;]/g, '');
};

const ROWS = {
  'welcome.css': [
    ['.brand .brand-mark', 'companion-twinkle'],
    ['.brand:hover .brand-mark, .brand:focus-visible .brand-mark, .brand:active .brand-mark', 'companion-leap'],
    ['.conversation.is-seen .tutor-dot', 'companion-twinkle'],
  ],
  'style.css': [
    ['.brand .brand-mark', 'companion-twinkle'],
    ['.brand:hover .brand-mark, .brand:focus-visible .brand-mark, .brand:active .brand-mark', 'companion-leap'],
    ['#lesson-stage.is-thinking:has(#lesson-preview:empty) #lesson-prompt .tutor-avatar, .chat-msg.assistant.typing::before', 'companion-spin'],
    ['#lesson-preview::before, .chat-msg.is-new .tutor-avatar, #onboarding-chat .tutor-avatar', 'companion-twinkle'],
  ],
};

describe.each(Object.entries(ROWS))('%s (#303)', (file, rows) => {
  it('animates each star only when the visitor has not asked for reduced motion', () => {
    const { rules, outside } = motion(file);
    expect(rules.map(([selector]) => selector)).toEqual(rows.map(([selector]) => selector));
    rows.forEach(([, name], i) => expect(rules[i][1]).toContain(name));
    expect(outside).not.toMatch(/(brand-mark|tutor-avatar|tutor-dot)[^{}]*\{[^}]*animation/);
  });

  it('plays once, in under a second; only the Thinking spin loops', () => {
    const { rules } = motion(file);
    expect(rules.length).toBeGreaterThan(0);
    for (const [, body] of rules) {
      for (const one of body.replace(/cubic-bezier\([^)]*\)/g, 'ease').replace(/^animation: |;$/g, '').split(',')) {
        if (one.includes('companion-spin')) expect(one).toContain('infinite');
        else {
          expect(one).toMatch(/ 1$/);
          expect(Number(one.match(/([\d.]+)s/)[1])).toBeLessThan(1);
        }
      }
    }
  });

  it('keeps the twinkle listed during the hop, so ending a hover does not replay it', () => {
    const [load, hop] = motion(file).rules;
    const twinkle = load[1].replace(/^animation: |;$/g, '');
    expect(hop[1]).toContain(`${twinkle}, companion-leap`);
  });

  it('moves with transform only', () => {
    const { css } = motion(file);
    for (const name of ['companion-twinkle', 'companion-leap']) {
      const frames = keyframes(css, name);
      expect(frames).not.toBeNull();
      expect([...frames.matchAll(/([a-z-]+):/g)].map((m) => m[1]).filter((p) => p !== 'transform')).toEqual([]);
    }
  });
});

it('the landing page has the same keyframes as the companion', () => {
  for (const name of ['companion-twinkle', 'companion-leap']) {
    expect(keyframes(read('welcome.css'), name)).toBe(keyframes(read('style.css'), name));
  }
});

it('each sample message gets its twinkle class once, when it scrolls into view', () => {
  const message = () => ({ classList: { add: vi.fn() } });
  const messages = [message(), message()];
  const observers = [];
  const anything = () => ({
    addEventListener() {}, append() {}, setAttribute() {}, replaceChildren() {},
    classList: { add() {} }, style: {}, dataset: {},
  });
  const context = vm.createContext({
    document: {
      querySelector: (s) => (s.startsWith('#curious') ? null : anything()),
      querySelectorAll: (s) => (s === '.lesson-preview .conversation' ? messages : []),
      createElement: anything,
    },
    IntersectionObserver: class {
      constructor(callback) { Object.assign(this, { callback, observe: vi.fn(), unobserve: vi.fn() }); observers.push(this); }
    },
    fetch: () => new Promise(() => {}),
    location: { search: '', pathname: '/', hash: '' },
    history: { replaceState() {} },
    URLSearchParams,
  });
  context.window = context;
  addCourseBrowser(context);
  vm.runInContext(browserSource(read('welcome.js')), context);

  expect(observers).toHaveLength(1);
  const [observer] = observers;
  expect(observer.observe.mock.calls.map(([node]) => node)).toEqual(messages);
  observer.callback([{ isIntersecting: false, target: messages[0] }]);
  expect(messages[0].classList.add).not.toHaveBeenCalled();
  observer.callback([{ isIntersecting: true, target: messages[0] }]);
  expect(messages[0].classList.add).toHaveBeenCalledExactlyOnceWith('is-seen');
  expect(observer.unobserve).toHaveBeenCalledExactlyOnceWith(messages[0]);
  expect(messages[1].classList.add).not.toHaveBeenCalled();
});
