import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { heavyTests } from '../vitest.shared.js';

// #470: what a new contributor meets first has to match how the repo really works.
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));

describe('contributor on-ramp (#470)', () => {
  it('accepts Node 22 and later, as the README says', () => {
    expect(pkg.engines.node).toBe('>=22');
  });

  it('npm run web loads .env when present, and does not fail without one', () => {
    expect(pkg.scripts.web).toContain('--env-file-if-exists=.env');
  });

  it('splits the suite: npm test is fast, test:heavy has the rest, CI runs both', () => {
    expect(pkg.scripts.test).toContain('vitest.fast.config.js');
    expect(pkg.scripts['test:heavy']).toContain('vitest.heavy.config.js');
    const ci = read('.github/workflows/ci.yml');
    expect(ci).toContain('npm test');
    expect(ci).toContain('npm run test:heavy');
  });

  it('lists only heavy tests that exist, and the fast config leaves them out', async () => {
    for (const f of heavyTests) expect(fs.existsSync(new URL(`../${f}`, import.meta.url)), f).toBe(true);
    const fast = (await import('../vitest.fast.config.js')).default;
    expect(fast.test.exclude).toEqual(expect.arrayContaining(heavyTests));
    const heavy = (await import('../vitest.heavy.config.js')).default;
    expect(heavy.test.include).toEqual(heavyTests);
  });

  it('every test that shells out to a browser skips cleanly without Chromium', () => {
    for (const f of ['tests/web-theme-browser.test.js', 'tests/web-mobile.test.js', 'tests/resource-preview.test.js']) {
      expect(read(f), f).toMatch(/skipIf\(!/);
    }
  });

  it('CONTRIBUTING.md carries the rules CLAUDE.md and AGENTS.md set', () => {
    const c = read('CONTRIBUTING.md');
    for (const s of ['.env.example', 'Closes #N', 'CodeRabbit', '@codex review', 'npm run test:heavy', 'curl it', 'domain-template.md', 'AGENTS.md']) {
      expect(c, s).toContain(s);
    }
    expect(fs.existsSync(new URL('../skills/tutor/templates/domain-template.md', import.meta.url))).toBe(true);
  });
});
