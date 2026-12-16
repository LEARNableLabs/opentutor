import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TutorStore } from '../lib/core/store.js';
import { TutorState } from '../lib/core/state.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { whereYouAre } from '../lib/core/welcome.js';
import { buildStudentModel, carriedScores, completedInOrder, parseConceptScoreRows, parseConceptScores } from '../lib/core/student-model.js';
import { carryConceptScores } from '../lib/core/lesson-completion.js';
import { evaluatePractice, formatPracticeFeedback, parseRetested, withRetest } from '../lib/core/deliberate-practice.js';
import {
  completionKey, completionsFor, completionsFile, curriculumRevision, isCourseKey, overlayProgress, revisionOf,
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
    // A carried completion says where it was earned (#336), so the student model can order it.
    expect(completionsFor(lookup, 'demo', carried)).toEqual({ 2: { date: '2026-01-01', carriedFrom: { revision: '1', day: 1 } }, 3: { date: '2026-02-01' } });
    expect(overlayProgress(structuredClone(carried), 'demo', stored).lessons[1].carriedFrom).toEqual({ revision: '1', day: 1 });
    const lessons = overlayProgress(structuredClone(carried), 'demo', stored).lessons.map((l) => l.status);
    expect(lessons).toEqual(['pending', 'completed', 'completed']);
  });

  it('marks a carried completion with the source whose record it took', () => {
    const stored = { demo: { 4: { date: '2026-01-04' } }, 'demo@2': { 7: { date: '2026-02-07' } } };
    const v3 = { revision: '3', carryover: [{ from: '1', lessons: { 3: 5, 4: 5 } }, { from: '2', lessons: { 7: 5 } }], lessons: [] };
    expect(completionsFor((key) => stored[key], 'demo', v3)).toEqual({ 5: { date: '2026-01-04', carriedFrom: { revision: '1', day: 4 } } });
    const fromTwo = { ...v3, carryover: [{ from: '1', lessons: { 3: 5 } }, { from: '2', lessons: { 7: 5 } }] };
    expect(completionsFor((key) => stored[key], 'demo', fromTwo)).toEqual({ 5: { date: '2026-02-07', carriedFrom: { revision: '2', day: 7 } } });
  });

  it('recognises exactly the keys completionKey writes', () => {
    for (const key of ['demo', 'demo@2', 'game-theory@2026.1']) expect(isCourseKey(key), key).toBe(true);
    for (const key of ['demo@1', 'demo@', 'demo@2@3', 'Demo', '@2', 'demo@../x', 7]) expect(isCourseKey(key), String(key)).toBe(false);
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

  it('does not let a new lesson replace one still saving its completion when the course moves on', async () => {
    const { body: opened } = await lessonTurn(ctx, { topicSlug: 'demo' });
    // A turn holding its lease, as one does while it saves the lesson's completion.
    const saving = { ...JSON.parse(state.readKV('web_lesson:demo')), turnExpires: Date.now() + 60_000 };
    state.writeKV('web_lesson:demo', JSON.stringify(saving));
    ship(NEW);
    await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(JSON.parse(state.readKV('web_lesson:demo'))).toMatchObject({ id: opened.lessonId, courseRevision: '1' });
    // Once the lease is gone, the old lesson gives way to the new course.
    state.writeKV('web_lesson:demo', JSON.stringify({ ...saving, turnExpires: Date.now() - 1 }));
    expect((await lessonTurn(ctx, { topicSlug: 'demo' })).body.lesson.title).toBe('New lesson 1');
  });

  it('settles an accepted review whose receipt was lost, though the course moved on', async () => {
    const { body: opened } = await lessonTurn(ctx, { topicSlug: 'demo' });
    const saved = JSON.parse(state.readKV('web_lesson:demo'));
    const session = {
      ...saved, isReview: true, lesson: { ...saved.lesson, review: true },
      history: [...(saved.history || []), { role: 'user', content: 'Because alpha.' }],
    };
    // The answer was accepted and its lease has run out before the receipt was published.
    state.writeKV('web_lesson:demo', JSON.stringify({ ...session, reviewCompletion: { session }, turnExpires: null }));
    ship(NEW);
    const retried = await lessonTurn(ctx, { topicSlug: 'demo', lessonId: opened.lessonId, step: opened.step, answer: 'Because alpha.' });
    expect(retried.status, JSON.stringify(retried.body)).toBe(200);
    expect(retried.body).toMatchObject({ done: true, lessonId: opened.lessonId });
    expect((await lessonTurn(ctx, { topicSlug: 'demo' })).body.lesson.title).toBe('New lesson 1');
  });

  it('checks the course the student is served, not the shipped file a generated course shadows', async () => {
    const { body: opened } = await lessonTurn(ctx, { topicSlug: 'demo' });
    // A generated course of the same slug moves to revision 2; the shipped file stays at 1.
    const read = state.readCurriculum.bind(state);
    vi.spyOn(state, 'readCurriculum').mockImplementation((slug) => {
      const shipped = read(slug);
      return { ...shipped, revision: '2', lessons: NEW.lessons.map((l) => ({ ...l, status: 'pending' })) };
    });
    const answered = await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: opened.lessonId, step: opened.step, answer: 'Because alpha.',
    });
    expect(answered.body.done).not.toBe(true);
    expect(answered.body.lessonId).not.toBe(opened.lessonId);
    expect(fs.existsSync(completionsFile(path.join(root, 'workspace')))).toBe(false);
    expect((await lessonTurn(ctx, { topicSlug: 'demo' })).body.lesson.title).toBe('New lesson 1');
  });

  it('takes the lesson and its revision from one read of the course', async () => {
    // Were the lesson picked by one read and the revision by another, a rebuild between them
    // would file revision 1's lesson 1 under revision 2.
    vi.spyOn(state, 'getNextLesson').mockReturnValue(OLD.lessons[0]);
    ship(NEW);
    const { body } = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(body.lesson.title).toBe('New lesson 1');
    expect(JSON.parse(state.readKV('web_lesson:demo'))).toMatchObject({ courseRevision: '2', lessonDay: 1 });
  });

  it('does not answer a saved lesson when the course cannot be read to check it', async () => {
    const { body: opened } = await lessonTurn(ctx, { topicSlug: 'demo' });
    const saved = state.readKV('web_lesson:demo');
    vi.spyOn(state, 'readCurriculum').mockImplementation(() => { throw new Error('database unavailable'); });
    await expect(lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: opened.lessonId, step: opened.step, answer: 'Because alpha.',
    })).rejects.toThrow('database unavailable');
    expect(state.readKV('web_lesson:demo')).toBe(saved);
  });

  it('files a lesson saved before revisions under revision 1, even if the course moves on mid-turn', async () => {
    let { body } = await lessonTurn(ctx, { topicSlug: 'demo' });
    const saved = JSON.parse(state.readKV('web_lesson:demo'));
    delete saved.courseRevision; // as a lesson saved before #336
    state.writeKV('web_lesson:demo', JSON.stringify(saved));
    while (body.step < body.totalSteps - 1) {
      body = (await lessonTurn(ctx, { topicSlug: 'demo', lessonId: body.lessonId, step: body.step, answer: 'Because alpha.' })).body;
    }
    // The final turn's check reads revision 1; the course moves to revision 2 right after.
    const read = state.readCurriculum.bind(state);
    vi.spyOn(state, 'readCurriculum').mockImplementationOnce(read).mockImplementation((slug) => { ship(NEW); return read(slug); });
    const last = await lessonTurn(ctx, { topicSlug: 'demo', lessonId: body.lessonId, step: body.step, answer: 'Because alpha.' });
    expect(last.body.done).toBe(true);
    expect(Object.keys(completions())).toEqual(['demo']);
  });

  it('files a retest under the lesson\'s revision when the course moves on mid-turn', async () => {
    await finishLesson();
    let { body } = await lessonTurn(ctx, { topicSlug: 'demo' });
    const saved = JSON.parse(state.readKV('web_lesson:demo'));
    // The lesson opened on a passed retest of alpha.
    Object.assign(saved, { retestConcept: 'alpha', assessments: [{ step: 'retrieval', concept: 'alpha', score: 0.9 }] });
    state.writeKV('web_lesson:demo', JSON.stringify(saved));
    while (body.step < body.totalSteps - 1) {
      body = (await lessonTurn(ctx, { topicSlug: 'demo', lessonId: body.lessonId, step: body.step, answer: 'Because alpha.' })).body;
    }
    const read = state.readCurriculum.bind(state);
    vi.spyOn(state, 'readCurriculum').mockImplementationOnce(read).mockImplementation((slug) => { ship(NEW); return read(slug); });
    const last = await lessonTurn(ctx, { topicSlug: 'demo', lessonId: body.lessonId, step: body.step, answer: 'Because alpha.' });
    expect(last.body.done).toBe(true);
    // One lesson of revision 1 was complete when this one started: the retest ranks after it.
    expect(parseRetested(state.readDomainFile('demo', 'practice-feedback.md'))).toEqual({ alpha: { at: 1, passed: true, time: expect.any(Number) } });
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

describe('concept scores in learning.md', () => {
  const graded = (concept, score) => ({ isReview: false, assessments: [{ step: 'application', concept, score }] });
  const log = (lines) => `# Learning log\n\n${lines.join('\n')}\n`;
  const v1 = { revision: undefined, lessons: [{ day: 1, title: 'Old', concepts: ['alpha'], status: 'completed' }] };
  const v2 = { revision: '2', lessons: [{ day: 1, title: 'New', concepts: ['gamma'], status: 'completed' }] };

  it('files a score under the revision it was earned in, and reads only that revision back', () => {
    const old = log(carryConceptScores('', { lesson: { day: 1 }, session: graded('alpha', 0.2), grade: 'incorrect' }));
    expect(parseConceptScores(old, v1).get(1)).toEqual(new Map([['alpha', 0.2]]));
    // A rebuilt course's lesson 1 is another lesson: the old score is not its score.
    expect(parseConceptScores(old, v2).size).toBe(0);
    expect(buildStudentModel(old, v2).concepts).toEqual({ solid: [], shaky: [] });
    expect(buildStudentModel(old, v1).concepts.shaky).toEqual(['alpha']);
  });

  it('keeps every revision\'s rows, so a rolled-back course finds its own again', () => {
    const old = log(carryConceptScores('', { lesson: { day: 1 }, session: graded('alpha', 0.2), grade: 'incorrect', now: 5 }));
    const both = log(carryConceptScores(old, { lesson: { day: 1 }, session: graded('gamma', 0.9), grade: 'correct', revision: '2', now: 6 }));
    expect(both).toContain('- [1,[["alpha",0.2]],"1",null,5]');
    expect(both).toContain('- [1,[["gamma",0.9]],"2",null,6]');
    expect(parseConceptScores(both, v2).get(1)).toEqual(new Map([['gamma', 0.9]]));
    expect(parseConceptScores(both, v1).get(1)).toEqual(new Map([['alpha', 0.2]]));
  });

  it('carries a score over only for a lesson the carryover maps', () => {
    const old = log(carryConceptScores('', { lesson: { day: 1 }, session: graded('alpha', 0.2), grade: 'incorrect' }));
    const mapped = { ...v2, carryover: { from: '1', lessons: { 1: 2 } }, lessons: [...v2.lessons, { day: 2, concepts: ['alpha'], status: 'completed' }] };
    expect([...parseConceptScores(old, mapped)]).toEqual([[2, new Map([['alpha', 0.2]])]]);
  });

  it('files a finished lesson\'s scores under its course revision', async () => {
    ship(NEW);
    // The plan names the lesson's concept, so its questions are scored by concept (#512).
    const plan = JSON.parse(JSON.stringify(PLAN).replaceAll('alpha', 'gamma'));
    adapter.generate.mockImplementation(async (system) => (system.includes('## Current Step:')
      ? { text: '<assessment>{"understanding":"full","score":0.9}</assessment>\nNice work.' }
      : { text: JSON.stringify(plan) }));
    await finishLesson();
    const rows = state.readDomainFile('demo', 'learning.md').split('## Concept scores')[1] ?? '';
    const found = rows.match(/^- \[.*\]$/gm) || [];
    expect(found.length).toBeGreaterThan(0);
    for (const row of found) expect(JSON.parse(row.slice(2))[2]).toBe('2');
  });
});

describe('retests in practice-feedback.md', () => {
  const feedback = (lines) => `# Practice Feedback: Demo\n\n## Retested\n${lines.join('\n')}\n`;
  const v2 = { revision: '2', lessons: [{ day: 1, title: 'New', concepts: ['alpha'], status: 'completed' }] };
  const lowAlpha = '## Concept scores\n- [1,[["alpha",0.2]],"2"]\n';

  it('ranks a retest from an earlier revision before every lesson of the new one', () => {
    // Revision 1's retest came after its 6th lesson; revision 2 has finished one lesson.
    const retested = parseRetested(feedback(['- alpha — passed after 6 lessons']));
    expect(retested).toEqual({ alpha: { at: 6, passed: true } });
    expect(buildStudentModel(lowAlpha, v2, '', retested).concepts).toEqual({ solid: [], shaky: ['alpha'] });
    expect(evaluatePractice(lowAlpha, v2, '', retested).model.concepts.shaky).toEqual(['alpha']);
    // The same count under revision 2 is that revision's own, and still outranks its lesson 1.
    const own = parseRetested(feedback(['- alpha — passed after 1 lessons in revision 2']));
    expect(buildStudentModel(lowAlpha, v2, '', own).concepts.solid).toEqual(['alpha']);
  });

  it('drops an earlier revision\'s retest of a concept the rebuilt course no longer teaches', () => {
    // Revision 2 teaches only gamma, five lessons in; revision 1 missed alpha on a retest.
    const gammaOnly = { revision: '2', lessons: [1, 2, 3, 4, 5, 6].map((day) => ({ day, concepts: ['gamma'], status: day < 6 ? 'completed' : 'pending' })) };
    const gammaLog = `## Concept scores\n${[1, 2, 3, 4, 5].map((day) => `- [${day},[["gamma",0.9]],"2"]`).join('\n')}\n`;
    const missed = parseRetested(feedback(['- alpha — missed after 6 lessons']));
    const evaluation = evaluatePractice(gammaLog, gammaOnly, '', missed);
    expect(evaluation.model.concepts).toEqual({ solid: ['gamma'], shaky: [] });
    expect(evaluation.directives.filter((d) => d.target === 'alpha')).toEqual([]);
    // A concept the new course still teaches keeps the old retest's word until it is graded.
    expect(buildStudentModel('', { ...gammaOnly, lessons: [...gammaOnly.lessons, { day: 7, concepts: ['alpha'] }] }, '', missed).concepts.shaky).toEqual(['alpha']);
  });

  it('keeps a carried-over score in its place among its own revision\'s retests', () => {
    // Revision 1: lesson 1 scored alpha 0.2, then a retest after six lessons passed it.
    const carried = {
      revision: '2', carryover: { from: '1', lessons: { 1: 1 } },
      lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, ...[2, 3, 4, 5, 6].map((day) => ({ day, concepts: ['gamma'], status: 'completed' })), { day: 7, concepts: ['gamma'] }],
    };
    const lowAlpha = `## Concept scores\n- [1,[["alpha",0.2]]]\n${[2, 3, 4, 5, 6].map((day) => `- [${day},[["gamma",0.9]],"2"]`).join('\n')}\n`;
    const passed = parseRetested(feedback(['- alpha — passed after 6 lessons']));
    const evaluation = evaluatePractice(lowAlpha, carried, '', passed);
    expect(evaluation.model.concepts.solid).toContain('alpha');
    expect(evaluation.directives.filter((d) => d.target === 'alpha')).toEqual([]);
    // A retest taken before that lesson is older than its score.
    expect(buildStudentModel(lowAlpha, carried, '', parseRetested(feedback(['- alpha — passed after 0 lessons']))).concepts.shaky).toEqual(['alpha']);
    // A grade earned in revision 2 is newer than any revision 1 retest.
    const regraded = `${lowAlpha}- [1,[["alpha",0.2]],"2"]\n`;
    expect(buildStudentModel(regraded, carried, '', passed).concepts.shaky).toEqual(['alpha']);
  });

  it('ranks carried-over lessons before this revision\'s own, wherever the course places them', () => {
    // Revision 1's lesson 1 (alpha 0.2) is carried to revision 2's lesson 2; revision 2's lesson 1 then scores alpha 0.9.
    const moved = {
      revision: '2', carryover: { from: '1', lessons: { 1: 2 } },
      lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['alpha'], status: 'completed' }, { day: 3, concepts: ['beta'] }],
    };
    const log = '## Concept scores\n- [1,[["alpha",0.2]]]\n- [1,[["alpha",0.9]],"2"]\n';
    expect(buildStudentModel(log, moved).concepts).toEqual({ solid: ['alpha'], shaky: [] });
  });

  it('counts a retest\'s lessons in the order they were finished, carried-over ones first', () => {
    // Revision 1's lesson 1 (gamma) is carried to day 3. With only it complete, an alpha review is
    // missed (at 1); day 1 then scores alpha 0.9, which is newer.
    const gap = {
      revision: '2', carryover: { from: '1', lessons: { 1: 3 } },
      lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['beta'] }, { day: 3, concepts: ['gamma'], status: 'completed' }],
    };
    const log = '## Concept scores\n- [1,[["gamma",0.9]]]\n- [1,[["alpha",0.9]],"2"]\n';
    const missed = { alpha: { at: 1, passed: false, revision: '2' } };
    expect(buildStudentModel(log, gap, '', missed).concepts.solid).toEqual(['alpha', 'gamma']);
    // A retest that opened day 1 ranks before its grade too, and one after it outranks it.
    expect(buildStudentModel(log, gap, '', { alpha: { at: 2, passed: false, revision: '2' } }).concepts.shaky).toEqual(['alpha']);
  });

  it('counts lessons since a carried-over shaky grade in the order they were finished', () => {
    // Revision 1 left alpha shaky; that lesson is carried to day 6, and days 1-5 came after it.
    const late = {
      revision: '2', carryover: { from: '1', lessons: { 1: 6 } },
      lessons: [...[1, 2, 3, 4, 5].map((day) => ({ day, concepts: ['gamma'], status: 'completed' })), { day: 6, concepts: ['alpha'], status: 'completed' }, { day: 7, concepts: ['gamma'] }],
    };
    const log = `## Concept scores\n- [1,[["alpha",0.2]]]\n${[1, 2, 3, 4, 5].map((day) => `- [${day},[["gamma",0.9]],"2"]`).join('\n')}\n`;
    expect(evaluatePractice(log, late, '').directives).toContainEqual(expect.objectContaining({ type: 'BLOCK', target: 'alpha' }));
  });

  it('orders a carried completion first even when it has no scores', () => {
    // An unscored revision 1 lesson is carried to day 3; an alpha review is missed with only it
    // complete (at 1); day 1 then scores alpha 0.9, which is newer.
    const gap = {
      revision: '2', carryover: { from: '1', lessons: { 1: 3 } },
      lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['beta'] },
        { day: 3, concepts: ['gamma'], status: 'completed', carriedFrom: { revision: '1', day: 1 } }],
    };
    const log = '## Concept scores\n- [1,[["alpha",0.9]],"2"]\n';
    expect(buildStudentModel(log, gap, '', { alpha: { at: 1, passed: false, revision: '2' } }).concepts.solid).toEqual(['alpha']);
  });

  it('counts lessons since a shaky grade past carried completions that have no scores', () => {
    // Revision 1 finished days 1-6, scoring only day 6 (alpha 0.2); all six carry; day 7 scores gamma.
    const carry = Object.fromEntries([1, 2, 3, 4, 5, 6].map((day) => [day, day]));
    const same = {
      revision: '2', carryover: { from: '1', lessons: carry },
      lessons: [...[1, 2, 3, 4, 5, 6].map((day) => ({ day, concepts: [day === 6 ? 'alpha' : 'beta'], status: 'completed', carriedFrom: { revision: '1', day } })),
        { day: 7, concepts: ['gamma'], status: 'completed' }, { day: 8, concepts: ['gamma'] }],
    };
    const log = '## Concept scores\n- [6,[["alpha",0.2]]]\n- [7,[["gamma",0.9]],"2"]\n';
    expect(evaluatePractice(log, same, '').directives.filter((d) => d.type === 'BLOCK')).toEqual([]);
  });

  it('keeps unscored carried completions after a timed score they followed', () => {
    // Revision 1 failed alpha on day 1 (a timed row), then skipped days 2-6; all six carry into revision 2.
    const carry = Object.fromEntries([1, 2, 3, 4, 5, 6].map((day) => [day, day]));
    const v2 = {
      revision: '2', carryover: { from: '1', lessons: carry },
      lessons: [...[1, 2, 3, 4, 5, 6].map((day) => ({ day, concepts: [day === 1 ? 'alpha' : 'beta'], status: 'completed', carriedFrom: { revision: '1', day } })),
        { day: 7, concepts: ['gamma'] }],
    };
    // Skipped lessons write rows with no scores, saying when they were finished.
    const log = `## Concept scores\n- [1,[["alpha",0.2]],"1",0,100]\n${[2, 3, 4, 5, 6].map((d) => `- [${d},[],"1",${d - 1},${100 + d}]`).join('\n')}\n`;
    expect(completedInOrder(v2, carriedScores(log, v2)).map((l) => l.day)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(evaluatePractice(log, v2, '').directives.filter((d) => d.type === 'BLOCK')).not.toEqual([]);
  });

  it('orders a source revision\'s lessons by its lesson numbers when it had inherited some', () => {
    // Revision 2 inherited three completions, failed alpha on its day 1 (position 3), then skipped
    // days 2-6. Revision 3 carries those six lessons unchanged.
    const carry = Object.fromEntries([1, 2, 3, 4, 5, 6].map((day) => [day, day]));
    const v3 = {
      revision: '3', carryover: { from: '2', lessons: carry },
      lessons: [...[1, 2, 3, 4, 5, 6].map((day) => ({ day, concepts: [day === 1 ? 'alpha' : 'beta'], status: 'completed', carriedFrom: { revision: '2', day } })),
        { day: 7, concepts: ['gamma'] }],
    };
    const log = `## Concept scores\n- [1,[["alpha",0.2]],"2",3,100]\n${[2, 3, 4, 5, 6].map((d) => `- [${d},[],"2",${d + 2},${100 + d}]`).join('\n')}\n`;
    expect(completedInOrder(v3, carriedScores(log, v3)).map((l) => l.day)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(evaluatePractice(log, v3, '').directives.filter((d) => d.type === 'BLOCK')).not.toEqual([]);
  });

  it('orders lessons carried from two revisions by when they were finished, scored or not', () => {
    // Revision 1 failed alpha on day 1; revision 2 inherited it and skipped five lessons; revision 3 carries both.
    const graded = { isReview: false, completedLessons: 0, assessments: [{ step: 'application', concept: 'alpha', score: 0.2 }] };
    let log = `${carryConceptScores('', { lesson: { day: 1 }, session: graded, grade: 'incorrect', now: 100 }).join('\n')}\n`;
    for (const d of [2, 3, 4, 5, 6]) {
      log = `${carryConceptScores(log, { lesson: { day: d }, session: { isReview: false, completedLessons: d - 1, assessments: [] }, grade: 'skipped', revision: '2', now: 100 + d }).join('\n')}\n`;
    }
    expect(log).toContain('- [2,[],"2",1,102]');
    const v3 = {
      revision: '3', carryover: [{ from: '2', lessons: { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 } }, { from: '1', lessons: { 1: 1 } }],
      lessons: [{ day: 1, concepts: ['alpha'], status: 'completed', carriedFrom: { revision: '1', day: 1 } },
        ...[2, 3, 4, 5, 6].map((day) => ({ day, concepts: ['beta'], status: 'completed', carriedFrom: { revision: '2', day } })), { day: 7, concepts: ['gamma'] }],
    };
    expect(completedInOrder(v3, carriedScores(log, v3)).map((l) => l.day)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(evaluatePractice(log, v3, '').directives.filter((d) => d.type === 'BLOCK')).not.toEqual([]);
    // A skipped redo never replaces a lesson's scores.
    const redo = carryConceptScores(log, { lesson: { day: 1 }, session: { isReview: false, assessments: [] }, grade: 'skipped', now: 999 });
    expect(redo).toContain('- [1,[["alpha",0.2]],"1",0,100]');
  });

  it('carries from each revision a carryover lists, so a lesson survives two rebuilds', async () => {
    // Revision 1's lesson 1 was carried to revision 2's lesson 3, and is unchanged in revision 3.
    await finishLesson();
    ship({ ...NEW, revision: '3', carryover: [{ from: '2', lessons: { 3: 3 } }, { from: '1', lessons: { 1: 3 } }] });
    const lessons = state.readCurriculum('demo').lessons;
    expect(lessons.map((l) => [l.status, l.carriedFrom])).toEqual([['pending', undefined], ['pending', undefined], ['completed', { revision: '1', day: 1 }]]);
    expect(Object.keys(completions())).toEqual(['demo']);
  });

  it('marks carried completions through a real store, so the model orders them', async () => {
    // Revision 1's lesson 1 is finished, then carried to revision 2's lesson 2.
    await finishLesson();
    ship({ ...NEW, carryover: { from: '1', lessons: { 1: 2 } } });
    const lessons = state.readCurriculum('demo').lessons;
    expect(lessons.map((l) => [l.status, l.carriedFrom])).toEqual([['pending', undefined], ['completed', { revision: '1', day: 1 }], ['pending', undefined]]);
  });

  it('ranks a carried score by where it stood when it was earned, not by its lesson number', () => {
    // Revision 2: a carried completion at day 3 came first, an alpha review passed (at 1), then
    // day 1 scored alpha 0.2 at position 1. Revision 3 carries that day 1.
    const graded = { isReview: false, assessments: [{ step: 'application', concept: 'alpha', score: 0.2 }], completedLessons: 1 };
    const row = carryConceptScores('', { lesson: { day: 1 }, session: graded, grade: 'incorrect', revision: '2', now: 9 });
    expect(row).toContain('- [1,[["alpha",0.2]],"2",1,9]');
    const log = `${row.join('\n')}\n`;
    const v3 = { revision: '3', carryover: { from: '2', lessons: { 1: 1 } }, lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['beta'] }] };
    const passed = { alpha: { at: 1, passed: true, revision: '2' } };
    expect(buildStudentModel(log, v3, '', passed).concepts.shaky).toEqual(['alpha']);
    // A row from before positions were kept falls back to the lesson number.
    expect(parseConceptScoreRows('## Concept scores\n- [1,[["alpha",0.2]],"2"]\n')[0].position).toBeUndefined();
  });

  it('orders scores carried from two revisions by when they were earned, not by their positions', () => {
    // Revision 1 scored alpha 0.2 at position 4; revision 2, later, scored it 0.9 at position 1.
    const log = '## Concept scores\n- [5,[["alpha",0.2]],"1",4,100]\n- [2,[["alpha",0.9]],"2",1,200]\n';
    const v3 = { revision: '3', carryover: [{ from: '1', lessons: { 5: 1 } }, { from: '2', lessons: { 2: 2 } }],
      lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['alpha'], status: 'completed' }, { day: 3, concepts: ['beta'] }] };
    expect(buildStudentModel(log, v3).concepts).toMatchObject({ solid: ['alpha'], shaky: [] });
  });

  it('lets a retest from one revision outrank an older score carried from another', () => {
    // Revision 1 failed alpha; revision 2 passed a retest of it later; revision 3 carries revision 1's lesson.
    const log = '## Concept scores\n- [1,[["alpha",0.2]],"1",0,100]\n';
    const v3 = { revision: '3', carryover: { from: '1', lessons: { 1: 1 } }, lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['beta'] }] };
    const retested = { alpha: { at: 1, passed: true, revision: '2', time: 150 } };
    expect(buildStudentModel(log, v3, '', retested).concepts).toMatchObject({ solid: ['alpha'], shaky: [] });
    // Taken before that score was earned, it does not.
    expect(buildStudentModel(log, v3, '', { alpha: { ...retested.alpha, time: 50 } }).concepts.shaky).toEqual(['alpha']);
  });

  it('keeps a retest older than the grade its own lesson earned, once both are carried', () => {
    // Revision 2 day 1 opened with a missed retrieval of alpha, then graded alpha 0.9. Revision 3 carries that day.
    const session = { isReview: false, startedAt: 100, completedLessons: 1, assessments: [{ step: 'application', concept: 'alpha', score: 0.9 }] };
    const log = `${carryConceptScores('', { lesson: { day: 1 }, session, grade: 'correct', revision: '2', now: 200 }).join('\n')}\n`;
    const v2 = { revision: '2', lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 3, status: 'completed' }] };
    const retested = withRetest({}, { concept: 'alpha', passed: false }, v2, { openedThisLesson: true, startedAt: session.startedAt });
    expect(retested.alpha).toMatchObject({ time: 100, revision: '2' });
    const v3 = { revision: '3', carryover: { from: '2', lessons: { 1: 2 } }, lessons: [{ day: 1, concepts: ['beta'] }, { day: 2, concepts: ['alpha'], status: 'completed' }] };
    expect(buildStudentModel(log, v3, '', retested).concepts).toMatchObject({ solid: ['alpha'], shaky: [] });
  });

  it('writes when a retest was taken, and reads it back', () => {
    const retested = { alpha: { at: 1, passed: true, revision: '2', time: Date.parse('2026-12-15T22:54:47.000Z') } };
    const md = formatPracticeFeedback({ timestamp: 't', observations: [], directives: [], retested, model: { recentAccuracy: 0.5, trend: 'steady', difficulty: { level: 3, label: 'standard' }, engagement: 'steady', concepts: { shaky: [] } } }, 'Demo');
    expect(md).toContain('- alpha — passed after 1 lessons in revision 2 on 2026-12-15T22:54:47.000Z');
    expect(parseRetested(md)).toEqual(retested);
    expect(parseRetested('## Retested\n- alpha — passed after 1 lessons on 2026-12-15T22:54:47.000Z\n')).toEqual({ alpha: { at: 1, passed: true, time: retested.alpha.time } });
  });

  it('drops a confident error on a concept the rebuilt course no longer teaches', () => {
    const log = '## Confidence ratings\n- 5/5 scored 0.1 on ["alpha"]\n';
    const v1 = { lessons: [{ day: 1, concepts: ['alpha'], status: 'completed' }, { day: 2, concepts: ['beta'] }] };
    const gammaOnly = { revision: '2', lessons: [{ day: 1, concepts: ['gamma'] }] };
    expect(buildStudentModel(log, v1).confidentlyWrong).toEqual(['alpha']);
    expect(buildStudentModel(log, gammaOnly).confidentlyWrong).toEqual([]);
    expect(evaluatePractice(log, gammaOnly, '').directives.filter((d) => d.type === 'REVISIT')).toEqual([]);
    // A rebuilt course whose lessons list no concepts teaches none of them either.
    const bare = { revision: '2', lessons: [{ day: 1, concepts: [] }] };
    expect(evaluatePractice(log, bare, '').directives.filter((d) => d.type === 'REVISIT')).toEqual([]);
    expect(buildStudentModel(log, null).confidentlyWrong).toEqual(['alpha']);
  });

  it('names the revision a retest was taken in, and reads it back', () => {
    const retested = withRetest({ beta: { at: 4, passed: false } }, { concept: 'alpha', passed: true }, v2);
    expect(retested).toEqual({ beta: { at: 4, passed: false }, alpha: { at: 1, passed: true, revision: '2' } });
    const md = formatPracticeFeedback({ timestamp: 't', observations: [], directives: [], retested, model: { recentAccuracy: 0.5, trend: 'steady', difficulty: { level: 3, label: 'standard' }, engagement: 'steady', concepts: { shaky: [] } } }, 'Demo');
    expect(md).toContain('- beta — missed after 4 lessons\n');
    expect(md).toContain('- alpha — passed after 1 lessons in revision 2');
    expect(parseRetested(md)).toEqual(retested);
    expect(parseRetested(feedback(['- alpha — passed after 1 lessons in revision ../x']))).toEqual({});
  });

  it('files a retest under the session\'s revision when the course moved on before it was filed', () => {
    // Revision 1's lesson finished while the course became revision 2, with nothing completed yet.
    const now = { revision: '2', lessons: [{ day: 1, status: 'pending' }] };
    expect(withRetest({}, { concept: 'alpha', passed: true }, now, { openedThisLesson: true, revision: '1' }))
      .toEqual({ alpha: { at: 0, passed: true } });
    // The session's own count from its start keeps its rank, should the course be rolled back.
    expect(withRetest({}, { concept: 'alpha', passed: true }, now, { openedThisLesson: true, revision: '1', completedBefore: 3 }))
      .toEqual({ alpha: { at: 3, passed: true } });
    const rolledBack = { lessons: [1, 2, 3].map((day) => ({ day, status: 'completed' })) };
    const low = '## Concept scores\n- [2,[["alpha",0.2]]]\n';
    expect(buildStudentModel(low, rolledBack, '', { alpha: { at: 3, passed: true } }).concepts.solid).toEqual(['alpha']);
    expect(withRetest({}, { concept: 'alpha', passed: true }, v2, { openedThisLesson: true, revision: '2' }))
      .toEqual({ alpha: { at: 0, passed: true, revision: '2' } });
  });

  it('lets a rebuilt course\'s low grade outrank the old revision\'s retest pass', async () => {
    ship({ ...NEW, lessons: NEW.lessons.map((l, i) => (i === 0 ? { ...l, concepts: ['alpha'] } : l)) });
    state.writeDomainFile('demo', 'practice-feedback.md', feedback(['- alpha — passed after 6 lessons']));
    adapter.generate.mockImplementation(async (system) => (system.includes('## Current Step:')
      ? { text: '<assessment>{"understanding":"none","score":0.2}</assessment>\nNot quite.' }
      : { text: JSON.stringify(PLAN) }));
    await finishLesson();
    const md = state.readDomainFile('demo', 'practice-feedback.md');
    expect(md).toMatch(/^- Shaky: .*alpha/m);
    const model = buildStudentModel(state.readDomainFile('demo', 'learning.md'), state.readCurriculum('demo'), '', parseRetested(md));
    expect(model.concepts.shaky).toContain('alpha');
    expect(model.concepts.solid).not.toContain('alpha');
  });
});

describe('BLOCK review counters', () => {
  const block = '## Directives\n- **BLOCK** [critical]: alpha\n';
  const spent = (reviews) => state.writeKV('web_lesson:demo', JSON.stringify({ turnVersion: 'v', reviews }));

  it('counts a saved counter only for the revision it was kept under', async () => {
    state.writeDomainFile('demo', 'practice-feedback.md', block);
    // Revision 1 spent both reviews on lesson 1, in a counter saved before revisions existed.
    spent({ concept: 'alpha', day: 1, count: 2 });
    expect((await lessonTurn(ctx, { topicSlug: 'demo' })).body.note).toMatch(/move on/);
    // Rebuilt, revision 2's lesson 1 is another lesson: its BLOCK gets its own reviews.
    ship(NEW);
    state.writeDomainFile('demo', 'practice-feedback.md', `Revision: 2\n${block}`);
    spent({ concept: 'alpha', day: 1, count: 2 });
    const { body } = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(body.lesson.review).toBe(true);
    expect(JSON.parse(state.readKV('web_lesson:demo')).reviews).toEqual({ concept: 'alpha', day: 1, count: 1, revision: '2' });
    // And revision 2's own spent counter still holds.
    spent({ concept: 'alpha', day: 1, count: 2, revision: '2' });
    expect((await lessonTurn(ctx, { topicSlug: 'demo' })).body.note).toMatch(/move on/);
  });

  it('works directives saved under another revision out again for the course served', async () => {
    // Revision 1 left a BLOCK on alpha; revision 2 starts clean, with no grade to block on.
    state.writeDomainFile('demo', 'practice-feedback.md', block);
    ship(NEW);
    const { body } = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(body.lesson).toMatchObject({ title: 'New lesson 1' });
    expect(body.lesson.review).toBeUndefined();
    expect(body.note).toBeUndefined();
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
