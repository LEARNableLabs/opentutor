import { vi, describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';

vi.mock('../../platforms/messaging/config.js', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  // Keep the import-time store separate from every other test process (#296).
  const root = mkdtempSync(join(tmpdir(), 'ot-vitest-state-'));
  const workspace = join(root, 'workspace');
  return {
    PATHS: {
      root,
      progress: join(workspace, 'tutor', 'progress.json'),
      domains: join(workspace, 'domains'),
      user: join(workspace, 'USER.md'),
      memory: join(workspace, 'memory'),
      workspace,
    },
  };
});

vi.mock('../../platforms/messaging/logger.js', () => ({
  log: {
    debug: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

import {
  readProgress, writeProgress, updateProgress,
  readUser, writeUser,
  listTopics,
} from '../../platforms/messaging/state.js';

import { PATHS } from '../../platforms/messaging/config.js';

const TEST_DIR = PATHS.workspace;

beforeEach(() => {
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(TEST_DIR, 'tutor'), { recursive: true });
  fs.mkdirSync(path.join(TEST_DIR, 'domains'), { recursive: true });
  fs.mkdirSync(path.join(TEST_DIR, 'memory'), { recursive: true });
});

afterAll(() => {
  fs.rmSync(PATHS.root, { recursive: true, force: true });
});

describe('readProgress', () => {
  it('returns default progress when no file exists', () => {
    const progress = readProgress();
    expect(progress).toBeDefined();
    expect(progress.active_topics).toEqual([]);
    expect(progress.history).toEqual([]);
    expect(progress.schedule).toBeDefined();
  });

  it('reads saved progress from file', () => {
    const data = { active_topics: ['math'], history: [], schedule: { paused: false } };
    fs.writeFileSync(
      path.join(TEST_DIR, 'tutor', 'progress.json'),
      JSON.stringify(data),
    );
    const progress = readProgress();
    expect(progress.active_topics).toEqual(['math']);
  });
});

describe('writeProgress / readProgress roundtrip', () => {
  it('writes and reads back progress data', () => {
    const data = {
      active_topics: ['physics', 'math'],
      history: [{ day: 1 }],
      schedule: { times: ['10:00'], timezone: 'UTC', paused: false },
      onboarding: null,
    };
    writeProgress(data);
    const result = readProgress();
    expect(result.active_topics).toEqual(['physics', 'math']);
    expect(result.history).toEqual([{ day: 1 }]);
  });
});

describe('updateProgress', () => {
  it('applies a mutation function and persists', () => {
    const result = updateProgress((p) => {
      p.active_topics.push('chemistry');
    });
    expect(result.active_topics).toContain('chemistry');
    const reread = readProgress();
    expect(reread.active_topics).toContain('chemistry');
  });
});

describe('readUser / writeUser', () => {
  it('seeds the shipped template when no user file exists', () => {
    // #105: USER.md is seeded from workspace/templates/ on first read.
    expect(readUser()).toContain('Student Profile');
  });

  it('writes and reads user content', () => {
    writeUser('# Student\nName: Alice');
    expect(readUser()).toBe('# Student\nName: Alice');
  });
});

describe('listTopics', () => {
  it('returns empty array when no domains exist', () => {
    expect(listTopics()).toEqual([]);
  });

  it('lists topics that have curriculum.json', () => {
    const mathDir = path.join(TEST_DIR, 'domains', 'math');
    const artDir = path.join(TEST_DIR, 'domains', 'art');
    const emptyDir = path.join(TEST_DIR, 'domains', 'empty');
    fs.mkdirSync(mathDir, { recursive: true });
    fs.mkdirSync(artDir, { recursive: true });
    fs.mkdirSync(emptyDir, { recursive: true });
    fs.writeFileSync(path.join(mathDir, 'curriculum.json'), '{}');
    fs.writeFileSync(path.join(artDir, 'curriculum.json'), '{}');
    const topics = listTopics();
    expect(topics).toContain('math');
    expect(topics).toContain('art');
    expect(topics).not.toContain('empty');
  });
});
