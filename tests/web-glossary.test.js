import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { learnScripts } from './helpers/browser-scripts.js';
import { expect, it, vi } from 'vitest';

// The browser script is loaded directly by learn.html, so exercise its actual renderer.
const stateModule = readFileSync(new URL('../public/js/state.js', import.meta.url), 'utf8');
const renderer = stateModule
  .slice(stateModule.indexOf('// ── Markdown rendering'), stateModule.indexOf('// ── Helpers'))
  .replace(/^export\s+/gm, '');
const escapeHTML = stateModule.match(/^export function escapeHTML\(.*$/m)[0].replace(/^export\s+/, '');
const html = readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
function glossaryContext(globals = {}) {
  const context = vm.createContext(globals);
  context.window = context;
  learnScripts(html, context);
  return vm.runInContext(`${renderer}\n${escapeHTML}\n({ md, bindGlossary })`, context);
}
const { md } = glossaryContext();

it('marks each glossary term once, skipping code, links, and overlapping terms (#328)', () => {
  const glossary = [
    { term: 'gradient', plain: 'A slope.' },
    { term: 'gradient descent', plain: 'Repeated steps downhill.' },
    { term: 'descent', plain: 'Going downhill.' },
  ];
  const html = md(
    '`gradient` [gradient](https://en.wikipedia.org/wiki/Gradient)\n```\ngradient\n```\n**Gradient descent** and gradient descent, then gradient and descent.',
    { links: true, glossary },
  );
  expect(html.match(/<button\b[^>]*>[^<]*<\/button>/g)?.map((button) => button.replace(/<[^>]+>/g, '')))
    .toEqual(['Gradient descent', 'gradient', 'descent']);
  expect(html).toContain('<code>gradient</code>');
  expect(html).toContain('>gradient</a>');
  expect(html).toMatch(/<pre><code>gradient\n?<\/code><\/pre>/);
  expect(md('gradient', { links: true, glossary })).toContain('>gradient</button>');
});

it('renders HTML in glossary labels and definitions as escaped text (#328)', () => {
  const html = md('& <img> and amp', {
    glossary: [{ term: '<img>', plain: '<svg> *plain*' }, { term: 'amp', plain: 'An amp.' }],
  });
  expect(html).toContain('>&lt;img&gt;</button>');
  expect(html).toContain('&lt;svg&gt; *plain*');
  expect(html).toMatch(/^&amp; /);
  expect(html).toMatch(/aria-describedby="([^"]+)"[\s\S]+id="\1"/);
  expect(html.match(/>amp<\/button>/g)).toHaveLength(1);
  expect(html).not.toMatch(/<img|<svg/);
});

it('opens a term card on focus and uses a light-dismissible popover for Escape (#328)', () => {
  const { md, bindGlossary } = glossaryContext({
    document: { documentElement: { clientWidth: 640 } },
    innerHeight: 480,
  });
  const html = md('alpha', { glossary: [{ term: 'alpha', plain: 'The first letter.' }] });
  // An auto popover gets Escape and outside-tap dismissal from the browser.
  expect(html).toMatch(/<span class="term-card" id="[^"]+" popover>/);

  const button = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 20, bottom: 40 }) });
  const card = { matches: () => false, showPopover: vi.fn(), style: {}, offsetHeight: 60, offsetWidth: 150 };
  const term = Object.assign(new EventTarget(), { children: [button, card] });
  bindGlossary({ querySelectorAll: () => [term] });
  button.dispatchEvent(new Event('focus'));
  expect(card.showPopover).toHaveBeenCalledExactlyOnceWith({ source: button });
});
