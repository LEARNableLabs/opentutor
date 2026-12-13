import { it, expect } from 'vitest';
import fs from 'node:fs';

// #466: the landing and signup say what is free and what comes after, and state what the
// product does rather than absolute efficacy claims.
const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

// #545: the owner chose the original headline and section copy again; the trial terms live on signup.
it('leads with the brand headline, mission line under OpenTutor only, and clear subtitle (#545)', () => {
  const html = read('index.html');
  expect(html.match(/<h1>([\s\S]*?)<\/h1>/)[1]).toMatch(/^Compounding<br \/><em>deliberate <span id="curious"/);
  expect(html).toContain('<span id="curious-words">curiosity</span>');
  expect(html).toContain('<span class="brand-tagline">Make elite education ordinary.</span>');
  expect(html).not.toContain('class="hero-tagline"');
  expect(html).toContain('A personal AI tutor that asks before it explains');
  expect(html).not.toContain('id="parents-link"');
  expect(html).not.toContain('id="trial-terms"');
});

it('keeps trial terms off the signup intro for now (#545)', () => {
  expect(read('login.js')).not.toMatch(/free Ask turns/);
});

it('explains private tutoring and the four-step deliberate practice loop without unmeasured efficacy claims (#559)', () => {
  const html = read('index.html');
  expect(html).toContain('Learn like you have a private tutor');
  expect(html).toContain('Attempt first');
  expect(html).toContain('Targeted feedback');
  expect(html).toContain('Apply to a new example');
  expect(html).toContain('Revisit what needs work');
  expect(html).not.toMatch(/ever measured/i);
});

