import { it, expect } from 'vitest';
import fs from 'node:fs';

// #466: the landing and signup say what is free and what comes after, and state what the
// product does rather than absolute efficacy claims.
const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// #545: the owner chose the original headline and section copy again; the trial terms live on signup.
it('leads with the brand headline and the mission line under it (#545)', () => {
  const html = read('index.html');
  expect(html.match(/<h1>([\s\S]*?)<\/h1>/)[1]).toMatch(/^Compounding<br \/><em id="curious"/);
  expect(html).toContain('<p class="hero-tagline">Make elite education ordinary</p>');
  expect(html).not.toContain('id="parents-link"');
  expect(html).not.toContain('id="trial-terms"');
});

it('states the trial plainly on signup (#466)', () => {
  const js = read('login.js').replace(/\s+/g, ' ');
  expect(js).toMatch(/3 free lessons/);
  expect(js).toMatch(/(provider key|OpenRouter)/);
  expect(js).toMatch(/up to 10 free Ask turns/);
});

