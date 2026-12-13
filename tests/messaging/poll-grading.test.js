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
  process.env.TELEGRAM_CHAT_ID = '42';
  process.env.BOT_SHARED_LESSONS = '0'; // #295 Phase 1: legacy poll-card path (shared tests stub '1' explicitly)
  return dir;
});

vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/helpers.js', async (importOriginal) => ({ ...(await importOriginal()), sleep: async () => {} }));
vi.mock('../../platforms/messaging/logger.js', () => {
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  return { log, logger: log, runWithReqId: (fn) => fn() };
});

const { generate } = await import('../../platforms/messaging/claude.js');
const { route } = await import('../../platforms/messaging/router.js');
const { getState } = await import('../../api/_lib/init.js');
const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
const { completeLesson } = await import('../../lib/core/lesson-completion.js');
const { progressView } = await import('../../lib/core/progress-stats.js');
const { completionsFile, recordCompletion } = await import('../../lib/core/progress.js');
const { PATHS } = await import('../../platforms/messaging/config.js');
const { deliverFlashcards } = await import('../../platforms/messaging/flashcard.js');
const { readProgress, updateProgress, markLessonComplete, rememberReviewCard, findReviewCard } = await import('../../platforms/messaging/state.js');
const { registerConcept } = await import('../../platforms/messaging/spaced-repetition.js');

const STUDENT = 42; // a private chat: its id is the student's own
const TOPIC = 'game-theory';
const CONCEPT = 'Nash equilibrium';
// #548: review dates are calendar days in the bot's time zone (#523), not UTC: from 7 pm in
// New York until midnight, the UTC date is already tomorrow there.
const { SCHEDULE } = await import('../../platforms/messaging/config.js');
const { dayIn } = await import('../../lib/core/calendar-day.js');
const TODAY = dayIn(SCHEDULE.timezone)(Date.now());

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

describe('owner reviews with shared lessons', () => {
  it('imports owner schedules added or updated since the original lesson migration', async () => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getState();
    const legacyOnly = 'Dominant strategy';
    const sharedNewer = 'Mixed strategy';
    state.writeKV('bot_lesson_files_v1', '1');
    due(TOPIC, legacyOnly);
    due(TOPIC, CONCEPT, { reps: 3, streak: 0, interval: 1, ease: 2.1, next_review: '2022-01-01' });
    due(TOPIC, sharedNewer, { reps: 5, next_review: '2021-01-01' });
    const legacyProgress = readProgress();
    const legacy = legacyProgress.spaced_repetition;
    state.writeProgress({
      active_topics: [TOPIC],
      history: [],
      shared_review_cards: [{ id: 'existing-card' }],
      spaced_repetition: {
        [`${TOPIC}::nash-equilibrium`]: {
          ...find(legacy, TOPIC, CONCEPT), reps: 1, interval: 30, next_review: '2022-01-20',
          last_retest_id: 'saved-retest', last_review_id: 'saved-review',
        },
        [`${TOPIC}::mixed-strategy`]: { ...find(legacy, TOPIC, sharedNewer), reps: 2, next_review: '2099-01-01' },
      },
    });
    try {
      fs.writeFileSync(PATHS.progress, '{');
      await expect.soft(deliverFlashcards(STUDENT, channel, new Map())).rejects.toThrow(
        'Invalid legacy lesson state in tutor/progress.json (SyntaxError)',
      );
      expect.soft(state.readKV('bot_lesson_schedule_v1')).toBeNull();
      fs.writeFileSync(PATHS.progress, JSON.stringify(legacyProgress));

      generate.mockResolvedValueOnce({ text: 'What is a dominant strategy?' });
      await deliverFlashcards(STUDENT, channel, new Map());
      expect.soft(channel.sendMessage).toHaveBeenCalledWith(
        STUDENT, '🔁 What is a dominant strategy?', expect.objectContaining({ markdown: true, buttons: expect.any(Array) }),
      );
      expect.soft(generate.mock.calls[0]?.[1][0].content).toContain(legacyOnly);

      const progress = state.readProgress();
      expect.soft(find(progress.spaced_repetition, TOPIC, legacyOnly)).toEqual(find(legacy, TOPIC, legacyOnly));
      expect.soft(find(progress.spaced_repetition, TOPIC, CONCEPT)).toEqual({
        ...find(legacy, TOPIC, CONCEPT), last_retest_id: 'saved-retest', last_review_id: 'saved-review',
      });
      expect.soft(find(progress.spaced_repetition, TOPIC, sharedNewer)).toMatchObject({ reps: 2, next_review: '2099-01-01' });
      expect.soft(progress.shared_review_cards).toContainEqual({ id: 'existing-card' });

      quizReply([CONCEPT, 2]);
      await send('/review');
      expect.soft(sentText()).toContain('2 concepts due');
      expect.soft(channel.sendPoll).toHaveBeenCalledTimes(1);

      due(TOPIC, sharedNewer, { reps: 6, next_review: '2099-02-01' });
      await getSharedLessonState(STUDENT);
      expect(find(state.readProgress().spaced_repetition, TOPIC, sharedNewer)).toMatchObject({ reps: 2, next_review: '2099-01-01' });
    } finally {
      state.deleteKV('bot_lesson_schedule_v1');
      state.deleteKV('bot_lesson_files_v1');
      state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ['poll', 'legacy-poll', false],
    ['flashcard button', 'f1a5ca4d', true],
  ])('applies a pre-upgrade %s to the owner’s shared schedule once', async (_kind, id, scheduleAlreadyImported) => {
    const state = await getState();
    state.writeKV('bot_lesson_files_v1', '1');
    due(TOPIC, CONCEPT);
    rememberReviewCard(id, { chatId: STUDENT, topic: TOPIC, concept: CONCEPT, correctIndex: 2 });
    // Other chats' cards still belong to the filesystem store.
    rememberReviewCard('other-poll', { chatId: 99, topic: TOPIC, concept: CONCEPT, correctIndex: 2 });
    const answer = scheduleAlreadyImported ? () => tap(`fc::${id}::correct`) : () => answerPoll(id, [2]);
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    try {
      if (scheduleAlreadyImported) await getSharedLessonState(STUDENT);
      await answerPoll(id, [2], 99);
      expect.soft(record(CONCEPT).reps).toBe(0);
      await Promise.all([answer(), answer()]);
      await answer();
      const progress = state.readProgress();
      expect.soft(find(progress.spaced_repetition, TOPIC, CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
      expect.soft(find(progress.spaced_repetition, TOPIC, CONCEPT)?.next_review > TODAY).toBe(true);
      expect.soft(record(CONCEPT).reps).toBe(0);
      expect.soft(progress.shared_review_cards).toEqual([]);
      expect.soft(findReviewCard('other-poll')).not.toBeNull();
      expect.soft(await state.readLearningEvents()).toHaveLength(1);
    } finally {
      state.deleteKV('bot_lesson_schedule_v1');
      state.deleteKV('bot_lesson_files_v1');
      state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  async function completeSharedLesson(state) {
    const curriculum = await state.readCurriculum(TOPIC);
    await state.updateProgress((p) => { p.active_topics = [TOPIC]; });
    vi.setSystemTime(new Date(Date.now() - 8 * 86_400_000));
    try {
      await completeLesson({
        state, topicSlug: TOPIC, lesson: curriculum.lessons[1],
        session: { history: [{ role: 'user', content: 'Fixture answer' }], assessments: [] },
      });
    } finally {
      vi.useRealTimers();
    }
  }

  it.each([
    ['/quiz', false],
    ['/quiz game-theory', true],
  ])('updates the shared schedule for %s', async (command, hasLegacyProgress) => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getSharedLessonState(STUDENT);
    try {
      await completeSharedLesson(state);
      await state.markLessonComplete(TOPIC, 1, 'correct');
      if (hasLegacyProgress) {
        due(TOPIC, CONCEPT);
        markLessonComplete(TOPIC, 1);
        markLessonComplete(TOPIC, 2);
      }
      quizReply([CONCEPT, 2]);
      await send(command);
      expect.soft(channel.sendPoll).toHaveBeenCalledTimes(1);
      await answerPoll('poll-1', [2]);
      expect(find((await state.readProgress()).spaced_repetition, TOPIC, CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
      expect(record(CONCEPT)?.reps).toBe(hasLegacyProgress ? 0 : undefined);
    } finally {
      await state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it('finds a newly due concept via /review and consumes its poll only once', async () => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getSharedLessonState(STUDENT);
    try {
      await completeSharedLesson(state);
      quizReply([CONCEPT, 2]);
      await send('/review game-theory');
      expect.soft(sentText()).toContain('Spaced review');
      expect.soft(channel.sendPoll).toHaveBeenCalledTimes(1);
      expect.soft(await progressView(state)).not.toHaveProperty('shared_review_cards');
      await answerPoll('poll-1', [2], 99);
      expect.soft(find((await state.readProgress()).spaced_repetition, TOPIC, CONCEPT).reps).toBe(0);
      await Promise.all([answerPoll('poll-1', [2]), answerPoll('poll-1', [2])]);
      expect(find((await state.readProgress()).spaced_repetition, TOPIC, CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
      expect(record(CONCEPT)).toBeUndefined();
    } finally {
      await state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it('delivers a due shared flashcard and updates the shared schedule on a button tap', async () => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getSharedLessonState(STUDENT);
    try {
      await completeSharedLesson(state);
      generate.mockResolvedValue({ text: 'What is a Nash equilibrium?' });
      await deliverFlashcards(STUDENT, channel, new Map());
      expect(channel.sendMessage).toHaveBeenCalledWith(
        STUDENT, '🔁 What is a Nash equilibrium?', expect.objectContaining({ buttons: expect.any(Array) }),
      );
      const [[gotIt]] = channel.sendMessage.mock.lastCall[2].buttons;
      await Promise.all([tap(gotIt.callback_data), tap(gotIt.callback_data)]);
      expect(find((await state.readProgress()).spaced_repetition, TOPIC, CONCEPT)).toMatchObject({ reps: 1, streak: 1 });
      expect(record(CONCEPT)).toBeUndefined();
    } finally {
      await state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ['taught but never registered is scheduled by its graded answer', 'correct', { reps: 1, streak: 1 }],
    ['skipped stays unscheduled', 'skipped', undefined],
  ])('a shared /quiz concept whose lesson was %s', async (_case, grade, expected) => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getSharedLessonState(STUDENT);
    try {
      // As when the schedule write failed at completion: the lesson is done, its concepts untracked.
      await state.updateProgress((p) => { p.active_topics = [TOPIC]; });
      await state.markLessonComplete(TOPIC, 1, 'correct');
      await state.markLessonComplete(TOPIC, 2, grade);
      quizReply([CONCEPT, 2]);
      await send('/quiz');
      await answerPoll('poll-1', [2]);

      const progress = await state.readProgress();
      const saved = find(progress.spaced_repetition, TOPIC, CONCEPT);
      if (expected) expect(saved).toMatchObject(expected);
      else expect(saved).toBeUndefined();
      expect(progress.shared_review_cards).toEqual([]);
    } finally {
      await state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it('a recovered retest does not overwrite a later flashcard review', async () => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getSharedLessonState(STUDENT);
    try {
      await completeSharedLesson(state);
      const answeredAt = Date.now() - 2 * 86_400_000;
      generate.mockResolvedValue({ text: 'What is a Nash equilibrium?' });
      await deliverFlashcards(STUDENT, channel, new Map());
      const [[gotIt]] = channel.sendMessage.mock.lastCall[2].buttons;
      await tap(gotIt.callback_data);
      const reviewed = find((await state.readProgress()).spaced_repetition, TOPIC, CONCEPT);

      const curriculum = await state.readCurriculum(TOPIC);
      await completeLesson({
        state, topicSlug: TOPIC, lesson: curriculum.lessons[0],
        session: {
          id: 'recovered', history: [], assessments: [],
          retrievalReview: { concept: CONCEPT, quality: 'wrong', answeredAt },
        },
      });

      expect(find((await state.readProgress()).spaced_repetition, TOPIC, CONCEPT)).toEqual(reviewed);
    } finally {
      await state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it('defers the owner migration until a legacy lesson in flight has finished', async () => {
    const { deliverNextLesson, handleLessonAnswer, getActiveLesson, clearActiveLesson } = await import('../../platforms/messaging/lesson.js');
    const state = await getState();
    for (const key of ['bot_lesson_files_v1', 'bot_lesson_schedule_v1']) state.deleteKV(key);
    state.writeProgress({ active_topics: [], history: [] });
    due(TOPIC, CONCEPT);
    generate.mockResolvedValueOnce({ text: JSON.stringify({ diagnostic: 'What is a dominant strategy?', followUp: 'Why?', application: 'Give an example.' }) });
    await deliverNextLesson(TOPIC, STUDENT, channel, new Map()); // flag off: a filesystem lesson
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    try {
      // The upgraded bot reads the owner's state before the lesson is answered.
      await send('/progress');
      await send('/topics');
      await send('/review');
      expect.soft(sentText()).toContain('Game Theory');
      expect.soft(state.readKV('bot_lesson_files_v1')).toBeNull();
      expect.soft(state.readKV('bot_lesson_schedule_v1')).toBeNull();

      generate.mockReset();
      generate
        .mockResolvedValueOnce({ text: 'easy' })
        .mockResolvedValueOnce({ text: '<assessment>{"score":0.9}</assessment>Good.' });
      await handleLessonAnswer('A stable outcome nobody leaves alone', STUDENT, channel);
      await handleLessonAnswer('skip', STUDENT, channel);
      expect(getActiveLesson(STUDENT)).toBeNull();

      const shared = await getSharedLessonState(STUDENT);
      expect.soft(find((await shared.readProgress()).spaced_repetition, TOPIC, CONCEPT)).toEqual(record(CONCEPT));
      expect.soft(record(CONCEPT).reps).toBeGreaterThan(0);
      expect.soft((await shared.readCurriculum(TOPIC)).lessons[0].status).toBe('completed');
      expect.soft(await shared.readDomainFile(TOPIC, 'learning.md')).toContain('Day 1');
    } finally {
      clearActiveLesson(STUDENT);
      state.deleteKV('bot_lesson_schedule_v1');
      state.deleteKV('bot_lesson_files_v1');
      state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });

  it('ignores a stale filesystem schedule after the shared concept has been reviewed', async () => {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
    const state = await getSharedLessonState(STUDENT);
    try {
      due(TOPIC, CONCEPT);
      await completeSharedLesson(state);
      await state.updateProgress((p) => {
        for (const record of Object.values(p.spaced_repetition)) record.next_review = '2099-01-01';
      });
      quizReply([CONCEPT, 2]);
      await send('/review');
      await deliverFlashcards(STUDENT, channel, new Map());

      expect(generate).not.toHaveBeenCalled();
      expect(sentText()).toContain('Nothing due for review');
      expect(record(CONCEPT).next_review).toBe('2020-01-01');
    } finally {
      await state.writeProgress({ active_topics: [], history: [] });
      vi.unstubAllEnvs();
    }
  });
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
    const restarted = await import('../../platforms/messaging/router.js');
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
  const { deliverNextLesson, handleLessonAnswer } = await import('../../platforms/messaging/lesson.js');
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
