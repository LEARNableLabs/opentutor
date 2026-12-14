import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { inventedLink } from '../lib/core/links.js';

// #476: lessons the dead-link pass (#458) left empty were refilled with links that were
// verified (finder + GET + shape check). Each stays non-empty, https, well-formed and listed
// with its reason in resources.md; an unverified link is never written.
const FILLED = {"algorithmic-trading":[5,12,25,33],"ancient-roman-engineering":[26],"archaeoastronomy":[8],"calligraphy":[3,7,26],"caving":[12,13,15],"chess-strategy":[12,13,15,17,22,24],"condensed-matter-physics":[5],"cybersecurity-law":[16],"development-economics":[7],"distillation":[9],"embedded-systems":[6],"freediving":[25,27],"history-of-timekeeping":[9,18],"mechatronics":[1,18],"mems-and-microsystems":[3,17],"microeconomics":[11,27],"optics":[4,9],"organic-chemistry":[2,3,10,11,16],"photochemistry":[5,6,8,16,20,24],"polymer-science":[4,6,7],"remote-sensing":[9],"slacklining":[9],"soil-science":[7],"sound-design":[4,10],"water-treatment":[27],"weather-forecasting":[2,6]};
const dir = (slug) => path.join(import.meta.dirname, '..', 'skills', 'tutor', 'domains', slug);

describe('refilled lesson resources (#476)', () => {
  for (const [slug, lessons] of Object.entries(FILLED)) {
    it(slug, () => {
      const curriculum = JSON.parse(fs.readFileSync(path.join(dir(slug), 'curriculum.json'), 'utf8'));
      const guide = fs.readFileSync(path.join(dir(slug), 'resources.md'), 'utf8');
      for (const n of lessons) {
        const { resources } = curriculum.lessons.find((l) => l.lesson === n);
        expect(resources.length).toBeGreaterThan(0);
        expect(new Set(resources).size).toBe(resources.length);
        for (const url of resources) {
          expect(url).toMatch(/^https:\/\//);
          expect(inventedLink(url)).toBeFalsy();
          expect(guide).toContain(url.replaceAll('(', '%28').replaceAll(')', '%29'));
        }
      }
    });
  }
});
