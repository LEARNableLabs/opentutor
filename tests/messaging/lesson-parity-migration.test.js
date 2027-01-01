import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { lessonTurn, readActiveLessonView } from '../../lib/core/lesson-turn.js';
import { TutorStore } from '../../lib/core/store.js';
import { progressView } from '../../lib/core/progress-stats.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-295-'));
const slug = 'parity';
const owner = 11;
const now = new Date('2025-04-12T12:00:00Z');
const school = {
  topic: 'Parity', slug, lessons: [1, 2, 3].map((lesson) => ({
    lesson, title: `Parity ${lesson}`, concepts: ['A new concept'], type: 'mini-lesson', status: 'pending',
  })),
};

vi.stubEnv('OPENTUTOR_DATA_DIR', data);
vi.stubEnv('TELEGRAM_CHAT_ID', String(owner));
vi.stubEnv('OPENTUTOR_LLM', 'openai');
vi.stubEnv('OPENAI_BASE_URL', 'http://model.invalid');
const { route } = await import('../../platforms/messaging/router.js');
const legacy = await import('../../platforms/messaging/state.js');
const legacySession = await import('../../platforms/messaging/session.js');
const { getSharedLessonState, getSharedReviewState } = await import('../../platforms/messaging/shared-lesson-state.js');
const { registerLessonConcepts, recordReview, getDueReviews } = await import('../../platforms/messaging/spaced-repetition.js');
legacy.writeCurriculum(slug, school);

const root = new TutorStore(process.cwd(), { domains: path.join(data, 'domains') });
const skills = new Map();
const channel = {
  sendMessage: vi.fn(), sendTyping: vi.fn(), answerCallback: vi.fn(), editMessageButtons: vi.fn(),
};
const say = (id, text) => route({ message: { chat: { id }, from: { id }, text } }, channel, skills);
const tap = (id, data) => route({
  callback_query: { id: 'test', data, from: { id }, message: { chat: { id }, message_id: 1 } },
}, channel, skills);

afterAll(() => {
  root.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(data, { recursive: true, force: true });
});

function modelAnswer(messages) {
  const answer = messages.at(-1).content;
  if (answer.startsWith('Plan a Socratic lesson')) {
    return JSON.stringify({
      goal: 'Explain a new concept', retrieval: 'Explain the older concept.',
      diagnostic: 'What does the new concept mean?', followUp: 'Give an example.',
      application: 'Apply the new concept.', commonMisconceptions: [],
    });
  }
  const score = { 'A partial recollection': 0.6, 'A misconception': 0.1 }[answer] ?? 1;
  return `<assessment>${JSON.stringify({ score, clue: 'Think about the simplest case.' })}</assessment>Feedback on ${answer}.`;
}

it('runs the same graded steps, retry, completion, learning events and SM-2 on web and Telegram (#295)', async () => {
  const chatId = 22;
  const web = root.forStudent('web-parity');
  const bot = await getSharedLessonState(chatId);
  const context = { state: web, skills, getAdapter: () => ({
    generate: async (_system, messages) => ({ text: modelAnswer(messages) }),
  }) };
  vi.stubGlobal('fetch', vi.fn(async (_url, options) => Response.json({
    choices: [{ message: { content: modelAnswer(JSON.parse(options.body).messages) } }],
  })));
  const due = { topic: slug, concept: 'older concept', reps: 1, streak: 1, interval: 1, ease: 2.5, next_review: '2025-04-12' };
  const key = `${slug}::older-concept`;
  for (const state of [web, bot]) state.writeProgress({
    active_topics: [slug], history: [], spaced_repetition: { [key]: due },
  });

  const steps = (state) => {
    const active = JSON.parse(state.readKV(`web_lesson:${slug}`));
    return active.plan ? { question: active.steps[active.step], step: active.step, retry: !!active.retry, grades: active.assessments } : null;
  };
  const schedule = (state) => Object.fromEntries(Object.entries(state.readProgress().spaced_repetition)
    .map(([concept, { last_retest_id: _id, last_lesson_id: _lessonId, ...record }]) => [concept, record]));
  const events = (state, surface) => state.readLearningEvents().map(({ data: { attempt_id, surface: actual, ...details }, ...event }) => {
    if (event.event === 'recall_checked') expect(actual).toBe(surface);
    return { ...event, data: details };
  });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  try {
    let turn = await lessonTurn(context, { topicSlug: slug });
    await say(chatId, `/next ${slug}`);
    const trace = [];
    const answers = ['A partial recollection', 'A misconception', 'A corrected answer', 'An example', 'An application'];
    for (const [index, answer] of answers.entries()) {
      const before = steps(web);
      trace.push(before.question);
      expect(steps(bot)).toEqual(before);
      const input = { topicSlug: slug, answer };
      for (const field of ['lessonId', 'step', 'revision']) input[field] = turn.body[field];
      const instant = +now + (index + 1) * 35_000;
      vi.setSystemTime(instant);
      turn = await lessonTurn(context, input);
      expect(turn.status).toBe(200);
      expect(await readActiveLessonView(web, slug)).toEqual(turn.body.done ? null : expect.objectContaining({ step: turn.body.step }));
      await say(chatId, answer);
      expect.soft(steps(bot)).toEqual(steps(web));
      expect.soft(schedule(bot)).toEqual(schedule(web));
    }
    expect(trace).toEqual(['retrieval', 'diagnostic', 'diagnostic', 'followUp', 'application']);
    expect(turn.body.done).toBe(true);
    expect(channel.sendMessage.mock.lastCall[2]?.buttons).toEqual([
      [{ text: '▶️ Next lesson', callback_data: 'go:next' }, { text: '📊 Progress', callback_data: 'go:progress' }],
    ]);
    expect(bot.readProgress().history).toEqual(web.readProgress().history);
    expect(bot.getNextLesson(slug).lesson).toBe(web.getNextLesson(slug).lesson);
    expect(bot.getNextLesson(slug).lesson).toBe(2);
    expect(bot.readDomainFile(slug, 'learning.md')).toEqual(web.readDomainFile(slug, 'learning.md'));
    expect(bot.readDomainFile(slug, 'practice-feedback.md')).toEqual(web.readDomainFile(slug, 'practice-feedback.md'));
    const webEvents = events(web, 'web');
    expect(events(bot, 'telegram')).toEqual(webEvents);
    expect(webEvents.filter(({ event }) => event === 'step_answered').map(({ data }) => [data.step, data.grade])).toEqual([
      ['retrieval', 0.6], ['diagnostic', 0.1], ['diagnostic', 1], ['followUp', 1], ['application', 1],
    ]);
    for (const event of ['lesson_started', 'recall_checked', 'lesson_completed']) {
      expect(webEvents.filter(row => row.event === event)).toHaveLength(1);
    }
    expect(schedule(bot)[key]).toMatchObject({ reps: 2, streak: 2, interval: 2, ease: 2.5, next_review: '2025-04-14' });
    expect(schedule(bot)[`${slug}::a-new-concept`]).toMatchObject({ reps: 0, next_review: '2025-04-13' });
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it('keeps legacy file progress and SQLite data, and imports an outstanding review card once (#295)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    legacy.writeProgress({ active_topics: [slug], history: [], schedule: { timezone: 'UTC', paused: true } });
    legacy.writeUser('Legacy student profile');
    vi.setSystemTime(new Date('2025-04-09T12:00:00Z'));
    registerLessonConcepts(slug, ['A new concept']);
    recordReview(slug, 'A new concept', 'hard');
    vi.setSystemTime(new Date('2025-04-11T12:00:00Z'));
    legacy.markLessonComplete(slug, 1, 'partial');
    vi.setSystemTime(now);
    legacy.markLessonComplete(slug, 2, 'correct');
    legacy.writeDomainFile(slug, 'learning.md', '## Day 2 — Parity\n- **Engagement:** correct\n');
    legacy.writeDomainFile(slug, 'practice-feedback.md', '**REVISIT** [high]: A new concept\n');
    const card = { chatId: owner, topic: slug, concept: 'A new concept', source: 'flashcard' };
    legacy.rememberReviewCard('aabbccdd', card);
    legacy.rememberReviewCard('11223344', { ...card, chatId: 33 });
    legacySession.appendMessage(owner, 'user', 'Legacy bot conversation');
    const job = root.enqueueJob('pipeline', { slug, topic: school.topic, level: 'intermediate' });
    root.startJob(job);
    root.completeJob(job);
    const existing = { topic: 'web-topic', lesson: 1, date: '2025-04-10', engagement: 'correct' };
    const before = legacy.readProgress();
    root.writeProgress({ active_topics: ['web-topic'], history: [existing, before.history[0]] });

    await say(owner, '/progress');
    const state = await getSharedReviewState(owner);
    const migrated = await progressView(state, 'UTC', +now);
    expect.soft(migrated.streak).toBe(3);
    expect.soft(channel.sendMessage.mock.lastCall[1]).toContain('Streak: 3 days');
    expect.soft(migrated.history).toEqual([existing, ...before.history]);
    expect.soft(migrated.active_topics).toEqual(expect.arrayContaining([slug, 'web-topic']));
    expect.soft(migrated.schedule).toEqual(before.schedule);
    expect(migrated).not.toHaveProperty('shared_review_cards');
    expect(migrated).not.toHaveProperty('bot_progress_merged');
    expect(state.userId).toBeNull();
    expect(state.readUser()).toBe('Legacy student profile');
    expect(legacySession.getRecentHistory(owner)).toEqual([{ role: 'user', content: 'Legacy bot conversation' }]);
    expect(state.db.prepare('SELECT status FROM jobs WHERE id = ?').get(job)).toEqual({ status: 'completed' });
    expect(state.getNextLesson(slug).lesson).toBe(3);
    expect(state.readCurriculum(slug).lessons.map(({ status, engagement }) => [status, engagement])).toEqual([
      ['completed', 'partial'], ['completed', 'correct'], ['pending', undefined],
    ]);
    for (const filename of ['learning.md', 'practice-feedback.md']) {
      expect(state.readDomainFile(slug, filename)).toBe(legacy.readDomainFile(slug, filename));
    }
    expect(getDueReviews(slug, 3, state.readProgress())).toEqual(getDueReviews(slug, 3, before));
    expect(state.readProgress().shared_review_cards).toEqual([{ id: 'aabbccdd', ...card }]);

    await tap(owner, 'fc::aabbccdd::correct');
    expect(channel.sendMessage.mock.lastCall[1]).toContain('Got it');
    const saved = state.readProgress();
    expect(saved.shared_review_cards).toEqual([]);
    expect(saved.spaced_repetition[`${slug}::a-new-concept`]).toMatchObject({ reps: 2, next_review: '2025-04-15' });
    expect(getDueReviews(slug, 3, saved)).toEqual([]);
    state.writeUser('Updated profile');
    await getSharedReviewState(owner);
    await tap(owner, 'fc::aabbccdd::correct');
    expect(channel.sendMessage.mock.lastCall[1]).toContain('expired');
    expect(state.readProgress()).toEqual(saved);
    expect(state.readUser()).toBe('Updated profile');
    expect(legacy.readUser()).toBe('Legacy student profile');
    expect(legacy.readProgress()).toEqual(before);
  } finally {
    vi.useRealTimers();
  }
});
