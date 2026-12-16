import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { accountHandler } from '../api/account.js';
import { addTopic } from '../lib/core/topic-service.js';
import { decommissionStudent, provisionStudent } from '../lib/core/students.js';
import { readLearningReport } from '../lib/core/learning-report.js';
import { LEARNING_IDLE_MS, learningEvent } from '../lib/core/learning-events.js';

let root, store, state, ctx;
const topicSlug = 'demo';
const plan = {
  goal: 'Explain alpha',
  diagnostic: 'How does alpha work?',
  diagnosticOptions: ['Alpha first', 'Beta first'],
  followUp: 'Can you give an example?',
  application: 'Apply the idea.',
  commonMisconceptions: [{ theyProbablyThink: 'Confuses alpha with beta' }],
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-learning-events-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', root);
  vi.stubEnv('OPENTUTOR_PASSWORD', 'test-password');
  store = new TutorStore(root);
  state = store.forStudent('alice');
  state.writeCurriculum(topicSlug, { topic: 'Demo', lessons: [{ day: 1, title: 'Alpha', concepts: ['alpha'], type: 'practice' }] });
  ctx = { state, skills: new Map(), getAdapter: async () => ({
    generate: async (system) => ({ text: system.includes('## Current Step:')
      ? '<assessment>{"score":0.8,"misconception":"Confuses alpha with beta"}</assessment>Private tutor reply'
      : JSON.stringify(plan) }),
  }) };
});

afterEach(() => {
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const turn = (body = {}) => lessonTurn(ctx, { topicSlug, ...body });
const events = () => store.db.prepare('SELECT user_id, event, data FROM learning_events ORDER BY rowid')
  .all().map((r) => ({ ...r, data: JSON.parse(r.data) }));

it('records topic activation and lesson turns once, with no transcript text', async () => {
  await addTopic(ctx, { topic: 'demo', bySlug: true });
  await addTopic(ctx, { topic: 'demo', bySlug: true });
  const opened = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(opened);
  const start = (await turn()).body;
  expect((await turn()).body.resumed).toBe(true);
  clock.mockReturnValue(opened + 6000);
  const { body: hint } = await turn({ lessonId: start.lessonId, step: 0, hint: true });
  const choice = { lessonId: start.lessonId, step: 0, answer: 'Alpha first', choice: hint.options.indexOf('Alpha first'), grade: 0, userId: 'bob' };
  const answers = await Promise.all([turn(choice), turn(choice)]);
  expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  await turn({ answer: 'Alpha first', step: 1, lessonId: start.lessonId });
  const last = { answer: 'another private answer', step: 2, lessonId: start.lessonId };
  expect((await turn(last)).body.done).toBe(true);
  expect((await turn(last)).status).toBe(400);
  const rows = events();
  expect(rows.map(({ event }) => event)).toEqual([
    'topic_added', 'lesson_started', 'step_answered', 'step_answered', 'step_answered',
    'lesson_completed', 'topic_finished',
  ]);
  expect(rows.every(({ user_id }) => user_id === 'alice')).toBe(true);
  expect(rows[1].data).toMatchObject({ topic: topicSlug, lesson_id: 1, type: 'mini-lesson', review: false });
  expect(rows[1].data).not.toHaveProperty('mode');
  expect(rows[2].data).toMatchObject({
    step: 'diagnostic', grade: 0.8, misconception: 'Confuses alpha with beta',
    answered_by: 'button', assisted: true, seconds_since_question: 6,
  });
  expect(rows[3].data.answered_by).toBe('typed');
  expect(rows[5].data).toMatchObject({ steps_done: 3, total_seconds: expect.any(Number) });
  expect(JSON.stringify(rows)).not.toMatch(/private student answer|Private tutor reply|another private answer/i);
});

it('finishes a lesson without waiting for a second curriculum read', async () => {
  const { lessonId } = (await turn()).body;
  await turn({ answer: 'Alpha', lessonId, step: 0 });
  await turn({ answer: 'Alpha', lessonId, step: 1 });

  const readCurriculum = state.readCurriculum.bind(state);
  vi.spyOn(state, 'readCurriculum')
    // #336: the turn's revision check, then completeLesson's read; the reads after the save never answer.
    .mockImplementationOnce(readCurriculum)
    .mockImplementationOnce(readCurriculum)
    .mockImplementation(() => new Promise(() => {}));

  const result = await Promise.race([
    turn({ answer: 'Alpha', lessonId, step: 2 }),
    new Promise((resolve) => setImmediate(() => resolve('Final turn is still pending'))),
  ]);
  expect(JSON.parse(state.readKV(`web_lesson:${topicSlug}`))).toEqual({ turnVersion: expect.any(String) });
  expect(readCurriculum(topicSlug).lessons[0].status).toBe('completed');
  expect(result).toMatchObject({ status: 200, body: { done: true } });
  expect(events().map(({ event }) => event).slice(-3)).toEqual([
    'step_answered', 'lesson_completed', 'topic_finished',
  ]);
});

it('does not count a failed lesson save as a completion', async () => {
  const { lessonId, totalSteps } = (await turn()).body;
  for (let step = 0; step < totalSteps - 1; step++) await turn({ answer: 'Alpha', lessonId, step });
  const before = events();
  vi.spyOn(state, 'markLessonComplete').mockRejectedValueOnce(new Error('completion write failed'));

  const answer = { answer: 'Alpha', lessonId, step: totalSteps - 1 };
  const result = await turn(answer);
  expect(result).toMatchObject({ status: 200, body: { done: true, warning: expect.stringContaining('could not be saved') } });
  expect((await turn({ ...answer, recover: true })).body).toEqual({ ...result.body, recovery: 'finished', matched: true });
  expect(state.getNextLesson(topicSlug).day).toBe(1);
  expect((await readLearningReport(store)).funnel).toMatchObject({ started: 1, completed: 0 });
  expect(events()).toEqual(before);
});

it('counts a persisted completion when writing the learning log fails', async () => {
  const { lessonId, totalSteps } = (await turn()).body;
  for (let step = 0; step < totalSteps - 1; step++) await turn({ answer: 'Alpha', lessonId, step });
  vi.spyOn(state, 'writeDomainFile').mockRejectedValueOnce(new Error('learning log write failed'));

  const answer = { answer: 'Alpha', lessonId, step: totalSteps - 1 };
  const result = await turn(answer);
  expect(result).toMatchObject({ status: 200, body: { done: true, warning: expect.stringContaining('could not be saved') } });
  expect((await turn({ ...answer, recover: true })).body).toEqual({ ...result.body, recovery: 'finished', matched: true });
  expect(state.readCurriculum(topicSlug).lessons[0].status).toBe('completed');
  expect((await readLearningReport(store, Date.now() + LEARNING_IDLE_MS + 1000)).funnel)
    .toMatchObject({ started: 1, completed: 1, abandoned: 0 });
  expect(events().map(({ event }) => event).slice(-2)).toEqual(['step_answered', 'lesson_completed']);
});

it('completes one attempt and reports no abandonment after overlapping starts', async () => {
  const starts = await Promise.all([turn(), turn()]);
  expect(starts.map(({ status }) => status)).toEqual([200, 200]);
  const { lessonId, totalSteps } = (await turn()).body;
  for (let step = 0; step < totalSteps; step++) {
    const result = await turn({ answer: 'Alpha', lessonId, step });
    expect(result).toMatchObject({ status: 200, body: { done: step === totalSteps - 1 } });
  }

  const report = await readLearningReport(store, Date.now() + LEARNING_IDLE_MS + 1000);
  expect(report.funnel).toMatchObject({ started: 1, completed: 1, abandoned: 0 });
  expect(starts.map(({ body }) => body.lessonId)).toEqual([lessonId, lessonId]);
});

it('cannot publish a delayed opener after the winning attempt has completed', async () => {
  const planning = Promise.withResolvers();
  const release = Promise.withResolvers();
  const slow = lessonTurn({ ...ctx, getAdapter: async () => ({
    generate: async () => {
      planning.resolve();
      await release.promise;
      return { text: JSON.stringify(plan) };
    },
  }) }, { topicSlug });
  await planning.promise;

  try {
    const { lessonId, totalSteps } = (await turn()).body;
    for (let step = 0; step < totalSteps; step++) await turn({ answer: 'Alpha', lessonId, step });
    expect(events().some(({ event }) => event === 'topic_finished')).toBe(true);
  } finally {
    release.resolve();
  }

  expect((await slow).status).toBe(409);
  expect((await turn()).body.done).toBe(true);
  expect(events().filter(({ event }) => event === 'lesson_started')).toHaveLength(1);
});

async function skipRest(start, answer = 'skip') {
  let result = { status: 200, body: start };
  for (let step = start.step; step < start.totalSteps; step++) {
    result = await turn({ answer, lessonId: start.lessonId, step });
    if (result.status !== 200 || result.body.done) break;
  }
  return result;
}

it.each(['skip', 'move on'])('records "%s" as a skip and finishes the course (#291, #299)', async (answer) => {
  const start = (await turn()).body;
  const request = { answer, lessonId: start.lessonId, step: 0 };
  const results = await Promise.all([turn(request), turn(request)]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  const next = results.find(({ status }) => status === 200).body;
  expect(next).toMatchObject({ done: false, step: 1, lessonId: start.lessonId });
  expect((await skipRest(next, answer)).body).toMatchObject({
    done: true, skipped: true, lessonId: start.lessonId, message: 'You reached the end of the course.',
  });
  const rows = events();
  expect(rows.map(({ event }) => event)).toEqual(['lesson_started', 'lesson_skipped', 'topic_finished']);
  expect(rows[1].data).toMatchObject({ attempt_id: start.lessonId, steps_done: 0 });
  expect(state.getNextLesson(topicSlug)).toBeNull();
  expect((await readLearningReport(store, Date.now() + LEARNING_IDLE_MS)).funnel)
    .toMatchObject({ started: 1, completed: 0, skipped: 1, abandoned: 0 });
});

it('does not report a skip when its completion write fails', async () => {
  const start = (await turn()).body;
  vi.spyOn(state, 'markLessonComplete').mockRejectedValueOnce(new Error('completion write failed'));
  expect(await skipRest(start)).toMatchObject({
    status: 200, body: { done: true, warning: expect.stringContaining('could not be saved') },
  });
  expect(events().map(({ event }) => event)).toEqual(['lesson_started']);
  expect(state.getNextLesson(topicSlug).day).toBe(1);
});

it('records a skipped BLOCK review and keeps its review requirement', async () => {
  state.writeCurriculum(topicSlug, {
    topic: 'Demo',
    lessons: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, title: `Lesson ${i + 1}`, concepts: [i ? `concept ${i + 1}` : 'alpha'] })),
  });
  for (let day = 1; day < 7; day++) state.markLessonComplete(topicSlug, day, day === 1 ? 'incorrect' : 'correct');
  state.writeDomainFile(topicSlug, 'learning.md', '## Concept scores\n- [1,[["alpha",0.2]]]');
  state.writeDomainFile(topicSlug, 'practice-feedback.md', '## Directives\n- **BLOCK** [critical]: alpha\n');
  const start = (await turn()).body;
  expect(start.lesson.review).toBe(true);
  expect(await skipRest(start)).toMatchObject({ status: 200, body: { done: true } });
  expect(events().map(({ event }) => event)).toEqual(['lesson_started', 'lesson_skipped']);
  expect(state.getNextLesson(topicSlug).day).toBe(7);
  expect((await turn()).body.lesson.review).toBe(true);
  expect(JSON.parse(state.readKV(`web_lesson:${topicSlug}`)).reviews.count).toBe(2);
});

it('continues an idle lesson and infers abandonment only in the report (#299)', async () => {
  const opened = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(opened);
  const start = (await turn()).body;
  clock.mockReturnValue(opened + LEARNING_IDLE_MS);
  const report = await readLearningReport(store);
  expect(report.funnel).toMatchObject({ started: 1, abandoned: 1 });
  const { status, body } = await turn({ answer: 'Alpha first', lessonId: start.lessonId, step: 0 });
  expect(status).toBe(200);
  expect(body).toMatchObject({ step: 1, done: false, lessonId: start.lessonId });
  expect((await turn()).body).toMatchObject({ step: 1, lessonId: start.lessonId, resumed: true });
  expect((await readLearningReport(store)).funnel).toMatchObject({ started: 1, abandoned: 0 });
  expect(events().map(({ event }) => event)).toEqual(['lesson_started', 'step_answered']);
});

it('resumes an unanswered lesson after the inactivity cutoff (#299)', async () => {
  const opened = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(opened);
  const start = (await turn()).body;
  clock.mockReturnValue(opened + LEARNING_IDLE_MS);
  expect((await turn()).body).toMatchObject({ lessonId: start.lessonId, step: 0, resumed: true });
  expect(events().map(({ event }) => event)).toEqual(['lesson_started']);
});

it('records a review result for the concept that was tested', async () => {
  state.writeDomainFile(topicSlug, 'practice-feedback.md', '## Directives\n- **BLOCK** [critical]: Alpha\n');
  const start = (await turn()).body;
  expect(start.lesson.review).toBe(true);
  let body = start;
  while (!body.done) ({ body } = await turn({ answer: 'Alpha', lessonId: start.lessonId, step: body.step }));
  expect(events().find(({ event }) => event === 'review_done')?.data).toMatchObject({ concept: 'Alpha', result: 'passed' });
});

it('records topic completion only after the last lesson’s BLOCK review is settled', async () => {
  state.writeCurriculum(topicSlug, {
    topic: 'Demo',
    lessons: Array.from({ length: 6 }, (_, i) => ({ day: i + 1, title: `Lesson ${i + 1}`, concepts: [i ? `concept ${i + 1}` : 'alpha'] })),
  });
  for (let day = 1; day < 6; day++) state.markLessonComplete(topicSlug, day, day === 1 ? 'incorrect' : 'correct');
  state.writeDomainFile(topicSlug, 'learning.md', '## Concept scores\n- [1,[["alpha",0.2]]]');

  async function finish({ lessonId, totalSteps }) {
    let result;
    for (let step = 0; step < totalSteps; step++) {
      result = await turn({ answer: 'My explanation', lessonId, step });
      expect(result).toMatchObject({ status: 200, body: { done: step === totalSteps - 1 } });
    }
    return result.body;
  }

  const lastLesson = (await turn()).body;
  expect(lastLesson.lesson).toMatchObject({ day: 6, title: 'Lesson 6' });
  expect(await finish(lastLesson)).not.toHaveProperty('message');
  const review = (await turn()).body;
  expect(review.lesson).toMatchObject({ day: 6, review: true, concepts: ['alpha'] });
  expect(events().filter(({ event }) => event === 'topic_finished')).toEqual([]);

  expect(await finish(review)).toMatchObject({ message: 'All lessons completed!' });
  expect(events().filter(({ event }) => event === 'topic_finished')).toEqual([
    { user_id: 'alice', event: 'topic_finished', data: { topic: topicSlug } },
  ]);
  expect(events().slice(-2).map(({ event }) => event)).toEqual(['review_done', 'topic_finished']);
});

it('omits unnamed misconceptions and reads delivery metadata when available', async () => {
  state.writeCurriculum(topicSlug, { topic: 'Demo', lessons: [{ day: 1, title: 'Alpha', mode: 'deep' }] });
  const start = (await turn()).body;
  ctx.getAdapter = async () => ({
    generate: async () => ({ text: '<assessment>{"score":0.25,"misconception":"private student answer"}</assessment>Noted' }),
  });
  await turn({ answer: 'private student answer', lessonId: start.lessonId, step: 0 });
  expect(events()[0].data).toMatchObject({ mode: 'deep' });
  expect(events()[0].data.type).toBe('mini-lesson');
  expect(events()[1].data).not.toHaveProperty('misconception');
  expect(JSON.stringify(events())).not.toContain('private student answer');
});

it('records successful web sign-ins, and only one first session of the day', async () => {
  const account = accountHandler({ getStore: async () => store });
  const login = async (credential) => {
    const res = {
      headers: {}, setHeader(key, value) { this.headers[key] = value; },
      getHeader(key) { return this.headers[key]; },
      status(code) { this.code = code; return this; }, json() { return this.code; },
    };
    return account({ method: 'POST', headers: { host: 'localhost', origin: 'http://localhost' },
      body: { action: 'legacy', credential } }, res);
  };
  expect(await login('incorrect')).toBe(401);
  expect(await Promise.all([login('test-password'), login('test-password')])).toEqual([200, 200]);
  expect(events().filter(({ event }) => event === 'session_started').map(({ data }) => data.first_of_day).sort()).toEqual([false, true]);
  expect(events().every(({ data }) => data.surface === 'web')).toBe(true);
});

it('scopes event reads, and decommissioning erases only the deleted student’s events', async () => {
  await provisionStudent(store, 'alice');
  await turn();
  const bob = store.forStudent('bob');
  bob.writeCurriculum(topicSlug, { topic: 'Demo', lessons: [{ day: 1, title: 'Alpha' }] });
  await lessonTurn({ ...ctx, state: bob }, { topicSlug });
  expect(state.readLearningEvents()).toHaveLength(1);
  expect(bob.readLearningEvents()).toHaveLength(1);
  await decommissionStudent(store, 'alice');
  // A request that had already selected Alice's store cannot append after her erasure.
  expect(state.recordLearningEvents([learningEvent('lesson_started', 'late', {})])).toBe(false);
  expect(state.readLearningEvents()).toEqual([]);
  expect(events().map(({ user_id }) => user_id)).toEqual(['bob']);
  await provisionStudent(store, 'alice');
  expect(state.recordLearningEvents([learningEvent('lesson_started', 'new-account', {})])).toBe(true);
});

it('keeps lessons working when the learning event table is unavailable', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  store.db.exec('DROP TABLE IF EXISTS learning_events');
  const start = (await turn()).body;
  expect(start.step).toBe(0);
  expect((await turn({ answer: 'Alpha', lessonId: start.lessonId, step: 0 })).body.step).toBe(1);
  expect((await turn()).body.resumed).toBe(true);
  expect(log.mock.calls).toEqual([
    ['[learning-events] Could not record learning events.'],
    ['[learning-events] Could not record learning events.'],
  ]);
});

it('reports only aggregate learning activity, including idle attempts and complete return cohorts', async () => {
  const on = (day) => Date.parse(`2026-11-${String(day).padStart(2, '0')}T00:00:00Z`);
  const session = (day) => learningEvent('session_started', `session:${day}`, { first_of_day: true, surface: 'web' }, on(day));
  const lesson = (event, attempt, suffix, data = {}) =>
    learningEvent(event, `${attempt}:${suffix}`, { topic: topicSlug, attempt_id: attempt, ...data }, on(1));
  state.recordLearningEvents([
    session(1), session(2), session(8),
    lesson('lesson_started', 'attempt-a', 'start'),
    lesson('step_answered', 'attempt-a', 'step', { step: 'diagnostic', grade: 0.8, answered_by: 'button' }),
    lesson('lesson_completed', 'attempt-a', 'end'),
  ]);
  store.forStudent('bob').recordLearningEvents([
    session(1), lesson('lesson_started', 'attempt-b', 'start'),
  ]);
  await expect(readLearningReport(store, on(10))).resolves.toMatchObject({
    funnel: { started: 2, steps: { diagnostic: 1 }, completed: 1, skipped: 0, abandoned: 1 },
    answers: { button: 1, typed: 0 },
    topics: [{ topic: topicSlug, started: 2, abandoned: 1 }],
    retention: [{ days: 1, eligible: 2, returned: 1 }, { days: 7, eligible: 2, returned: 1 }],
  });
  expect((await readLearningReport(store, on(10))).recall).toEqual(
    ['1', '2–6', '7–13', '14–29', '30+'].map((delay) => ({ delay, checks: 0, recalled: 0, rate: null })),
  );
  await expect(readLearningReport(state, on(10))).rejects.toThrow('root store');
});

it('records cross-course recall once without lowering the new lesson grade (#214)', async () => {
  vi.setSystemTime(new Date('2026-11-23T12:00:00Z'));
  state.writeCurriculum('earlier', { lessons: [
    { day: 1, title: 'Beta', concepts: ['beta'] },
    { day: 2, title: 'Beta again', concepts: ['Beta'] },
    { day: 3, title: 'Skipped beta', concepts: ['beta'] },
  ] });
  state.markLessonComplete('earlier', 1, 'correct');
  vi.setSystemTime(new Date('2026-11-25T12:00:00Z'));
  state.markLessonComplete('earlier', 2, 'correct');
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
  state.markLessonComplete('earlier', 3, 'skipped');
  vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));
  ctx.getAdapter = async () => ({
    generate: async (system) => ({ text: system.includes('## Current Step:')
      ? `<assessment>{"score":${system.includes('## Current Step: retrieval') && !system.includes('score is below 0.7') ? 0 : 0.8}}</assessment>Private feedback`
      : JSON.stringify(plan) }),
  });
  try {
    const { lessonId, totalSteps, reply } = (await turn()).body;
    expect(reply).toContain('what is beta');
    const recall = { lessonId, step: 0, answer: 'Private recall answer' };
    const results = await Promise.all([turn(recall), turn(recall)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { revision } = results.find(({ status }) => status === 200).body;
    expect(await turn({ ...recall, revision, answer: 'Improved retrieval answer' })).toMatchObject({ body: { step: 1 } });
    for (let step = 1; step < totalSteps; step++) await turn({ lessonId, step, answer: 'Private lesson answer' });
    const curriculum = state.readCurriculum(topicSlug);
    const scores = JSON.parse(state.readKV('learner_record')).observations[0];
    expect({
      grade: curriculum.lessons[0].engagement,
      average: scores.score,
      recall: state.readLearningEvents().filter(({ event }) => event === 'recall_checked').map(({ data }) => data),
    }).toEqual({
      grade: 'correct',
      average: expect.closeTo(0.8),
      recall: [{ topic: 'earlier', concept: 'beta', days_since_taught: 7, grade: 0, surface: 'web', source: 'retrieval' }],
    });
    expect(state.readDomainFile(topicSlug, 'learning.md')).toContain('**Last 5:** ✓');
  } finally {
    vi.useRealTimers();
  }
});

it('reports recall by delay with sample counts and empty buckets (#214)', async () => {
  const fixtures = [[0, 1], [1, 0.7], [2, 1], [6, 0.69], [7, 0], [13, 1],
    [14, 0.4], [29, null], [30, 0.8], [60, 0], [null, 1]];
  for (const [i, [days_since_taught, grade]] of fixtures.entries()) {
    const student = i % 2 ? state : store.forStudent('bob');
    student.recordLearningEvents([learningEvent('recall_checked', `recall:${i}`, {
      topic: topicSlug, concept: 'alpha', days_since_taught, grade,
    })]);
  }
  expect((await readLearningReport(store)).recall).toEqual([
    { delay: '1', checks: 1, recalled: 1, rate: 1 },
    { delay: '2–6', checks: 2, recalled: 1, rate: 0.5 },
    { delay: '7–13', checks: 2, recalled: 1, rate: 0.5 },
    { delay: '14–29', checks: 1, recalled: 0, rate: 0 },
    { delay: '30+', checks: 2, recalled: 1, rate: 0.5 },
  ]);
});
