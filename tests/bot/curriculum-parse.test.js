import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { generateAndRegisterTopic, parseGeneratedDomain } from '../../scripts/bot/curriculum.js';
import { topicSlug } from '../../lib/core/topic-slug.js';

vi.mock('../../scripts/bot/state.js', () => ({ updateProgress: vi.fn(), readDomainFile: vi.fn() }));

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
