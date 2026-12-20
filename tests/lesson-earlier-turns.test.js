import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { TutorStore } from '../lib/core/store.js';
import { withoutTrailingQuestions } from '../lib/core/assessment.js';
import { tmpRoot } from './helpers/tmp.js';

// #616: a reload restores Earlier turns. #617: one question per answer box.
const plan = {
  goal: 'Explain celestial timekeeping',
  retrieval: 'What is celestial timekeeping?',
  diagnostic: 'What is a shadow clock?',
  followUp: 'Calculate the shadow angle.',
  application: 'How would you apply it?',
};
let state, generate, ctx;

beforeEach(() => {
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  const root = tmpRoot('ot-earlier-');
  const dir = path.join(root, 'skills/tutor/domains/demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
    topic: 'Demo', lessons: [{ lesson: 1, title: 'Shadow clocks', status: 'pending', concepts: ['shadow clocks'] }],
  }));
  state = new TutorStore(root);
  generate = vi.fn(async (system) => {
    if (system.includes('## Lesson Planner')) return { text: JSON.stringify(plan) };
    if (system.startsWith('Give one short Socratic hint')) return { text: 'The sky has something that moves each day.' };
    return { text: '<assessment>{"score":0.8}</assessment>Good.' };
  });
  ctx = { state, skills: new Map(), getAdapter: async () => ({ generate }) };
});

afterEach(() => {
  state.close();
  vi.unstubAllEnvs();
});

const turn = (previous = {}, input = {}) => lessonTurn(ctx, {
  topicSlug: 'demo', lessonId: previous.lessonId, step: previous.step, revision: previous.revision, ...input,
});
const tutor = (text) => generate.mockResolvedValueOnce({ text });
const saved = () => JSON.parse(state.readKV('web_lesson:demo'));

it('restores the earlier turns of an advanced lesson on reload, oldest first (#616)', async () => {
  const { body: open } = await turn();
  expect(open.earlier).toBeUndefined();
  expect((await turn()).body.earlier).toBeUndefined(); // nothing answered yet
  tutor('<assessment>{"score":0.9}</assessment>Right, the sky keeps time.\n\nWhat is a shadow clock?');
  const { body: second } = await turn(open, { answer: 'Telling time from the sky' });
  expect(second.step).toBe(open.step + 1);

  const { body: resumed } = await turn();
  expect(resumed).toMatchObject({ resumed: true, reply: second.reply, step: second.step });
  expect(resumed.earlier).toEqual([
    { role: 'tutor', text: open.reply },
    { role: 'student', text: 'Telling time from the sky' },
  ]);
  expect(JSON.stringify(resumed.earlier)).not.toContain('assessment');
});

it('restores the missed answer under a retry on reload (#616)', async () => {
  const { body: open } = await turn();
  tutor('<assessment>{"score":0.1,"clue":"Look at what moves across the sky each day."}</assessment>');
  const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
  expect(retry).toMatchObject({ step: open.step, revision: expect.any(String) });

  const { body: resumed } = await turn();
  expect(resumed).toMatchObject({ reply: retry.reply, revision: retry.revision });
  expect(resumed.earlier).toEqual([
    { role: 'tutor', text: open.reply },
    { role: 'student', text: 'The Moon never moves.' },
  ]);
  // Answer recovery after a reload carries the same turns, so the browser can rebuild them.
  expect((await turn(open, { recover: true, answer: 'The Moon never moves.' })).body)
    .toMatchObject({ recovery: 'advanced', earlier: resumed.earlier });
});

it('keeps the tutor’s closing question out of feedback the lesson asks its own question under (#617)', async () => {
  const { body: open } = await turn();
  const { body: second } = await turn(open, { answer: 'Telling time from the sky' });
  // The standard lesson can shorten after the diagnostic, so it asks the follow-up itself.
  tutor('<assessment>{"score":0.6}</assessment>Nice: shadows move as the Sun does. **Who are the players, and what does each care about?**');
  const { body: third } = await turn(second, { answer: 'A stick whose shadow tells the hour' });
  expect(generate.mock.lastCall[0]).toContain('Do not ask a question or set a task');
  expect(third.reply).toBe(`Nice: shadows move as the Sun does.\n\n${plan.followUp}`);
  expect(third.reply.match(/\?/g)).toBeNull();
  expect(saved().history.at(-1).content).not.toContain('Who are the players');
  expect((await turn()).body.reply).toBe(third.reply);
});

it('falls back to a plain line when the feedback was only a question (#617)', async () => {
  const { body: open } = await turn();
  const { body: second } = await turn(open, { answer: 'Telling time from the sky' });
  tutor('<assessment>{"score":0.6}</assessment>What else could cast a shadow?');
  const { body: third } = await turn(second, { answer: 'A stick whose shadow tells the hour' });
  expect(third.reply).toBe(`Thanks, noted. Let's keep going.\n\n${plan.followUp}`);
});

it('repeats only the visible question under a retry clue that asked its own (#617)', async () => {
  const { body: open } = await turn();
  tutor('<assessment>{"score":0.1,"clue":"The answer is about the sky. How many positives are there in total?"}</assessment>');
  const { body: retry } = await turn(open, { answer: 'Ninety percent' });
  expect(retry.reply).toBe(`The answer is about the sky.\n\nHave another go: ${plan.retrieval}`);
});

it('asks for a declarative fallback hint on a retry, and drops a question it returns anyway (#617)', async () => {
  const { body: open } = await turn();
  tutor('<assessment>{"score":0.1,"clue":"How many false positives are there?"}</assessment>');
  generate.mockImplementationOnce(async (system) => {
    expect(system).toContain('Write the hint as a statement, not a question');
    return { text: 'Shadows follow the Sun. What moves each day?' };
  });
  const { body: retry } = await turn(open, { answer: 'Ninety percent' });
  expect(retry.reply).toBe(`Shadows follow the Sun.\n\nHave another go: ${plan.retrieval}`);
});

it.each([
  ['Good. Who are the players?', 'Good.'],
  ['Good. **Who are the players?**', 'Good.'],
  ['Good point. Think about it: who cares? And why?', 'Good point.'],
  ['Why does it matter? Because time is money.', 'Why does it matter? Because time is money.'],
  ['A rate of 0.9 is high.\nWhat is P(A|B) at 0.02?', 'A rate of 0.9 is high.'],
  ['What is it?', ''],
  ['No question here.', 'No question here.'],
])('withoutTrailingQuestions(%j) is %j', (text, expected) => {
  expect(withoutTrailingQuestions(text)).toBe(expected);
});
