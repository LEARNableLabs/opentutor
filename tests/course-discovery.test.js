import { beforeAll, expect, it } from 'vitest';
import { publicCatalog } from '../lib/core/catalog.js';
import { courseBrowser } from '../public/course-browser.js';
import { categoryOverrides } from '../lib/core/course-discovery.js';

let catalog;
beforeAll(() => { catalog = publicCatalog(); });

it.each([
  ['quantum-mechanics', 'science'],
  ['classical-mechanics', 'science'],
  ['polymer-science', 'science'],
  ['programming-language-theory', 'technology'],
])('files %s under %s', (slug, category) => {
  expect(catalog.find((course) => course.slug === slug)?.category.id).toBe(category);
});

it.each([
  ['cryptographic encryption', 'cryptographic-protocols'],
  ['stargazing night', 'stargazing'],
])('finds %s across fields in the shipped catalog', (query, slug) => {
  expect(courseBrowser.matches(catalog, query).map((course) => course.slug)).toContain(slug);
});

it('requires every query word and ranks mixed-field matches below single-field matches', () => {
  const mixed = {
    topic: 'Orchard',
    description: 'Seasonal',
    concepts: ['Pruning'],
    aliases: ['Gardening'],
    slug: 'guide',
  };
  const query = 'seasonal orchard pruning gardening guide';
  const slugMatch = { topic: 'Fruit trees', slug: 'seasonal-orchard-pruning-gardening-guide' };
  const missingWord = { ...mixed, slug: 'introduction' };

  expect(courseBrowser.matches([mixed, slugMatch, missingWord], query)).toEqual([slugMatch, mixed]);
});

it('names only shipped slugs and known categories in the override map (#471)', () => {
  const ids = new Set(catalog.map((course) => course.category.id));
  const slugs = new Set(catalog.map((course) => course.slug));
  expect(categoryOverrides.size).toBeGreaterThan(0);
  for (const [slug, id] of categoryOverrides) {
    expect(slugs.has(slug), slug).toBe(true);
    expect(ids.has(id) || ['math', 'economics', 'other'].includes(id), `${slug} -> ${id}`).toBe(true);
  }
});

it.each([
  ['lockpicking', 'practical'],
  ['cybersecurity-law', 'society'],
  ['error-correcting-codes', 'technology'],
])('files override %s under %s', (slug, category) => {
  expect(catalog.find((course) => course.slug === slug).category.id).toBe(category);
});
