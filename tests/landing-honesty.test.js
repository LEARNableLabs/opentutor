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

it('keeps the original how-it-works copy, 4 pillars, and calligraphic footer wordmark', () => {
  const html = read('index.html');
  expect(html).toContain('Personal tutoring is one of the most effective forms of education ever measured');
  expect(html).toContain('Deliberate Practice');
  expect(html).toContain('Spaced Repetition');
  expect(html).toContain('Learning Anywhere');
  expect(html).toContain('Effortless Consistency');
  expect(html).toContain('class="tutor-ink-svg footer-wordmark"');
});

