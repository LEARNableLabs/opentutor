import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { generateAndRegisterTopic, parseGeneratedDomain } from '../../platforms/messaging/curriculum.js';
import { PATHS } from '../../platforms/messaging/config.js';
import { readDomainFile } from '../../platforms/messaging/state.js';
import { generateQuickStart } from '../../lib/core/quick-start.js';
import { topicSlug, topicSlugCandidates } from '../../lib/core/topic-slug.js';

const dataDir = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-slug-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', dir);
  return dir;
});

vi.mock('../../platforms/messaging/state.js', () => ({ updateProgress: vi.fn(), readDomainFile: vi.fn() }));
vi.mock('../../lib/core/quick-start.js', () => ({
  generateQuickStart: vi.fn(async ({ slug }) => { throw new Error(`Unexpected starter build for ${slug}`); }),
}));

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('parseGeneratedDomain', () => {
  it('rejects generated curricula with no lessons', () => {
    expect(() => parseGeneratedDomain('{"curriculum":{"lessons":[]}}', 'Test', 'test'))
      .toThrow('Could not parse curriculum');
  });

  it('accepts a non-empty generated curriculum', () => {
    const parsed = parseGeneratedDomain(
      '{"curriculum":{"lessons":[{"day":1,"title":"Start"}]}}',
      'Test',
      'test',
    );

    expect(parsed.curriculum.lessons).toHaveLength(1);
    expect(parsed.curriculum.lessons[0].status).toBe('pending');
  });

  it('creates a safe non-empty slug for non-Latin topics', () => {
    expect(topicSlug('日本史')).toMatch(/^t-[a-f0-9]{8}$/);
    expect(topicSlug('Political Economy')).toBe('political-economy');
  });
});

it.each(['ecology', 'hydrology', 'error-correcting-codes'])(
  'opens the shipped course by its slug in Telegram: %s', async (slug) => {
    const dir = path.join(PATHS.domains, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(new URL(`../../skills/tutor/domains/${slug}/curriculum.json`, import.meta.url),
      path.join(dir, 'curriculum.json'));

    generateQuickStart.mockClear();
    await expect(generateAndRegisterTopic(slug, new Map())).resolves.toEqual({ slug, intro: null });
    expect(generateQuickStart).not.toHaveBeenCalled();
  },
);

it.each([
  ['starter', { preliminary: true }, null],
  ['finished', { preliminary: false }, null],
  ['legacy with a saved plan', {}, '# Curriculum plan'],
])('keeps slug collisions distinct for a %s generated course', async (_label, metadata, plan) => {
  const slug = 'generated-topic';
  const [, alternate] = topicSlugCandidates(slug);
  const lessons = [{ title: 'Start' }];
  for (const [key, curriculum] of [
    [slug, { topic: 'Generated Topic++', lessons, ...metadata }],
    [alternate, { topic: slug, lessons }],
  ]) {
    const dir = path.join(PATHS.domains, key);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify(curriculum));
  }
  readDomainFile.mockImplementation((key, file) => key === slug && file === 'plan.md' ? plan : null);
  try {
    await expect(generateAndRegisterTopic(slug, new Map())).resolves.toEqual({ slug: alternate, intro: null });
  } finally {
    readDomainFile.mockReset();
  }
});

it.each([
  ['C++', 'c-plus-plus'],
  ['日本語', 'topic-77710aedc74e'],
])('reopens the matching course in Telegram (#319): %s', async (topic, slug) => {
  const courses = { c: 'C', 'c-plus-plus': 'C++', 'topic-77710aedc74e': '日本語' };
  const readFile = fs.readFileSync;
  const read = vi.spyOn(fs, 'readFileSync').mockImplementation((filename, ...args) => {
    const match = typeof filename === 'string' && filename.match(/([^/]+)\/curriculum\.json$/);
    if (match && Object.hasOwn(courses, match[1])) return JSON.stringify({ topic: courses[match[1]], lessons: [{ title: 'Start' }] });
    return readFile(filename, ...args);
  });
  try {
    expect(await generateAndRegisterTopic(topic, new Map())).toEqual({ slug, intro: null });
  } finally {
    read.mockRestore();
  }
});
