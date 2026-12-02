import { it, expect } from 'vitest';
import fs from 'node:fs';

// #466: the landing and signup say what is free and what comes after, and state what the
// product does rather than absolute efficacy claims.
const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

it('leads with the concrete headline and a subline, not the brand phrase (#466)', () => {
  const html = read('index.html');
  expect(html.match(/<h1>([\s\S]*?)<\/h1>/)[1]).toMatch(/^Make elite education ordinary/);
  expect(html).not.toContain('class="eyebrow">Make elite education ordinary');
  expect(html).toMatch(/A personal tutor that adapts to you/);
});

it('states the trial plainly on the landing page (#466)', () => {
  const text = read('index.html').replace(/\s+/g, ' ');
  expect(text).toMatch(/3 free lessons/);
  expect(text).toMatch(/own (AI )?provider key or OpenRouter/);
  // lib/core/llm-access.js refuses chat without a key during the trial too, so never imply otherwise.
  expect(text).toMatch(/Chat from the start/);
});

it('states the trial plainly on signup (#466)', () => {
  const js = read('login.js').replace(/\s+/g, ' ');
  expect(js).toMatch(/3 free lessons/);
  expect(js).toMatch(/own provider key or OpenRouter/);
  expect(js).toMatch(/Chat from the start/);
});

it('makes no absolute efficacy claim, and cites Bloom as motivation (#466)', () => {
  const html = read('index.html');
  expect(html).not.toMatch(/most effective form of education ever measured/i);
  expect(html).not.toMatch(/never forget|never tires/i);
  expect(html).toMatch(/Bloom \(1984\)/);
  expect(html).toMatch(/not a result measured for OpenTutor/i);
});
