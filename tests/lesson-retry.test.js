import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import lesson from '../api/lesson.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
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
const startingCue = 'Start with one detail in this question you can explain in your own words.';
let state, generate, ctx;

vi.mock('../api/_lib/init.js', () => ({
  getState: async () => state,
  getAdapter: () => ({ generate }),
  getSkills: () => new Map(),
}));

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
  vi.useRealTimers();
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

it('asks a missed question again in plainer words, and grades the answer against those', async () => {
  const opts = plan.retrievalOptions;
  plan.retrievalOptions = null;
  try {
    const { body: open } = await turn();
    const ask = 'What does a stick\'s shadow tell you about the hour?';
    generate.mockImplementationOnce(async () => ({ text: `<assessment>${JSON.stringify({ score: 0.1, clue, ask })}</assessment>` }));
    const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
    expect(retry.reply).toBe(`${clue}\n\n${ask}`);
    await turn(retry, { answer: 'The time of day' });
    expect(generate.mock.calls.at(-1)[0]).toContain(ask);
  } finally { plan.retrievalOptions = opts; }
});

it.each([
  ['the same words again', 'What is celestial timekeeping?'],
  ['two questions', 'What moves? And when does it move?'],
  ['no question at all', 'Think about the Sun.'],
])('repeats the question as written when the plainer version is %s', async (_kind, ask) => {
  const opts = plan.retrievalOptions;
  plan.retrievalOptions = null;
  try {
    const { body: open } = await turn();
    generate.mockImplementationOnce(async () => ({ text: `<assessment>${JSON.stringify({ score: 0.1, clue, ask })}</assessment>` }));
    const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
    expect(retry.reply).toBe(`${clue}\n\nHave another go: ${plan.retrieval}`);
  } finally { plan.retrievalOptions = opts; }
});

it('asks only the question of a long scenario again, and keeps the whole of it for grading', async () => {
  const opts = plan.retrievalOptions;
  const question = plan.retrieval;
  plan.retrievalOptions = null;
  plan.retrieval = 'Now take a situation with no other person: a gardener choosing which tomato variety to plant, where the only uncertainty is the weather that summer. Is the gardener playing a game?';
  try {
    const { body: open } = await turn();
    respond(0.1);
    const { body: retry } = await turn(open, { answer: 'The weather is the other player.' });
    expect(retry.reply).toBe(`${clue}\n\nHave another go: Is the gardener playing a game?`);
    await turn(retry, { answer: 'No, the weather has no choices.' });
    expect(generate.mock.calls.at(-1)[0]).toContain('a gardener choosing which tomato variety');
  } finally { plan.retrievalOptions = opts; plan.retrieval = question; }
});

it.each([
  ['Focus on this detail in the question: the shadow changes direction during the day.'],
  ["Ask yourself, 'What do I need to compare?' and look at the shadow."],
])('keeps a real hint that only mentions the question: %s', async (hint) => {
  const { body: open } = await turn();
  generate.mockImplementationOnce(async () => ({ text: '<assessment>{"score":0.1}</assessment>' }));
  generate.mockImplementationOnce(async () => ({ text: hint }));
  const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
  expect(retry.reply.startsWith(hint.replace(/ and look at the shadow\.$/, ''))).toBe(true);
});

it('keeps a long question whole when its last sentence starts after an abbreviation', async () => {
  const opts = plan.retrievalOptions;
  const question = plan.retrieval;
  plan.retrievalOptions = null;
  plan.retrieval = 'A patient asks about two treatments, each with different risks and recovery times, and wants a clear recommendation from the clinic. What would you advise Dr. Smith to consider before choosing a treatment?';
  try {
    const { body: open } = await turn();
    respond(0.1);
    const { body: retry } = await turn(open, { answer: 'Pick the cheaper one.' });
    expect(retry.reply).toBe(`${clue}\n\nHave another go: What would you advise Dr. Smith to consider before choosing a treatment?`);
  } finally { plan.retrievalOptions = opts; plan.retrieval = question; }
});

it('shows only the hint when the hint model thinks aloud first', async () => {
  const { body: open } = await turn();
  generate.mockImplementationOnce(async () => ({ text: '<assessment>{"score":0.1}</assessment>' }));
  generate.mockImplementationOnce(async () => ({ text: "The hint needs to stay at the question's level. Let me look at the question.\nQuestion: \"What is celestial timekeeping?\"\nShort Socratic hint: Shadows move as the Sun crosses the sky." }));
  const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
  expect(retry.reply).toBe(`Shadows move as the Sun crosses the sky.\n\nHave another go: ${plan.retrieval}`);
});

it('asks the plainer question with the same answer buttons', async () => {
  const { body: open } = await turn();
  generate.mockImplementationOnce(async () => ({ text: `<assessment>${JSON.stringify({ score: 0.1, clue, ask: 'What moves across the sky?' })}</assessment>` }));
  const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
  expect(retry.reply).toBe(`${clue}\n\nWhat moves across the sky?`);
  expect(retry.options).toEqual(expect.arrayContaining(plan.retrievalOptions));
});

it('asks again without the warm-up, and keeps the whole question for grading', async () => {
  const warm = plan.retrieval;
  plan.retrieval = `Before we start — ${warm}`;
  try {
    const { body: open } = await turn();
    respond(0.2);
    const { body: retry } = await turn(open, { answer: 'The Moon never moves.' });
    expect(retry.reply).toBe(`${clue}\n\nHave another go: ${warm}`);
    await turn(retry, { answer: 'The sky' });
    expect(generate.mock.calls.at(-1)[0]).toContain(`Before we start — ${warm}`);
  } finally { plan.retrieval = warm; }
});

it('never ends a lesson on a question nobody can answer', async () => {
  let body = (await turn()).body;
  while (body.step < body.totalSteps - 1) body = (await turn(body, { answer: 'It tells time from the sky.' })).body;
  generate.mockImplementationOnce(async () => ({ text: '<assessment>{"score":0.8}</assessment>You used the shadow well. So which one wins, and why?' }));
  const { body: last } = await turn(body, { answer: 'The shadow shows the hour.' });
  expect(last).toMatchObject({ done: true, reply: 'You used the shadow well.' });
});

it('grounds the plan and every reply in the lesson\'s reference excerpts', async () => {
  vi.stubEnv('OPENTUTOR_REFERENCES', 'on');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ query: { pages: [{ title: 'Demo sundial', index: 1, extract: 'A sundial tells the time of day from the apparent position of the Sun, by the shadow it casts.' }] } }) })));
  try {
    const { body: open } = await turn();
    await turn(open, { answer: 'It tells time from the sky.' });
    const systems = generate.mock.calls.map(([system]) => system);
    expect(systems[0]).toContain('## Lesson Planner');
    for (const system of systems) expect(system).toContain('A sundial tells the time of day');
  } finally { vi.unstubAllGlobals(); }
});

it('keeps a question out of the course intro, as the planned question follows it', async () => {
  plan.intro = 'Welcome to shadow clocks. So before I say anything: what do you think moves?';
  try {
    const { body: open } = await turn();
    expect(open.reply).toContain('Welcome to shadow clocks.');
    expect(open.reply).not.toContain('what do you think moves');
    expect(open.reply).toContain(plan.retrieval);
  } finally { delete plan.intro; }
});

it('keeps a request for plain teaching for the rest of the lesson', async () => {
  const { body: open } = await turn();
  const { body: second } = await turn(open, { answer: 'No jokes or stories, please. It tells time from the sky.' });
  await turn(second, { answer: 'A stick and its shadow' });
  expect(generate.mock.calls.at(-1)[0]).toContain('The student asked for plain teaching');
});

it.each([['The Moon never moves.', 0.2]])(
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
    generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.6}</assessment>As the Sun appears to move, a shadow changes direction.' });
    const { body: second } = await turn(retry, { answer: 'The Moon?' });
    expect(second).toMatchObject({ step: open.step + 1, done: false });
    expect(second.reply).toContain('a shadow changes direction');
    expect(second.reply).toContain(plan.diagnostic);
    expect(generate.mock.lastCall[0]).toContain('worked example');
    expect(JSON.parse(state.readKV('web_lesson:demo')).assessments.at(-1)).toMatchObject({
      score: 0.6, assisted: true, step: 'retrieval',
    });
  },
);

it.each(["I don't know, plain words please", 'Explain it to me', "I'm not sure — explain it to me"])(
  'teaches and finishes in the normal number of steps when every answer is %s', async (answer) => {
    let { body } = await turn();
    const total = body.totalSteps;
    const replies = [body.reply];
    for (let i = 0; i < total && !body.done; i++) {
      generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.9}</assessment>A shadow clock measures time because shadows move as the Sun appears to move.' });
      ({ body } = await turn(body, { answer }));
      replies.push(body.reply);
    }
    expect(replies[1]).toContain('A shadow clock measures time');
    expect(body).toMatchObject({ step: total, done: true });
    expect(replies.slice(1).every((reply, i) => reply !== replies[i])).toBe(true);
    const turns = generate.mock.calls.filter(([system]) => system.startsWith('## Socratic Tutor'));
    expect(turns).toHaveLength(total);
    for (const [system] of turns) expect(system).toContain('Walk through the key reasoning in a short worked example');
    const { steps } = (await readLearnerRecord(state)).observations[0];
    expect(steps.map(({ score }) => score)).toEqual(Array(total).fill(0));
  },
);

it.each(['idk', "I don't know", "I'm not sure"])(
  'scaffolds with a shrinking-question clue on the first %s and teaches on the second (#590)', async (answer) => {
    const { body: open } = await turn();
    generate.mockResolvedValueOnce({ text: `<assessment>{"score":0,"clue":"${clue}"}</assessment>` });
    const { body: first } = await turn(open, { answer });
    expect(first).toMatchObject({ step: open.step, done: false, reply: expect.stringContaining(clue) });
    expect(first.options).toEqual(expect.arrayContaining(['Telling time from the sky']));
    expect(generate.mock.lastCall[0]).toContain('shrink the question');

    generate.mockResolvedValueOnce({ text: '<assessment>{"score":0}</assessment>A shadow clock measures time because shadows move as the Sun appears to move.' });
    const { body: second } = await turn(first, { answer });
    expect(second).toMatchObject({ step: open.step + 1, done: false });
    expect(second.reply).toContain('A shadow clock measures time');
    expect(generate.mock.lastCall[0]).toContain('worked example');
  },
);

it('grades hedged substantive answers normally instead of forcing score 0 (#604)', async () => {
  const { body: open } = await turn();
  generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.9,"understanding":"full"}</assessment>Exactly — the shadow tracks the Sun across the sky.' });
  const { body: next } = await turn(open, { answer: "I'm not sure, maybe the shadow moves as the Sun moves?" });
  expect(next).toMatchObject({ step: open.step + 1, done: false });
  expect(next.reply).toContain('Exactly — the shadow tracks the Sun');
});

it('requests a real clue when the assessment omits it and bounds the retry even without a second grade', async () => {
  const { body: open } = await turn();
  generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.1}</assessment>' });
  const { body: retry } = await turn(open, { answer: 'Count sand grains.' });
  expect(retry).toMatchObject({ step: open.step, reply: expect.stringContaining(clue) });
  generate.mockResolvedValueOnce({ text: 'The position of the Sun gives you a way to tell time.' });
  const { body: next } = await turn(retry, { answer: 'Clouds?' });
  expect(next).toMatchObject({ step: open.step + 1, reply: expect.stringContaining(plan.diagnostic) });
});

it('does not send the generic cue again when the model echoes it on the retry', async () => {
  const { body: open } = await turn();
  generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.1}</assessment>' })
    .mockResolvedValueOnce({ text: '' });
  const { body: retry } = await turn(open, { answer: 'Count sand grains.' });
  expect(retry.reply).toContain(startingCue);
  generate.mockResolvedValueOnce({ text: `<assessment>{"score":0.1}</assessment>${startingCue}` });
  const { body: next } = await turn(retry, { answer: 'Maybe cloud cover?' });
  expect(next).toMatchObject({ step: open.step + 1, reply: expect.stringContaining(plan.diagnostic) });
  expect(next.reply).not.toContain(startingCue);
});

function postAnswer(open) {
  const answer = { topicSlug: 'demo', lessonId: open.lessonId, step: open.step, answer: 'Count sand grains.' };
  // Vercel reads the body through a getter before the lesson handler authenticates.
  let parsed = false;
  const req = {
    method: 'POST',
    headers: {},
    get body() {
      if (!parsed) vi.advanceTimersByTime(10_000);
      parsed = true;
      return answer;
    },
  };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  return { res, finished: lesson(req, res) };
}

it('limits a slow fallback hint to the time left after parsing and grading', async () => {
  const { body: open } = await turn();
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  generate.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(30_000);
    return { text: '<assessment>{"score":0.1}</assessment>' };
  }).mockImplementationOnce(() => new Promise(() => {}));

  const { res, finished } = postAnswer(open);
  await vi.advanceTimersByTimeAsync(0);
  expect(generate.mock.lastCall[0]).toMatch(/^Give one short Socratic hint/);
  expect(generate.mock.lastCall[2].timeout).toBe(15_000);
  await vi.advanceTimersByTimeAsync(14_999);
  expect(res.json).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    step: open.step, reply: expect.stringContaining(startingCue), revision: expect.any(String),
  }));
  await finished;
  expect(res.status).toHaveBeenCalledWith(200);
  expect(JSON.parse(state.readKV('web_lesson:demo'))).toMatchObject({
    turnExpires: null, assessments: [{ score: 0.1 }],
  });
});

it('skips the optional hint when too little request time remains and saves the retry', async () => {
  const { body: open } = await turn();
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
  generate.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(44_500);
    return { text: '<assessment>{"score":0.1}</assessment>' };
  });

  const { res, finished } = postAnswer(open);
  await finished;
  expect(generate).toHaveBeenCalledTimes(2);
  expect(res.status).toHaveBeenCalledWith(200);
  const [retry] = res.json.mock.lastCall;
  expect(retry).toMatchObject({ step: open.step, reply: expect.stringContaining(startingCue), revision: expect.any(String) });
  expect((await turn(open, { recover: true, answer: 'Count sand grains.' })).body)
    .toMatchObject({ matched: true, recovery: 'advanced', revision: retry.revision });

  generate.mockResolvedValueOnce({ text: `<assessment>{"score":0.1}</assessment>${startingCue}` });
  const { body: next } = await turn(retry, { answer: 'Maybe cloud cover?' });
  expect(next.step).toBe(open.step + 1);
  expect(next.reply).not.toContain(startingCue);
  expect(generate).toHaveBeenCalledTimes(3);
});

it('does not deliver an exact repeat even when the model echoes the previous tutor turn', async () => {
  const { body: open } = await turn();
  generate.mockImplementationOnce(async (_system, _messages, options) => {
    const grade = '<assessment>{"score":0.8}</assessment>';
    for (const chunk of [grade, open.reply.slice(0, 10), open.reply.slice(10)]) options?.onToken?.(chunk);
    return { text: grade + open.reply };
  });
  const onToken = vi.fn();
  const { body: next } = await turn(open, { answer: 'The positions of the Sun and stars.' }, { onToken });
  expect(next.step).toBe(open.step + 1);
  expect(next.reply).not.toBe(open.reply);
  expect(next.reply).toContain(plan.diagnostic);
  expect(onToken).not.toHaveBeenCalled();
});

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
