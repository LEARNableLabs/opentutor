import { vi, describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';

// #295 Phase 1: exercises the legacy lesson.js opt-out path until Phase 2 retires it.
vi.stubEnv('BOT_SHARED_LESSONS', '0');

// Lesson lifecycle, end to end. State, prompts, student model and the
// DeliberatePractitioner are REAL and run against a temp dir; only true
// externals are replaced: the LLM, SQLite, the session log and the SR scheduler.

const { PATHS } = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-lifecycle-'));
  const workspace = path.join(root, 'workspace');
  const PATHS = {
    root,
    workspace,
    domains: path.join(root, 'domains'),
    progress: path.join(workspace, 'tutor', 'progress.json'),
    user: path.join(workspace, 'USER.md'),
    memory: path.join(workspace, 'memory'),
    sessions: path.join(workspace, 'sessions'),
  };
  for (const dir of [PATHS.domains, PATHS.memory, PATHS.sessions, path.dirname(PATHS.progress)]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return { PATHS };
});

vi.mock('../../platforms/messaging/config.js', () => ({ PATHS }));
vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/session.js', () => ({ appendMessage: vi.fn() }));
vi.mock('../../platforms/messaging/spaced-repetition.js', () => ({
  registerLessonConcepts: vi.fn(),
  getDueReviews: vi.fn(() => []),
  recordReview: vi.fn(),
}));
vi.mock('../../lib/core/db.js', () => ({ openDatabaseFromEnv: vi.fn(() => null) }));
vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { generate } = await import('../../platforms/messaging/claude.js');
const { getDueReviews, recordReview } = await import('../../platforms/messaging/spaced-repetition.js');
const { deliverNextLesson, handleLessonAnswer, getActiveLesson } = await import('../../platforms/messaging/lesson.js');
const { handleCallback } = await import('../../platforms/messaging/callbacks.js');
const { evaluatePractice, formatPracticeFeedback } = await import('../../lib/core/deliberate-practice.js');

const TOPIC = 'test-topic';
const topicDir = path.join(PATHS.domains, TOPIC);
const channel = { sendMessage: vi.fn(), sendTyping: vi.fn(), answerCallback: vi.fn(), editMessageButtons: vi.fn() };

const PLAN = {
  goal: 'Explain why alpha matters',
  retrieval: 'Quick check: what is alpha?',
  diagnostic: 'Why would a system built on alpha behave differently under load?',
  concept: 'Alpha is the thing that makes beta possible.',
  followUp: 'Give one concrete example of alpha.',
  application: 'Apply alpha to a situation you have not seen before.',
  commonMisconceptions: [],
};
const REPLY = '<assessment>{"understanding":"full","score":0.8,"correct":[],"missing":[]}</assessment>\nGood. Next question?';

function lesson(n, concepts, extra = {}) {
  return { lesson: n, module: 'Basics', title: `Lesson ${n}`, concepts, difficulty: 2, type: 'mini-lesson', status: 'pending', ...extra };
}

function writeCurriculum(lessons) {
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(path.join(topicDir, 'curriculum.json'), JSON.stringify({ topic: 'Test Topic', slug: TOPIC, lessons }));
}

const runtimeDir = path.join(PATHS.workspace, 'tutor', 'domains', TOPIC);
const readLearningLog = () => fs.readFileSync(path.join(runtimeDir, 'learning.md'), 'utf-8');

async function answer(chatId, ...texts) {
  for (const text of texts) await handleLessonAnswer(text, chatId, channel);
}

beforeEach(() => {
  vi.clearAllMocks();
  fs.rmSync(topicDir, { recursive: true, force: true });
  fs.rmSync(runtimeDir, { recursive: true, force: true });
  fs.rmSync(PATHS.progress, { force: true });
  fs.rmSync(path.join(PATHS.workspace, 'tutor', 'completions.json'), { force: true });
  getDueReviews.mockReturnValue([]);
  generate.mockImplementation(async (system) => {
    if (system.includes('assessing whether a student correctly recalled')) return { text: 'easy' };
    if (system.includes('## Current Step:')) return { text: REPLY };
    return { text: JSON.stringify(PLAN) };
  });
});

afterAll(() => fs.rmSync(PATHS.root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllGlobals());

it('appends the same expandable glossary after Telegram lesson replies (#328)', async () => {
  const resource = 'https://ocw.mit.edu/alpha?a=1&b=2';
  const wiki = 'https://en.wikipedia.org/wiki/Beta';
  const glossary = [
    { term: '<alpha>', plain: '<tag> & first.', url: resource },
    { term: 'beta', plain: 'Second.', url: wiki },
    { term: 'gamma', plain: 'Third.', url: 'javascript:alert(1)' },
  ];
  const check = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('fetch', check);
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, glossary }) });
  writeCurriculum([lesson(1, ['alpha'], { resources: [resource] })]);

  const quote = [
    '<blockquote expandable>Key terms',
    `<b>&lt;alpha&gt;</b> — &lt;tag&gt; &amp; first. <a href="${resource.replace('&', '&amp;')}">Source</a>`,
    `<b>beta</b> — Second. <a href="${wiki}">Source</a>`,
    '<b>gamma</b> — Third.</blockquote>',
  ].join('\n');
  await deliverNextLesson(TOPIC, 328, channel, new Map());
  expect(channel.sendMessage.mock.lastCall[1]).toBe(`<b>Goal:</b> ${PLAN.goal}\n\n${PLAN.diagnostic}\n\n${quote}`);
  await answer(328, 'first answer');
  expect(channel.sendMessage.mock.lastCall[1]).toBe(`Good. Next question?\n\n${quote}`);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(check).toHaveBeenCalledExactlyOnceWith(wiki, expect.objectContaining({ method: 'HEAD' }));
});

it('delivers the usual Telegram reply for a malformed planner glossary (#328)', async () => {
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, glossary: [{ term: 'alpha', plain: {} }] }) });
  writeCurriculum([lesson(1, ['alpha'])]);
  await deliverNextLesson(TOPIC, 329, channel, new Map());
  expect(channel.sendMessage.mock.lastCall[1]).toBe(`<b>Goal:</b> ${PLAN.goal}\n\n${PLAN.diagnostic}`);
  expect(getActiveLesson(329).plan).not.toHaveProperty('glossary');
});

it('advances a Telegram turn when its separate glossary could not be delivered (#328)', async () => {
  const glossary = [{ term: 'alpha', plain: 'A'.repeat(300) }];
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, glossary }) });
  writeCurriculum([lesson(1, ['alpha'])]);
  await deliverNextLesson(TOPIC, 330, channel, new Map());
  const reply = 'A'.repeat(3900);
  generate.mockResolvedValueOnce({ text: reply });
  channel.sendMessage.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('send failed'));

  await expect(handleLessonAnswer('first answer', 330, channel)).resolves.toBe(true);
  expect(channel.sendMessage).toHaveBeenNthCalledWith(2, 330, reply, {});
  expect(channel.sendMessage).toHaveBeenNthCalledWith(3, 330, expect.stringContaining('<blockquote expandable>'));
  expect(getActiveLesson(330).step).toBe(1);
});

describe('lesson step sequencing', () => {
  it('saves only the concepts tested by the Telegram questions actually shown (#512)', async () => {
    writeCurriculum([lesson(1, ['alpha', 'beta', 'gamma'])]);
    const plan = { ...PLAN, followUp: 'Explain beta.', application: 'Apply gamma.' };
    generate.mockResolvedValueOnce({ text: JSON.stringify(plan) });
    await deliverNextLesson(TOPIC, 512, channel, new Map());
    generate.mockResolvedValueOnce({ text: '<assessment>{"score":1}</assessment>\nExplain beta.' });
    generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.2}</assessment>\nApply the idea somewhere new.' });
    generate.mockResolvedValueOnce({ text: '<assessment>{"score":1}</assessment>\nGood.' });
    await answer(512, 'first answer', 'second answer', 'third answer');
    expect(readLearningLog()).toContain('## Concept scores\n- [1,[["alpha",1],["beta",0.2]]]');
    expect(fs.readFileSync(path.join(runtimeDir, 'practice-feedback.md'), 'utf-8')).toContain('- Shaky: beta');
  });

  it('treats the first answer of a first lesson as the diagnostic answer', async () => {
    writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);

    await deliverNextLesson(TOPIC, 101, channel, new Map());
    const pending = getActiveLesson(101);
    expect(pending.steps[pending.step]).toBe('diagnostic');

    await answer(101, 'first answer', 'second answer', 'third answer');
    expect(getActiveLesson(101)).toBeNull();
    expect(readLearningLog()).toContain('**Step scores:** diagnostic=0.8, followUp=0.8, application=0.8');
  });

  it('treats the answer after a retrieval check as the diagnostic answer', async () => {
    writeCurriculum([lesson(1, ['alpha'], { status: 'completed', engagement: 'correct' }), lesson(2, ['beta'])]);
    getDueReviews.mockReturnValue([{ concept: 'alpha' }]);

    await deliverNextLesson(TOPIC, 102, channel, new Map());
    await answer(102, 'alpha is the base'); // retrieval answer — the bot now asks the diagnostic
    const pending = getActiveLesson(102);
    expect(pending.steps[pending.step]).toBe('diagnostic');

    await answer(102, 'second answer', 'third answer', 'fourth answer');
    expect(getActiveLesson(102)).toBeNull();
    expect(readLearningLog()).toContain('**Step scores:** retrieval=0.8, diagnostic=0.8, followUp=0.8, application=0.8');
  });
});

// #420: shortening depends on the step being answered, not on how many turns came before it.
describe.each([
  ['with retrieval due', true],
  ['without retrieval', false],
])('strong diagnostic answer %s (#420)', (_name, due) => {
  const STRONG = 'A long, confident answer that clearly shows the student already understands alpha well, with reasons.';
  const chatId = due ? 420 : 421;

  beforeEach(async () => {
    writeCurriculum([lesson(1, ['alpha'], { status: 'completed', engagement: 'correct' }), lesson(2, ['beta'])]);
    getDueReviews.mockReturnValue(due ? [{ concept: 'alpha' }] : []);
    await deliverNextLesson(TOPIC, chatId, channel, new Map());
    // A long retrieval answer must not shorten anything by itself: the diagnostic is still to come.
    if (due) await answer(chatId, STRONG);
    const active = getActiveLesson(chatId);
    expect(active.mode).toBe('standard');
    expect(active.steps.slice(active.step)).toEqual(['diagnostic', 'followUp', 'application']);
  });

  it('skips the follow-up and goes to the application', async () => {
    await answer(chatId, STRONG);
    const active = getActiveLesson(chatId);
    expect(active.steps[active.step]).toBe('application');
    expect(active.steps).not.toContain('followUp');
    const prompt = generate.mock.calls.map(([system]) => system).findLast((s) => s.includes('## Current Step:'));
    expect(prompt).toMatch(/strong enough to skip the follow-up question/);

    await answer(chatId, 'I would use alpha here');
    expect(getActiveLesson(chatId)).toBeNull();
    expect(readLearningLog()).toContain(`**Step scores:** ${due ? 'retrieval=0.8, ' : ''}diagnostic=0.8, application=0.8`);
  });

  it('keeps the follow-up after a short answer', async () => {
    await answer(chatId, 'alpha is the base');
    const active = getActiveLesson(chatId);
    expect(active.steps[active.step]).toBe('followUp');
  });
});

// #210: a rating the student types with an answer is logged beside that step's score.
describe('confidence', () => {
  const rated = (confidence) => ({ text: `<assessment>{"score":0.2,"confidence":${confidence}}</assessment>\nNot quite.` });

  it.each([
    ['It is the base of beta. Sure: 4', 4, ' (confidence 4/5)'],
    ['It is the base of beta.', 4, ''], // the model's guess, not the student's rating
    ['4/5', 4, ''], // a rating with no answer to be sure of
    ['It is the base of beta, 9 times in 10', 9, ''],
  ])('logs the application answer "%s"', async (text, reported, suffix) => {
    writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);
    await deliverNextLesson(TOPIC, 210, channel, new Map());
    await answer(210, 'first answer', 'second answer');
    generate.mockResolvedValueOnce(rated(reported));
    await answer(210, text);
    expect(readLearningLog()).toContain(`application=0.2${suffix}\n`);
    if (suffix) expect(readLearningLog()).toContain('- 4/5 scored 0.2 on ["alpha"]');
    else expect(readLearningLog()).not.toContain('Confidence ratings');
  });

  it('carries the rating into the next lesson\'s log', async () => {
    writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);
    await deliverNextLesson(TOPIC, 211, channel, new Map());
    await answer(211, 'first answer', 'second answer');
    generate.mockResolvedValueOnce(rated(5));
    await answer(211, 'beta follows, 5 out of 5');
    await deliverNextLesson(TOPIC, 211, channel, new Map());
    await answer(211, 'one', 'two', 'three', 'four');
    expect(getActiveLesson(211)).toBeNull();
    expect(readLearningLog()).toContain('- 5/5 scored 0.2 on');
  });
});

describe('exercise format', () => {
  it('switches a disengaged student to multiple choice', async () => {
    writeCurriculum([lesson(1, ['alpha'], { status: 'completed', engagement: 'correct' }), lesson(2, ['beta'])]);
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.writeFileSync(path.join(runtimeDir, 'learning.md'), '## Accuracy Trend\n- **Engagement:** minimal\n');

    await deliverNextLesson(TOPIC, 105, channel, new Map());
    expect(getActiveLesson(105).exerciseFormat).toBe('mc');
  });
});

describe('BLOCK review', () => {
  // Lesson 1 went badly and five lessons have passed since: the real practitioner issues a BLOCK on "alpha".
  function writeBlockedTopic() {
    const lessons = [
      lesson(1, ['alpha'], { status: 'completed', engagement: 'incorrect' }),
      ...[2, 3, 4, 5, 6].map((n) => lesson(n, [`concept-${n}`], { status: 'completed', engagement: 'correct' })),
      lesson(7, ['eta']),
    ];
    writeCurriculum(lessons);
    const learning = '## Concept scores\n- [1,[["alpha",0.2]]]';
    const evaluation = evaluatePractice(learning, { topic: 'Test Topic', lessons }, '');
    fs.mkdirSync(runtimeDir, { recursive: true });
    fs.writeFileSync(path.join(runtimeDir, 'learning.md'), learning);
    fs.writeFileSync(path.join(runtimeDir, 'practice-feedback.md'), formatPracticeFeedback(evaluation, 'Test Topic'));
  }

  it('lets the student answer the review through to completion', async () => {
    writeBlockedTopic();

    await deliverNextLesson(TOPIC, 103, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(103, expect.stringContaining("make sure you've got <b>alpha</b> down"));

    await expect(handleLessonAnswer('alpha is the base idea', 103, channel)).resolves.toBe(true);
    await answer(103, 'an example of alpha', 'I would use alpha here');
    expect(getActiveLesson(103)).toBeNull();
  });

  it('is released once the review is done, so the next lesson is delivered', async () => {
    writeBlockedTopic();
    await deliverNextLesson(TOPIC, 104, channel, new Map());
    await answer(104, 'alpha is the base idea', 'an example of alpha', 'I would use alpha here');

    await deliverNextLesson(TOPIC, 104, channel, new Map());
    expect(getActiveLesson(104)).toMatchObject({ lessonDay: 7, plan: { diagnostic: PLAN.diagnostic } });
    expect(getActiveLesson(104).isReview).toBeFalsy();
  });
});

describe('suggested answers (#255)', () => {
  const OPTIONS = {
    retrievalOptions: ['alpha is a base', 'alpha is a bug', 'alpha is a font', "I don't remember"],
    diagnosticOptions: ['d1', 'd2', 'd3', "I'm not sure"],
    followUpOptions: ['f1', 'f2', 'f3', "I'm not sure"],
  };
  const buttonsOf = (call) => (call?.[2]?.buttons || []).flat().map((b) => b.text.replace(/^\d+\. /, ''));
  beforeEach(() => {
    generate.mockImplementation(async (system) => {
      if (system.includes('assessing whether a student correctly recalled')) return { text: 'easy' };
      if (system.includes('## Current Step:')) return { text: REPLY };
      return { text: JSON.stringify({ ...PLAN, ...OPTIONS }) };
    });
  });

  it.each(['alpha is a bug', 'alpha is a base', 'typed'])('grades retrieval via the key only on a tap (%s)', async (selected) => {
    const chatId = 205;
    const label = 'Mistakes alpha for a bug';
    generate.mockResolvedValueOnce({ text: JSON.stringify({
      ...PLAN, ...OPTIONS, commonMisconceptions: [{ theyProbablyThink: label }],
      answerKeys: { retrieval: { correctIndex: 0, misconceptions: { 1: 0, 2: 0 } } },
    }) });
    writeCurriculum([lesson(1, ['alpha'], { status: 'completed', engagement: 'correct' }), lesson(2, ['beta'])]);
    getDueReviews.mockReturnValue([{ concept: 'alpha' }]);
    await deliverNextLesson(TOPIC, chatId, channel, new Map());
    const buttons = channel.sendMessage.mock.calls.at(-1)[2].buttons.flat();
    generate.mockClear();
    if (selected === 'typed') {
      await answer(chatId, 'alpha is a base');
    } else {
      const { callback_data: data } = buttons.find((button) => button.text.endsWith(selected));
      await handleCallback({ id: 'tap', data, message: { chat: { id: chatId }, message_id: 1 } }, channel, new Map());
    }
    const correct = selected === 'alpha is a base';
    const typed = selected === 'typed';
    expect(generate).toHaveBeenCalledTimes(typed ? 2 : 1);
    expect(getActiveLesson(chatId).assessments[0]).toMatchObject({ score: typed ? 0.8 : Number(correct) });
    expect(getActiveLesson(chatId).assessments[0].misconception).toBe(selected === 'alpha is a bug' ? label : undefined);
    expect(recordReview).toHaveBeenCalledWith(TOPIC, 'alpha', correct || typed ? 'easy' : 'wrong');
    expect(channel.sendMessage.mock.calls.at(-1)[1]).toContain('Good.');
    expect(generate.mock.calls.at(-1)[0].includes('<assessment>{"understanding"')).toBe(typed);
  });

  it('puts the buttons on the opening retrieval question too', async () => {
    writeCurriculum([lesson(1, ['alpha'], { status: 'completed', engagement: 'correct' }), lesson(2, ['beta'])]);
    getDueReviews.mockReturnValue([{ concept: 'alpha' }]);
    await deliverNextLesson(TOPIC, 201, channel, new Map());
    expect(buttonsOf(channel.sendMessage.mock.calls.at(-1)).sort()).toEqual([...OPTIONS.retrievalOptions].sort());
  });

  it('decides to skip the follow-up before replying, so the reply asks what really comes next', async () => {
    writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);
    await deliverNextLesson(TOPIC, 202, channel, new Map());
    expect(getActiveLesson(202).mode).toBe('standard');
    await answer(202, 'A long, confident diagnostic answer that clearly shows the student already understands alpha well.');
    const prompt = generate.mock.calls.map(([system]) => system).findLast((s) => s.includes('## Current Step:'));
    expect(prompt).not.toMatch(/Ask the next question as the lesson plan words it/); // the follow-up is skipped
    expect(prompt).toMatch(/strong enough to skip the follow-up question/);
    expect(prompt).toMatch(/present the application challenge from the lesson plan\. Ask nothing else/);
    expect(prompt).not.toMatch(/What made you think that\?/); // the diagnostic's probe would be a second question
    const active = getActiveLesson(202);
    expect(active.steps[active.step]).toBe('application');
    expect(buttonsOf(channel.sendMessage.mock.calls.at(-1))).toEqual([]); // application: none
  });
  it('lists long answers in full in the message, with numbered buttons, so a tap sends what the student read', async () => {
    const long = 'Neither weeds, because each expects the other to do it <eventually>';
    generate.mockImplementation(async (system) => {
      if (system.includes('## Current Step:')) return { text: REPLY };
      return { text: JSON.stringify({ ...PLAN, diagnosticOptions: ['Both weed the garden', long, "I'm not sure"] }) };
    });
    writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);
    await deliverNextLesson(TOPIC, 203, channel, new Map());
    const [, text, options] = channel.sendMessage.mock.calls.at(-1);
    expect(text).toContain('Neither weeds, because each expects the other to do it &lt;eventually&gt;');
    const labels = options.buttons.flat().map((b) => b.text);
    expect(labels).toEqual(['1', '2', '3']);
    const shown = getActiveLesson(203).plan.diagnosticOptions;
    expect(text).toContain(`${shown.indexOf(long) + 1}. Neither weeds`); // the number on the button is the number in the list
  });

  it('shows one set of answers when the diagnostic is numbered multiple choice', async () => {
    generate.mockImplementation(async (system) => {
      if (system.includes('## Current Step:')) return { text: REPLY };
      return { text: JSON.stringify({ ...PLAN, ...OPTIONS, exerciseFormat: 'mc', mcOptions: [{ label: 'A', text: 'mc one' }, { label: 'B', text: 'mc two' }] }) };
    });
    writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);
    await deliverNextLesson(TOPIC, 204, channel, new Map());
    const [, text, options] = channel.sendMessage.mock.calls.at(-1);
    expect(text).toContain('1. mc one');
    expect(buttonsOf([null, text, options])).toEqual([]); // no suggested-answer buttons on top of the numbered choices
  });
});

describe('Telegram retrieval turns (#324)', () => {
  const chatId = 301;

  beforeEach(async () => {
    writeCurriculum([lesson(1, ['alpha'], { status: 'completed', engagement: 'correct' }), lesson(2, ['beta'])]);
    getDueReviews.mockReturnValue([{ concept: 'alpha' }]);
    await deliverNextLesson(TOPIC, chatId, channel, new Map());
    vi.clearAllMocks();
  });

  it.each(['generation', 'delivery'])('can retry a retrieval answer after failed %s', async (failure) => {
    if (failure === 'generation') {
      generate.mockResolvedValueOnce({ text: 'easy' }).mockRejectedValueOnce(new Error('generation failed'));
    } else {
      channel.sendMessage.mockRejectedValueOnce(new Error('delivery failed'));
    }
    const original = structuredClone(getActiveLesson(chatId));

    await expect(answer(chatId, 'alpha is the base')).rejects.toThrow('failed');
    expect.soft(getActiveLesson(chatId)).toEqual(original);
    expect.soft(recordReview).not.toHaveBeenCalled();

    await answer(chatId, 'alpha is the base');
    const active = getActiveLesson(chatId);
    expect(active.steps[active.step]).toBe('diagnostic');
    expect(active.history.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['alpha is the base']);
    expect(active.assessments.map((a) => a.step)).toEqual(['retrieval']);
    expect(recordReview).toHaveBeenCalledExactlyOnceWith(TOPIC, 'alpha', 'easy');
  });

  it('asks the planned diagnostic once, even when it has suggested answers', async () => {
    getActiveLesson(chatId).plan.diagnosticOptions = ['first', 'second', 'third'];
    generate.mockImplementation(async (system) => {
      if (system.includes('assessing whether a student correctly recalled')) return { text: 'easy' };
      const asksQuestion = /Then ask the diagnostic question|Ask the next question as the lesson plan words it/.test(system);
      return { text: asksQuestion ? `Good recall. ${PLAN.diagnostic}` : 'Good recall.' };
    });

    await answer(chatId, 'alpha is the base');

    const [, message, options] = channel.sendMessage.mock.lastCall;
    expect(message.split(PLAN.diagnostic)).toHaveLength(2);
    expect(message).toContain(PLAN.goal);
    expect(options.buttons.flat()).toHaveLength(3);
  });

  it.each(['go deeper', 'explain more'])('opens scaffolding without grading "%s"', async (control) => {
    generate.mockImplementationOnce(async (_system, messages) => {
      // The Messages API requires a conversation even when the opening question left history empty.
      if (!messages.length) throw new Error('Messages API rejected an empty conversation');
      return { text: 'Think of alpha as a foundation. What rests on it?' };
    });

    await answer(chatId, control);
    const active = getActiveLesson(chatId);

    expect.soft(active.steps[active.step]).toBe('scaffolding');
    expect.soft(active.history.some((m) => m.role === 'user')).toBe(false);
    expect.soft(active.assessments).toEqual([]);
    expect.soft(recordReview).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledOnce();
    expect(generate.mock.lastCall[1]).toEqual([{ role: 'user', content: control }]);
    expect(channel.sendMessage).toHaveBeenCalledExactlyOnceWith(chatId, 'Think of alpha as a foundation. What rests on it?');
  });
});

it('delivers a curated video as a Telegram link with its preview enabled (#286)', async () => {
  const url = 'https://youtu.be/aircAruvnKk?t=62';
  writeCurriculum([lesson(1, ['alpha'], { resources: [url] })]);
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, visual: { kind: 'video', url, caption: 'See alpha' } }) });
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
  try {
    await deliverNextLesson(TOPIC, 286, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(286, expect.stringContaining(url), expect.objectContaining({ disablePreview: false }));
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    fetch.mockRestore();
  }
});

it.each([false, true])('sends the resolved Wikimedia photo after the diagnostic (delivery failure %s, #285)', async (photoFails) => {
  const source = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Alpha.png';
  const fileUrl = 'https://commons.wikimedia.org/wiki/File:Alpha.png';
  const sendPhoto = vi.fn(async () => {
    if (photoFails) throw new Error('photo unavailable');
  });
  const telegram = { ...channel, sendPhoto };
  const fetch = vi.fn(async () => Response.json({ query: { pages: [{ title: 'File:Alpha.png', imageinfo: [{
    url: source, mime: 'image/png', descriptionurl: fileUrl, extmetadata: {
      Artist: { value: '&lt;Artist&gt; &amp; team' },
      LicenseShortName: { value: 'CC BY 4.0' },
      LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' },
    },
  }] }] } }));
  vi.stubGlobal('fetch', fetch);
  const chatId = photoFails ? 2851 : 2850;
  writeCurriculum([lesson(1, ['alpha'])]);
  generate.mockResolvedValueOnce({ text: JSON.stringify({
    ...PLAN, visual: { kind: 'image', file: 'File:Alpha.png', caption: 'Alpha < beta & gamma' },
  }) });
  await deliverNextLesson(TOPIC, chatId, telegram, new Map());
  expect(sendPhoto).not.toHaveBeenCalled();
  await expect(handleLessonAnswer('alpha is the base idea', chatId, telegram)).resolves.toBe(true);
  expect(sendPhoto).toHaveBeenCalledExactlyOnceWith(chatId, source,
    `Alpha &lt; beta &amp; gamma\n\nImage: &lt;Artist&gt; &amp; team, CC BY 4.0, <a href="${fileUrl}">via Wikimedia Commons</a>`);
  expect(getActiveLesson(chatId).step).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['mini-lesson', ['diagnostic', 'followUp', 'application']],
  ['question', ['challenge', 'retry']],
  ['resource-drop', ['resourceQuestion', 'resourceFollowUp']],
  ['real-world', ['scenario', 'application']],
  ['teach-back', ['teachBack', 'probe']],
  ['review', ['review1', 'review2', 'review3']],
  ['unknown', ['diagnostic', 'followUp', 'application']],
  [undefined, ['diagnostic', 'followUp', 'application']],
])('delivers the %s sequence in Telegram (#289)', async (type, steps) => {
  const resourceUrl = 'https://ocw.mit.edu/alpha';
  const plan = {
    ...PLAN, resourceUrl,
    challenge: 'Can you solve this harder problem?', retry: 'Try the same problem again.',
    resourceQuestion: 'What claim does the author make?', resourceFollowUp: 'What evidence supports it?',
    scenario: 'The pump failed overnight. What explains that?',
    teachBack: 'How would you explain alpha to a friend?', probe: 'What would you add?',
    review1: 'How does alpha work?', review2: 'When would you use beta?', review3: 'How would you recognize gamma?',
  };
  generate.mockResolvedValueOnce({ text: JSON.stringify(plan) });
  writeCurriculum([lesson(1, ['alpha'], { type, resources: [resourceUrl] }), lesson(2, ['beta', 'gamma'])]);
  await deliverNextLesson(TOPIC, 289, channel, new Map());
  expect(getActiveLesson(289).steps).toEqual(steps);
  expect(channel.sendMessage.mock.lastCall[1]).toContain(plan[steps[0]]);
  if (type === 'resource-drop') expect(channel.sendMessage.mock.calls[0][1]).toBe(resourceUrl);
  if (type === 'review') {
    for (const score of [1, 1, 0.1]) {
      generate.mockResolvedValueOnce({ text: `<assessment>{"score":${score}}</assessment>Feedback.` });
    }
    await answer(289, 'First answer', 'Second answer', 'Third answer');
    expect(readLearningLog()).toContain('alpha=1, beta=1, gamma=0.1');
    expect(fs.readFileSync(path.join(runtimeDir, 'practice-feedback.md'), 'utf8')).toContain('- Shaky: gamma');
  }
});

it.each([
  ['resource-drop', { resourceUrl: 'https://ocw.mit.edu/alpha', resourceQuestion: 'What did you learn?' }],
  ['teach-back', { teachBack: 'Explain alpha to a friend.' }],
])('falls back to a mini-lesson when Telegram cannot deliver %s (#289)', async (type, partial) => {
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, ...partial }) });
  writeCurriculum([lesson(1, ['alpha'], { type })]);
  await deliverNextLesson(TOPIC, 289, channel, new Map());
  expect(getActiveLesson(289).deliveryType).toBe('mini-lesson');
  expect(getActiveLesson(289).steps).toEqual(['diagnostic', 'followUp', 'application']);
});

it('sends the verified video and its written facts before the quick-mode question (#516)', async () => {
  const resourceUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90';
  const check = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('fetch', check);
  writeCurriculum([lesson(1, ['alpha'], { type: 'resource-drop', resources: [resourceUrl] })]);
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.writeFileSync(path.join(runtimeDir, 'learning.md'), '✓ ✓ ◐ ✓ ✓');
  generate.mockResolvedValueOnce({ text: JSON.stringify({
    ...PLAN, resourceUrl, resourceQuestion: 'What claim does the video make?',
    resourceSummary: 'Alpha fell from 10 to 6 when the valve opened.',
  }) });
  await deliverNextLesson(TOPIC, 289, channel, new Map());
  expect(getActiveLesson(289)).toMatchObject({ mode: 'quick', steps: ['resourceQuestion'] });
  expect(channel.sendMessage.mock.calls[0]).toEqual([289, resourceUrl, { disablePreview: false }]);
  const reply = channel.sendMessage.mock.calls[1][1];
  expect(reply).toMatch(/^<b>Text version:<\/b> Alpha fell from 10 to 6 when the valve opened\./);
  expect(reply).toContain('What claim does the video make?');
  expect(check).toHaveBeenCalledTimes(1);
});

it('starts a mini-lesson on Telegram when a video plan has no written facts (#516)', async () => {
  const resourceUrl = 'https://vimeo.com/123456';
  writeCurriculum([lesson(1, ['alpha'], { type: 'resource-drop', resources: [resourceUrl] })]);
  generate.mockResolvedValueOnce({ text: JSON.stringify({
    ...PLAN, resourceUrl, resourceQuestion: 'What did you hear?', resourceFollowUp: 'What evidence did you see?',
    resourceSummary: '   ',
  }) });
  await deliverNextLesson(TOPIC, 289, channel, new Map());
  expect(getActiveLesson(289).deliveryType).toBe('mini-lesson');
  expect(channel.sendMessage.mock.calls.flat()).not.toContain(resourceUrl);
});

it('keeps a missed retrieval opener out of the new lesson grade (#214)', async () => {
  const { markLessonComplete, readCurriculum } = await import('../../platforms/messaging/state.js');
  writeCurriculum([lesson(1, ['alpha']), lesson(2, ['beta'])]);
  markLessonComplete(TOPIC, 1, 'correct');
  getDueReviews.mockReturnValue([{ topic: TOPIC, concept: 'alpha' }]);
  await deliverNextLesson(TOPIC, 214, channel, new Map());
  generate.mockResolvedValueOnce({ text: 'wrong' }).mockResolvedValueOnce({ text: REPLY.replace('0.8', '0') });
  await answer(214, 'Private recall answer');
  while (getActiveLesson(214)) await answer(214, 'Private lesson answer');
  expect(readCurriculum(TOPIC).lessons[1].engagement).toBe('correct');
});

// #290: the model writes markdown on Telegram too; the bot converts each reply once.
describe('Telegram lesson replies from model markdown (#290)', () => {
  it('converts the tutor reply, the planned goal and the planned question', async () => {
    generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, goal: 'Why **alpha** matters', diagnostic: 'Is `alpha` *really* true under load?' }) });
    writeCurriculum([lesson(1, ['alpha'])]);
    await deliverNextLesson(TOPIC, 290, channel, new Map());
    expect(channel.sendMessage.mock.lastCall[1]).toBe('<b>Goal:</b> Why <b>alpha</b> matters\n\nIs <code>alpha</code> <i>really</i> true under load?');

    generate.mockImplementation(async (system) => (system.includes('## Current Step:')
      ? { text: '<assessment>{"understanding":"full","score":0.9,"correct":[],"missing":[]}</assessment>\nYes, **exactly** <b>so</b> & more' }
      : { text: JSON.stringify(PLAN) }));
    await answer(290, 'a first answer');
    expect(channel.sendMessage.mock.lastCall[1]).toContain('Yes, <b>exactly</b> &lt;b&gt;so&lt;/b&gt; &amp; more');
    // History keeps the model's own words, not the converted HTML.
    expect(getActiveLesson(290).history.some((m) => m.content?.includes('**exactly**'))).toBe(true);
  });

  it('shows a multiple-choice diagnostic hint as italics, converted', async () => {
    generate.mockResolvedValueOnce({ text: JSON.stringify({ ...PLAN, exerciseFormat: 'mc', mcOptions: [{ text: 'One' }, { text: 'Two <3' }] }) });
    writeCurriculum([lesson(1, ['alpha'])]);
    await deliverNextLesson(TOPIC, 291, channel, new Map());
    const message = channel.sendMessage.mock.lastCall[1];
    expect(message).toContain('1. One\n\n2. Two &lt;3');
    expect(message).toContain('<i>Reply with a number, or answer in your own words.</i>');
    expect(message).not.toContain('*');
  });

  it('delivers a reply past the limit as whole-tag parts, the question last', async () => {
    generate.mockResolvedValueOnce({ text: JSON.stringify(PLAN) });
    writeCurriculum([lesson(1, ['alpha'])]);
    await deliverNextLesson(TOPIC, 292, channel, new Map());
    generate.mockImplementation(async (system) => (system.includes('## Current Step:')
      ? { text: `<assessment>{"understanding":"full","score":0.9,"correct":[],"missing":[]}</assessment>\n**${'word '.repeat(1_100).trim()}** [link](https://example.com/a)` }
      : { text: JSON.stringify(PLAN) }));
    channel.sendMessage.mockClear();
    await answer(292, 'a first answer');
    const parts = channel.sendMessage.mock.calls.map(([, text]) => text);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(4096);
      expect((part.match(/<b>/g) ?? []).length).toBe((part.match(/<\/b>/g) ?? []).length);
    }
  });

  it('asks the model for markdown when a student wants to go deeper', async () => {
    generate.mockResolvedValueOnce({ text: JSON.stringify(PLAN) });
    writeCurriculum([lesson(1, ['alpha'])]);
    await deliverNextLesson(TOPIC, 293, channel, new Map());
    generate.mockImplementationOnce(async () => ({ text: 'Think of **alpha** as a foundation.' }));
    await answer(293, 'go deeper');
    const prompt = generate.mock.lastCall[0];
    expect(prompt).toContain('Write Markdown, never HTML');
    expect(prompt).not.toContain('Telegram HTML');
    expect(channel.sendMessage.mock.lastCall[1]).toBe('Think of <b>alpha</b> as a foundation.');
  });
});
