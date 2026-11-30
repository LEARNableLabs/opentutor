import fs from 'node:fs';
import { expect, it } from 'vitest';
import { buildLessonPlanPrompt } from '../lib/core/prompts.js';

// #380: the frozen inputs and grading keys in the shipped packs must reach the planner together.
it.each([
  ['seismology', 18, ['| S1 | 0 | 0 | 4.86 |', 'χ² = 1.68'], ['### L13:', '### L26:']],
  ['risk-management', 12, ['N ~ Poisson(50)', '209.9', '242.5'], ['### Pack L9:', '### Pack L13:']],
])('uses only the shipped %s L%s exercise pack', (slug, day, included, excluded) => {
  const read = (file) => fs.readFileSync(new URL(`../skills/tutor/domains/${slug}/${file}`, import.meta.url), 'utf8');
  const lesson = JSON.parse(read('curriculum.json')).lessons.find((entry) => (entry.day || entry.lesson) === day);
  const { system } = buildLessonPlanPrompt(new Map(), lesson, {
    teacherConfig: read('teacher.md'),
    resources: slug === 'risk-management' ? read('resources.md') : null,
  });
  for (const value of included) expect(system.includes(value), value).toBe(true);
  for (const value of excluded) expect(system.includes(value), value).toBe(false);
});

it('caps the pack independently of the teacher excerpt and excludes other sections', () => {
  const { system } = buildLessonPlanPrompt(new Map(), { day: 1, lesson: 10 }, {
    teacherConfig: `## Guidance\n${'x'.repeat(4_000)}\nTEACHER OVERFLOW\n## Data Tasks\n### L10: Wrong lesson\n### L1: Frozen data\n${'p'.repeat(5_000)}\nPACK OVERFLOW\n## Lesson Notes\n### L1: General notes`,
    resources: '### Pack L1: SECOND PACK',
  });

  expect(system.includes('### L1: Frozen data')).toBe(true);
  expect(system.includes('p'.repeat(5_000))).toBe(false);
  for (const value of ['TEACHER OVERFLOW', 'PACK OVERFLOW', 'Wrong lesson', 'General notes', 'SECOND PACK']) {
    expect(system.includes(value), value).toBe(false);
  }
});

it('leaves other packs out even when Data Tasks appears within the teacher excerpt', () => {
  const { system } = buildLessonPlanPrompt(new Map(), { lesson: 1 }, {
    teacherConfig: '## Guidance\nUse examples.\n## Data Tasks\n### L10: Other data\n## Lesson Notes\n### L1: Ordinary notes',
    resources: '### Pack L10: Other resource data',
  });

  expect(system.includes('Ordinary notes')).toBe(true);
  expect(system.includes('Other data')).toBe(false);
  expect(system.includes('Other resource data')).toBe(false);
  expect(system.includes('lesson-exercise-pack')).toBe(false);
});

it('asks for the explainer only in the web planner and keeps one prompt per step (#284)', () => {
  const lesson = { lesson: 1, title: 'Alpha' };
  const web = buildLessonPlanPrompt(new Map(), lesson, { web: true }).system;
  const telegram = buildLessonPlanPrompt(new Map(), lesson).system;
  expect(web).not.toContain('this is Telegram');
  expect(web).toContain('"explainer"');
  expect(web).toContain('exactly one answerable prompt per step');
  expect(telegram).toContain('this is Telegram');
  expect(telegram).not.toContain('"explainer"');
});
