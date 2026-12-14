import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TutorStore } from '../lib/core/store.js';
import { TutorState } from '../lib/core/state.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { whereYouAre } from '../lib/core/welcome.js';
import {
  completionKey, completionsFor, completionsFile, curriculumRevision, overlayProgress, revisionOf,
} from '../lib/core/progress.js';

// #336: a lesson number means something only within one revision of a course. A
// rebuilt course starts clean, keeps the old revision's history, carries progress only
// through an explicit map, and a lesson in flight from the old revision is not resumed.

const PLAN = {
  goal: 'Explain alpha',
  diagnostic: 'Why does alpha matter?',
  followUp: 'Give an example of alpha.',
  application: 'Apply alpha somewhere new.',
  commonMisconceptions: [],
};

const OLD = {
  topic: 'Demo',
  lessons: [
    { lesson: 1, module: 'Basics', title: 'Old lesson 1', concepts: ['alpha'], status: 'pending' },
    { lesson: 2, module: 'Basics', title: 'Old lesson 2', concepts: ['beta'], status: 'pending' },
  ],
};
const NEW = {
  topic: 'Demo',
  revision: '2',
  lessons: [
    { lesson: 1, module: 'Start', title: 'New lesson 1', concepts: ['gamma'], status: 'pending' },
    { lesson: 2, module: 'Start', title: 'New lesson 2', concepts: ['alpha'], status: 'pending' },
    { lesson: 3, module: 'Start', title: 'New lesson 3', concepts: ['delta'], status: 'pending' },
  ],
};

let root, state, adapter, ctx;
const curriculumPath = () => path.join(root, 'skills', 'tutor', 'domains', 'demo', 'curriculum.json');
const ship = (curriculum) => fs.writeFileSync(curriculumPath(), JSON.stringify(curriculum));
const completions = () => JSON.parse(fs.readFileSync(completionsFile(path.join(root, 'workspace')), 'utf-8'));

beforeEach(() => {
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-revisions-'));
  fs.mkdirSync(path.dirname(curriculumPath()), { recursive: true });
  ship(OLD);
  state = new TutorStore(root);
  adapter = {
    generate: vi.fn(async (system) => (system.includes('## Current Step:')
      ? { text: '<assessment>{"understanding":"full","score":0.9}</assessment>\nNice work.' }
      : { text: JSON.stringify(PLAN) })),
  };
  ctx = { state, getAdapter: vi.fn(async () => adapter), skills: new Map() };
});

afterEach(() => {
  state.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function finishLesson() {
  let { body } = await lessonTurn(ctx, { topicSlug: 'demo' });
  const title = body.lesson.title;
  while (!body.done) {
    const response = await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: body.lessonId, step: body.step, revision: body.revision, answer: 'Because alpha.',
    });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    body = response.body;
  }
  return title;
}

describe('revision helpers', () => {
  it('reads a missing revision as "1" and keys only other revisions apart', () => {
    expect(curriculumRevision({})).toBe('1');
    expect(curriculumRevision({ revision: 2 })).toBe('2');
    expect(completionKey('demo')).toBe('demo');
    expect(completionKey('demo', '1')).toBe('demo');
    expect(completionKey('demo', '2')).toBe('demo@2');
    for (const bad of ['', ' 2', '2/3', 'a'.repeat(33), {}, 1.5, true]) {
      if (bad === '') continue; // empty is "none"
      expect(() => revisionOf(bad), JSON.stringify(bad)).toThrow(/Invalid curriculum revision/);
    }
  });

  it('counts only the current revision, plus the lessons carryover maps', () => {
    const stored = { demo: { 1: { date: '2026-01-01' }, 2: { date: '2026-01-02' } }, 'demo@2': { 3: { date: '2026-02-01' } } };
    const lookup = (key) => stored[key];
    expect(completionsFor(lookup, 'demo', NEW)).toEqual({ 3: { date: '2026-02-01' } });
    const carried = { ...NEW, carryover: { from: '1', lessons: { 1: 2, 9: 1 } } };
    expect(completionsFor(lookup, 'demo', carried)).toEqual({ 2: { date: '2026-01-01' }, 3: { date: '2026-02-01' } });
    const lessons = overlayProgress(structuredClone(carried), 'demo', stored).lessons.map((l) => l.status);
    expect(lessons).toEqual(['pending', 'completed', 'completed']);
  });

  it('never lets a slug named like a revision key read another course', () => {
    // "demo@2" can't be a slug (isTopicSlug), and "constructor" must not reach the prototype (#320).
    expect(overlayProgress(structuredClone(OLD), 'constructor', {}).lessons.every((l) => l.status === 'pending')).toBe(true);
  });
});

describe('a rebuilt course (TutorStore)', () => {
  it('starts clean, keeps the old completions, and files new ones under the new revision', async () => {
    state.markLessonComplete('demo', 1, 'correct');
    expect(state.getTopicProgress('demo')).toMatchObject({ completed: 1, revision: '1' });

    ship(NEW);
    expect(state.getTopicProgress('demo')).toMatchObject({ completed: 0, total: 3, revision: '2' });
    expect(state.getNextLesson('demo').title).toBe('New lesson 1');

    state.markLessonComplete('demo', 1, 'correct');
    expect(completions()).toMatchObject({ demo: { 1: { engagement: 'correct' } }, 'demo@2': { 1: { engagement: 'correct' } } });
    expect(state.readProgress().history.map(({ lesson, revision }) => [lesson, revision]))
      .toEqual([[1, undefined], [1, '2']]);

    ship(OLD); // rolled back: the first revision's progress is still there
    expect(state.getTopicProgress('demo')).toMatchObject({ completed: 1, revision: '1' });
  });

  it('does not resume, answer or complete a lesson saved against the earlier revision', async () => {
    const { body: opened } = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(opened.lesson.title).toBe('Old lesson 1');

    ship(NEW);
    const answered = await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: opened.lessonId, step: opened.step, revision: opened.revision, answer: 'Because alpha.',
    });
    expect(answered.body.done).not.toBe(true);
    expect(answered.body.lessonId).not.toBe(opened.lessonId);
    expect(fs.existsSync(completionsFile(path.join(root, 'workspace')))).toBe(false);

    const { body: started } = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(started.lesson.title).toBe('New lesson 1');
    expect(JSON.parse(state.readKV('web_lesson:demo'))).toMatchObject({ courseRevision: '2', lessonDay: 1 });
  });

  it('completes a lesson of the current revision under its own key', async () => {
    ship(NEW);
    expect(await finishLesson()).toBe('New lesson 1');
    expect(completions()).toEqual({ 'demo@2': { 1: expect.objectContaining({ engagement: expect.any(String) }) } });
    expect(state.getNextLesson('demo').title).toBe('New lesson 2');
  });

  it('files a lesson finished in the old revision under that revision', async () => {
    expect(await finishLesson()).toBe('Old lesson 1');
    expect(Object.keys(completions())).toEqual(['demo']);
    ship(NEW);
    expect(state.getNextLesson('demo').title).toBe('New lesson 1');
  });

  it('carries over only the lessons the new revision maps', () => {
    state.markLessonComplete('demo', 1, 'correct');
    state.markLessonComplete('demo', 2, 'correct');
    ship({ ...NEW, carryover: { from: '1', lessons: { 1: 2 } } });
    expect(state.readCurriculum('demo').lessons.map((l) => l.status)).toEqual(['pending', 'completed', 'pending']);
    expect(state.getNextLesson('demo').title).toBe('New lesson 1');
  });

  it('does not offer Continue for a lesson saved against the earlier revision', async () => {
    await lessonTurn(ctx, { topicSlug: 'demo' });
    const progress = { active_topics: ['demo'], history: [] };
    expect((await whereYouAre(state, progress))[0].inFlight).toMatchObject({ title: 'Old lesson 1' });
    ship(NEW);
    expect((await whereYouAre(state, progress))[0]).toMatchObject({ inFlight: null, next: { title: 'New lesson 1' } });
  });
});

describe('a rebuilt course (TutorState, the file-based install)', () => {
  it('reads and writes completions by revision', () => {
    const files = new TutorState(root);
    files.markLessonComplete('demo', 1, 'correct');
    ship(NEW);
    expect(files.readCurriculum('demo').lessons.every((l) => l.status === 'pending')).toBe(true);
    files.markLessonComplete('demo', 2, 'correct');
    expect(Object.keys(completions())).toEqual(['demo', 'demo@2']);
    expect(files.getNextLesson('demo').title).toBe('New lesson 1');
  });
});

describe('shipped curricula', () => {
  const domains = path.resolve(import.meta.dirname, '../skills/tutor/domains');
  const shipped = fs.readdirSync(domains).filter((d) => fs.existsSync(path.join(domains, d, 'curriculum.json')));

  it('name a valid revision, and map carryover only onto their own lessons', () => {
    const problems = [];
    for (const slug of shipped) {
      const c = JSON.parse(fs.readFileSync(path.join(domains, slug, 'curriculum.json'), 'utf-8'));
      try { curriculumRevision(c); } catch (err) { problems.push(`${slug}: ${err.message}`); continue; }
      if (c.carryover == null) continue;
      const days = new Set(c.lessons.map((l) => String(l.day || l.lesson)));
      const { from, lessons } = c.carryover;
      if (revisionOf(from) === curriculumRevision(c)) problems.push(`${slug}: carryover from its own revision`);
      for (const [oldDay, newDay] of Object.entries(lessons || {})) {
        if (!/^\d+$/.test(oldDay) || !days.has(String(newDay))) problems.push(`${slug}: carryover ${oldDay} → ${newDay}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
