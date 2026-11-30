import { vi, describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Quiz polls and flashcard buttons reach spaced review (#294), driven through the router with a
// fake channel. State is real and isolated by OPENTUTOR_DATA_DIR; the LLM is replaced, the logger
// silenced and the pause between polls skipped.

const DATA_DIR = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-polls-'));
  process.env.OPENTUTOR_DATA_DIR = dir;
  return dir;
});

vi.mock('../../scripts/bot/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../scripts/bot/helpers.js', async (importOriginal) => ({ ...(await importOriginal()), sleep: async () => {} }));
vi.mock('../../scripts/bot/logger.js', () => {
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  return { log, logger: log, runWithReqId: (fn) => fn() };
});

const { generate } = await import('../../scripts/bot/claude.js');
const { route } = await import('../../scripts/bot/router.js');
const { getState } = await import('../../api/_lib/init.js');
const { completionsFile, recordCompletion } = await import('../../lib/core/progress.js');
const { PATHS } = await import('../../scripts/bot/config.js');
const { deliverFlashcards } = await import('../../scripts/bot/flashcard.js');
const { readProgress, updateProgress, markLessonComplete, rememberReviewCard, findReviewCard } = await import('../../scripts/bot/state.js');
const { registerConcept } = await import('../../scripts/bot/spaced-repetition.js');

const STUDENT = 42; // a private chat: its id is the student's own
const TOPIC = 'game-theory';
const CONCEPT = 'Nash equilibrium';
const TODAY = new Date().toISOString().split('T')[0];

const channel = {
  sendMessage: vi.fn(async () => ({ message_id: 1 })),
  sendTyping: vi.fn(),
  sendPoll: vi.fn(async (chatId, question, options, quiz = {}) => {
    // Like Telegram: a poll with fewer than two options, or a quiz whose right answer is not one of
    // its options, is refused.
    if (options.length < 2) throw new Error('Telegram sendPoll: Bad Request: poll must have at least 2 option');
    if (quiz.correctOptionId !== undefined && options[quiz.correctOptionId] === undefined) throw new Error('Telegram sendPoll: Bad Request: wrong correct option id');
    return { message_id: 2, poll: { id: `poll-${channel.sendPoll.mock.calls.length}` } };
  }),
  answerCallback: vi.fn(),
  editMessageButtons: vi.fn(),
};

const send = (text, via = route) => via({ message: { text, chat: { id: STUDENT }, from: { id: STUDENT } } }, channel, new Map());
const answerPoll = (poll_id, option_ids, user = STUDENT, via = route) => via({ poll_answer: { poll_id, user: { id: user }, option_ids } }, channel, new Map());
const tap = (data) => route({ callback_query: { id: 'cb', data, from: { id: STUDENT }, message: { chat: { id: STUDENT }, message_id: 9 } } }, channel, new Map());
const find = (records, topic, concept) => Object.values(records || {}).find((r) => r.topic === topic && r.concept === concept);
const record = (concept, topic = TOPIC) => find(readProgress().spaced_repetition, topic, concept);
const sentText = () => channel.sendMessage.mock.calls.map(([, text]) => text).join('\n');

function due(topic, concept, fields = {}) {
  registerConcept(topic, concept);
  updateProgress((p) => {
    Object.assign(find(p.spaced_repetition, topic, concept), { next_review: '2020-01-01', ...fields });
    p.active_topics = [TOPIC];
  });
}

// Each question: [concept, correct option, topic]
function quizReply(...questions) {
  generate.mockResolvedValue({ text: JSON.stringify(questions.map(([concept, correct, topic = TOPIC]) => ({
    question: `About ${concept}?`, topic, concept, options: ['a', 'b', 'c', 'd'], correct, explanation: 'Because.',
  }))) });
}

beforeEach(async () => {
  const store = await getState();
  store.db.exec('DELETE FROM learning_events');
  vi.clearAllMocks();
  generate.mockReset();
  for (const file of ['progress.json', 'completions.json']) fs.rmSync(path.join(DATA_DIR, 'workspace', 'tutor', file), { force: true });
  const topicDir = path.join(DATA_DIR, 'domains', TOPIC);
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(path.join(topicDir, 'curriculum.json'), JSON.stringify({
    topic: 'Game Theory', slug: TOPIC,
    lessons: [
      { lesson: 1, title: 'Strategies', concepts: ['dominant strategy'], status: 'pending' },
      { lesson: 2, title: 'Equilibria', concepts: [CONCEPT, 'dominant strategy'], status: 'pending' },
    ],
  }));
});

afterAll(async () => {
  (await getState()).close();
  delete process.env.OPENTUTOR_DATA_DIR;
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

describe('quiz poll answers reach spaced review', () => {
  it('a correct answer reschedules the concept', async () => {
    due(TOPIC, CONCEPT);
    quizReply([CONCEPT, 2]);
    await send('/review');
    expect(channel.sendPoll).toHaveBeenCalledTimes(1);

    await answerPoll('poll-1', [2]);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
    expect(record(CONCEPT).next_review > TODAY).toBe(true); // no longer due
  });

  it('a wrong answer resets its interval', async () => {
    due(TOPIC, CONCEPT, { interval: 10, streak: 3 });
    quizReply([CONCEPT, 2]);
    await send('/review');

    await answerPoll('poll-1', [0]);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, interval: 1, streak: 0 });
  });

  it('a /quiz question grades the lesson concept it names', async () => {
    registerConcept(TOPIC, CONCEPT);
    updateProgress((p) => { p.active_topics = [TOPIC]; });
    markLessonComplete(TOPIC, 1);
    markLessonComplete(TOPIC, 2);
    quizReply(['nash EQUILIBRIUM', 1]); // named with different case

    await send('/quiz');
    expect(generate.mock.calls[0][0]).toContain(CONCEPT); // the prompt lists the concepts to name
    await answerPoll('poll-1', [1]);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
  });

  it('grades a concept once per quiz, and never a concept the quiz did not list', async () => {
    due(TOPIC, CONCEPT);
    quizReply([CONCEPT, 1], [CONCEPT, 2], ['something it made up', 0]);
    await send('/review');
    expect(channel.sendPoll).toHaveBeenCalledTimes(3);

    for (const [poll, option] of [['poll-1', 1], ['poll-2', 0], ['poll-3', 0]]) await answerPoll(poll, [option]);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 }); // poll-1, answered right
  });

  it('skips a question whose right answer is not one of its options, and sends the rest', async () => {
    due(TOPIC, CONCEPT);
    quizReply([CONCEPT, undefined], [CONCEPT, null], [CONCEPT, 7], [CONCEPT, 1]);
    await send('/review');
    expect(channel.sendPoll).toHaveBeenCalledTimes(1);

    await answerPoll('poll-1', [1]);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
  });

  it('skips a poll Telegram refuses, and sends the rest', async () => {
    due(TOPIC, CONCEPT);
    generate.mockResolvedValue({ text: JSON.stringify([
      { question: 'One option?', topic: TOPIC, concept: CONCEPT, options: ['only'], correct: 0 },
      { question: 'Two options?', topic: TOPIC, concept: CONCEPT, options: ['a', 'b'], correct: 1 },
    ]) });
    await send('/review');

    await answerPoll('poll-2', [1]);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
    expect(sentText()).not.toMatch(/couldn't build that quiz/);
  });

  it.each([
    ['no question has a right answer', [{ options: ['a', 'b'], correct: null }, { options: ['a', 'b'], correct: 7 }]],
    ['Telegram refuses every question', [{ options: ['only'], correct: 0 }]],
  ])('says so when %s', async (_case, questions) => {
    due(TOPIC, CONCEPT);
    generate.mockResolvedValue({ text: JSON.stringify(questions.map((q) => ({ question: 'Q?', topic: TOPIC, concept: CONCEPT, ...q }))) });

    await send('/review');

    expect(sentText()).toMatch(/couldn't build that quiz/);
  });

  it('grades the topic a question names when two due concepts share a name', async () => {
    due(TOPIC, 'Bias');
    due('statistics', 'Bias');
    quizReply(['Bias', 0, 'statistics']);
    await send('/review');

    await answerPoll('poll-1', [0]);

    expect(record('Bias', 'statistics')).toMatchObject({ reps: 1 });
    expect(record('Bias', TOPIC)).toMatchObject({ reps: 0 });
  });

  it('grades the student once, however often the answer arrives and whoever else votes', async () => {
    due(TOPIC, CONCEPT);
    quizReply([CONCEPT, 2]);
    await send('/review');

    await answerPoll('poll-1', [2], 99); // someone else, on a forwarded copy
    await answerPoll('poll-1', [2]);
    await answerPoll('poll-1', [2]); // Telegram delivers it again after a restart

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
  });

  it.each([
    ['an unknown poll', 'poll-404', [2], STUDENT],
    ['a retracted vote', 'poll-1', [], STUDENT],
    ['someone other than the student it was sent to (a group, a forwarded poll)', 'poll-1', [2], 99],
  ])('ignores %s', async (_case, pollId, options, user) => {
    due(TOPIC, CONCEPT);
    quizReply([CONCEPT, 2]);
    await send('/review');
    const before = record(CONCEPT);

    await answerPoll(pollId, options, user);

    expect(record(CONCEPT)).toEqual(before);
    expect(channel.sendMessage).not.toHaveBeenCalledWith(STUDENT, expect.stringContaining('Something went wrong'));
  });

  it('remembers a poll across a restart between sending and answering', async () => {
    due(TOPIC, CONCEPT);
    quizReply([CONCEPT, 2]);
    await send('/review');

    vi.resetModules(); // a fresh bot: nothing survives but what is on disk
    const restarted = await import('../../scripts/bot/router.js');
    await answerPoll('poll-1', [2], STUDENT, restarted.route);

    expect(record(CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
  });

  it('keeps only the newest 300 cards', () => {
    for (let i = 0; i <= 300; i++) rememberReviewCard(`card-${i}`, { chatId: STUDENT, topic: TOPIC, concept: `c${i}`, correctIndex: 0 });

    expect(findReviewCard('card-0')).toBeNull();
    expect(findReviewCard('card-1')).toMatchObject({ concept: 'c1' });
    expect(findReviewCard('card-300')).toMatchObject({ concept: 'c300' });
  });
});

describe('flashcards', () => {
  it.each([
    ['is graded', 1, 1, { reps: 1, streak: 1 }],
    ['whose right answer is not an index is not graded', '1', 1, { reps: 0 }],
    ['with no right answer is not graded on a made-up one', undefined, 0, { reps: 0 }],
    ['with a null right answer is not graded on a made-up one', null, 0, { reps: 0 }],
    ['whose right answer is not one of its options still goes out, ungraded', 7, 0, { reps: 0 }],
  ])('a flashcard poll %s', async (_case, correct, option, expected) => {
    due(TOPIC, CONCEPT);
    generate.mockResolvedValue({ text: JSON.stringify({ question: 'Which one?', options: ['a', 'b', 'c', 'd'], correct }) });

    await deliverFlashcards(STUDENT, channel, new Map(), 1);
    await answerPoll('poll-1', [option]);

    expect(record(CONCEPT)).toMatchObject(expected);
  });

  it('delivers and grades later flashcards when Telegram refuses the first poll (#294)', async () => {
    const nextConcept = 'Dominant strategy';
    due(TOPIC, CONCEPT);
    due(TOPIC, nextConcept);
    generate
      .mockResolvedValueOnce({ text: JSON.stringify({ question: 'Only one option?', options: ['only'], correct: 0 }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ question: 'Two options?', options: ['a', 'b'], correct: 1 }) });

    await deliverFlashcards(STUDENT, channel, new Map(), 2);
    await answerPoll('poll-2', [1]);

    expect(channel.sendPoll).toHaveBeenCalledTimes(2);
    expect(record(CONCEPT)).toMatchObject({ reps: 0 });
    expect(record(nextConcept)).toMatchObject({ reps: 1, streak: 1 });
  });

  const LONG_TOPIC = 'history-and-philosophy-of-science-from-antiquity-to-the-present';
  const LONG_CONCEPT = 'the demarcation problem between sciences and pseudo-sciences';

  it('carry a 60-character concept whole, in at most 64 bytes of callback data', async () => {
    expect(LONG_CONCEPT).toHaveLength(60);
    due(LONG_TOPIC, LONG_CONCEPT);
    generate.mockResolvedValue({ text: 'What separates a science from a pseudoscience?' }); // no JSON: a button card

    await deliverFlashcards(STUDENT, channel, new Map(), 1);
    const [[gotIt, forgot]] = channel.sendMessage.mock.calls[0][2].buttons;
    for (const button of [gotIt, forgot]) expect(Buffer.byteLength(button.callback_data)).toBeLessThanOrEqual(64);

    await tap(gotIt.callback_data);
    await tap(gotIt.callback_data); // a second tap, before the buttons were removed

    expect(record(LONG_CONCEPT, LONG_TOPIC)).toMatchObject({ reps: 1, streak: 1 });
  });

  it('a button from before short ids fails soft', async () => {
    due(TOPIC, CONCEPT);
    const before = record(CONCEPT);

    await tap('fc::game-theory::nash-equilibrium::correct');

    expect(record(CONCEPT)).toEqual(before);
    expect(channel.editMessageButtons).toHaveBeenCalledWith(STUDENT, 9, []);
    expect(sentText()).toMatch(/expired/);
    expect(sentText()).not.toMatch(/Something went wrong/);
  });
});

it('measures each quiz and flashcard answer while scheduling one review per quiz concept (#214)', async () => {
  const state = await getState();
  teachEightDaysAgo();
  due(TOPIC, CONCEPT);
  quizReply([CONCEPT, 1], [CONCEPT, 2]);
  await send('/review');
  await answerPoll('poll-2', [0]);
  await answerPoll('poll-1', [1]);
  await answerPoll('poll-1', [1]);
  expect(record(CONCEPT).reps).toBe(1);

  due(TOPIC, CONCEPT);
  generate.mockResolvedValue({ text: 'Flashcard fixture question?' });
  await deliverFlashcards(STUDENT, channel, new Map());
  const [[gotIt]] = channel.sendMessage.mock.lastCall[2].buttons;
  await Promise.all([tap(gotIt.callback_data), tap(gotIt.callback_data)]);
  expect.soft(record(CONCEPT).reps).toBe(2);

  due(TOPIC, CONCEPT);
  generate.mockResolvedValue({ text: JSON.stringify({ question: 'Flashcard poll fixture?', options: ['a', 'b'], correct: 0 }) });
  await deliverFlashcards(STUDENT, channel, new Map());
  await answerPoll('poll-3', [1]);
  expect.soft(record(CONCEPT).reps).toBe(3);

  const rows = await state.readLearningEvents();
  expect(rows.map(({ event, data }) => ({ event, ...data }))).toEqual(expect.arrayContaining([
    ...[['quiz', 0], ['quiz', 1], ['flashcard', 1], ['flashcard', 0]].map(([source, grade]) => ({
      event: 'recall_checked', surface: 'telegram', topic: TOPIC, concept: CONCEPT, days_since_taught: 8, source, grade,
    })),
  ]));
  expect(rows).toHaveLength(4);
});

function teachEightDaysAgo() {
  vi.setSystemTime(new Date(Date.now() - 8 * 86_400_000));
  try {
    recordCompletion(completionsFile(PATHS.workspace), TOPIC, 2, 'correct');
  } finally {
    vi.useRealTimers();
  }
}

it('records the bot retrieval grade and teaching delay when its answer is accepted (#214)', async () => {
  const { deliverNextLesson, handleLessonAnswer } = await import('../../scripts/bot/lesson.js');
  teachEightDaysAgo();
  due(TOPIC, CONCEPT);
  generate
    .mockResolvedValueOnce({ text: JSON.stringify({ diagnostic: 'What is a dominant strategy?', followUp: 'Why?', application: 'Give an example.' }) })
    .mockResolvedValueOnce({ text: 'hard' })
    .mockResolvedValueOnce({ text: '<assessment>{"score":0.6}</assessment>Private fixture feedback' });

  await deliverNextLesson(TOPIC, STUDENT, channel, new Map());
  await handleLessonAnswer('Private fixture answer', STUDENT, channel);
  expect(await (await getState()).readLearningEvents()).toEqual([{
    event: 'recall_checked', occurred_at: expect.any(String),
    data: { topic: TOPIC, concept: CONCEPT, days_since_taught: 8, grade: 0.6, surface: 'telegram', source: 'retrieval' },
  }]);
});

it('records a flashcard vote with a null grade when the card has no answer key (#214)', async () => {
  teachEightDaysAgo();
  due(TOPIC, CONCEPT);
  generate.mockResolvedValue({ text: JSON.stringify({ question: 'Unkeyed fixture card?', options: ['a', 'b'] }) });

  await deliverFlashcards(STUDENT, channel, new Map());
  await answerPoll('poll-1', [0]);
  await answerPoll('poll-1', [1]);

  expect(record(CONCEPT).reps).toBe(0);
  expect(await (await getState()).readLearningEvents()).toEqual([{
    event: 'recall_checked', occurred_at: expect.any(String),
    data: { topic: TOPIC, concept: CONCEPT, days_since_taught: 8, grade: null, surface: 'telegram', source: 'flashcard' },
  }]);
});
