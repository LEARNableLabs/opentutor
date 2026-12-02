import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { lessonTurn } from '../api/lesson.js';
import { TutorStore } from '../lib/core/store.js';
import { conceptKey, registerConcepts } from '../lib/core/spaced-repetition.js';
import { describeLearner, readLearnerRecord } from '../lib/core/learner-record.js';
import { tmpRoot } from './helpers/tmp.js';

const plan = {
  goal: 'Explain celestial timekeeping',
  retrieval: 'What is celestial timekeeping?',
  diagnostic: 'What is a shadow clock?',
  followUp: 'Calculate the shadow angle.',
  application: 'How would you apply it?',
  retrievalOptions: ['Telling time from the sky', 'Counting sand grains', "I'm not sure"],
  commonMisconceptions: [{ theyProbablyThink: 'Timekeeping needs sand' }],
  answerKeys: { retrieval: { correctIndex: 0, misconceptions: { 1: 0 } } },
};
const clue = 'Think about what moves across the sky each day.';
let state, generate, ctx;

beforeEach(() => {
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  const root = tmpRoot('ot-retry-');
  const dir = path.join(root, 'skills/tutor/domains/demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
    topic: 'Demo', lessons: [{ lesson: 1, title: 'Shadow clocks', status: 'pending', concepts: ['shadow clocks'] }],
  }));
  state = new TutorStore(root);
  generate = vi.fn(async (system, _messages, options) => {
    let text;
    if (system.includes('## Lesson Planner')) text = JSON.stringify(plan);
    else if (system.startsWith('Give one short Socratic hint')) text = clue;
    else text = '<assessment>{"score":0.8}</assessment>Good.';
    options?.onToken?.(text);
    return { text };
  });
  ctx = { state, skills: new Map(), getAdapter: async () => ({ generate }) };
});

afterEach(() => {
  state.close();
  vi.unstubAllEnvs();
});

const turn = (previous = {}, input = {}, options) => lessonTurn(ctx, {
  topicSlug: 'demo', lessonId: previous.lessonId, step: previous.step,
  revision: previous.revision, ...input,
}, options);
const respond = (score) => generate.mockImplementationOnce(async (_system, _messages, options) => {
  const text = `<assessment>${JSON.stringify({ score, clue })}</assessment>Calculate the shadow angle.`;
  options?.onToken?.(text);
  return { text };
});

it.each([['The Moon never moves.', 0.2], ["I don't know, plain words please", 0.9]])(
  'retries the visible question after %s, even when the tutor tries to move on', async (answer, score) => {
    const { body: open } = await turn();
    const onToken = vi.fn();
    respond(score);
    const { body: retry } = await turn(open, { answer }, { onToken });
    expect(retry).toMatchObject({ step: open.step, totalSteps: open.totalSteps, revision: expect.any(String), done: false });
    expect(retry.reply).toContain(plan.retrieval);
    expect(retry.reply).toContain(clue);
    expect(retry.reply).not.toContain('Calculate');
    expect(onToken).not.toHaveBeenCalled();
    expect(retry.options).toContain(plan.retrievalOptions[0]);
    expect((await turn(open, { answer })).status).toBe(409);
    expect((await turn(open, { recover: true, answer })).body).toMatchObject({ matched: true, recovery: 'advanced', revision: retry.revision });
    expect((await turn()).body).toMatchObject({ resumed: true, reply: retry.reply, revision: retry.revision });
    respond(0.6);
    const { body: second } = await turn(retry, { answer: 'The Moon?' });
    expect(second).toMatchObject({ step: open.step, done: false });
    expect(second.revision).not.toBe(retry.revision);
    expect((await turn(second, { answer: 'Look at the Sun as it moves.' })).body.step).toBe(open.step + 1);
  },
);

it('gates taps by question, and asks for a plain hint at or below the visible question’s level', async () => {
  const { body: open } = await turn();
  expect(open.options).toBeUndefined();
  expect((await turn(open, { choice: 0, answer: plan.retrievalOptions[0] })).status).toBe(400);
  expect(generate).toHaveBeenCalledTimes(1);
  const { body: hint } = await turn(open, { hint: true });
  expect(hint).toMatchObject({ hint: clue, options: expect.arrayContaining(plan.retrievalOptions) });
  expect(generate.mock.lastCall[0]).toContain('at or below');
  expect(generate.mock.lastCall[1][0].content).toContain(plan.retrieval);
  expect((await turn()).body.options).toEqual(hint.options);
  const { body: next } = await turn(open, { choice: hint.options.indexOf(plan.retrievalOptions[0]), answer: plan.retrievalOptions[0] });
  expect(next.step).toBe(1);
  expect(next.options).toBeUndefined();
});

it.each([true, false])('records assisted retrieval without recall credit (tap: %s)', async (tap) => {
  state.writeDomainFile('demo', 'practice-feedback.md', '# Practice Feedback\n\n## Directives\n- **REVISIT** [high]: celestial timekeeping — test recall\n');
  const { body: open } = await turn();
  await turn(open, { hint: true });
  const options = (await turn()).body.options;
  const answer = tap ? plan.retrievalOptions[0] : 'The Sun tells you the time.';
  let { body } = await turn(open, { answer, ...(tap && { choice: options.indexOf(answer) }) });
  expect(JSON.parse(state.readKV('web_lesson:demo')).assessments[0]).toMatchObject({ assisted: true, step: 'retrieval' });
  for (let i = 0; i < 6 && !body.done; i++) ({ body } = await turn(body, { answer: 'An independent answer' }));
  expect(body.done).toBe(true);
  expect(state.readProgress().spaced_repetition[conceptKey('demo', 'celestial timekeeping')]).toBeUndefined();
  const record = await readLearnerRecord(state);
  expect(record.observations[0].steps).toContainEqual({ step: 'retrieval', score: tap ? 1 : 0.8, assisted: true });
  expect(describeLearner(record).findings.find(({ key }) => key === 'questions')?.lines || []).not.toContainEqual(expect.stringMatching(/retrieval/i));
});

it('keeps a scheduled review due when its opening recall was assisted', async () => {
  const concept = 'celestial timekeeping';
  const key = conceptKey('demo', concept);
  state.updateProgress((p) => { p.spaced_repetition = registerConcepts({}, 'demo', [concept], '2020-01-01'); });
  const before = state.readProgress().spaced_repetition[key];
  let { body } = await turn({}, { review: true });
  expect(body.lesson.review).toBe(true);
  expect((await turn(body, { hint: true })).status).toBe(200);
  for (let i = 0; i < 6 && !body.done; i++) ({ body } = await turn(body, { answer: 'Time from the sky' }));
  expect(body.done).toBe(true);
  expect(state.readProgress().spaced_repetition[key]).toEqual(before);
  expect(state.readDomainFile('demo', 'practice-feedback.md')).not.toContain('— missed after');
});

it('guides correction with a specific reason and an immediate retry', async () => {
  const { body: open } = await turn();
  await turn(open, { answer: 'Sand.' });
  expect(generate.mock.lastCall[0]).toContain('Name the specific error');
  const guide = fs.readFileSync('skills/tutor/references/lesson-delivery.md', 'utf8');
  expect(guide).toContain('retry the same question');
});
