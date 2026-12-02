import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const reviewedResources = [
  {
    slug: 'organic-chemistry', lesson: 10,
    removed: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12284626/',
  },
  {
    slug: 'development-economics', lesson: 7,
    removed: 'https://ideas.repec.org/a/oup/qjecon/v125y2010i2p515-548..html',
  },
  {
    slug: 'mechatronics', lesson: 18,
    removed: 'https://courses.cs.washington.edu/courses/cse466/01au/Lecture/PIDoverview.html',
  },
  {
    slug: 'optics', lesson: 9,
    removed: 'https://www.falstad.com/ripple-java/index.html',
    replacement: 'https://www.falstad.com/ripple/',
  },
];

it.each(reviewedResources)('$slug lesson $lesson publishes the reviewed resources', ({ slug, lesson, removed, replacement }) => {
  const domain = join(import.meta.dirname, '..', 'skills', 'tutor', 'domains', slug);
  const curriculum = JSON.parse(readFileSync(join(domain, 'curriculum.json'), 'utf8'));
  const { resources } = curriculum.lessons.find((entry) => entry.lesson === lesson);
  const guide = readFileSync(join(domain, 'resources.md'), 'utf8');
  const lessonGuide = guide.split(/^### Lesson /m).find((section) => section.startsWith(`${lesson}:`));

  expect.soft(resources, 'curriculum excludes the flagged URL').not.toContain(removed);
  expect.soft(lessonGuide.includes(`](${removed})`), 'guide excludes the flagged URL').toBe(false);
  if (replacement) {
    expect.soft(resources, 'curriculum includes the verified replacement').toContain(replacement);
    expect.soft(lessonGuide.includes(`](${replacement})`), 'guide includes the verified replacement').toBe(true);
  }
});
