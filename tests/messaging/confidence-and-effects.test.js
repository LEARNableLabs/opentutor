import { vi, describe, it, expect, beforeEach } from 'vitest';

const kv = new Map();
const mockState = {
  readKV: vi.fn(async (key) => kv.get(key) ?? null),
  writeKV: vi.fn(async (key, val) => { kv.set(key, val); }),
  deleteKV: vi.fn(async (key) => { kv.delete(key); }),
  readProgress: vi.fn(async () => ({ active_topics: ['demo'], schedule: { timezone: 'UTC' } })),
  updateProgress: vi.fn(async () => {}),
};

const mockLessonTurn = vi.fn();
const mockReadActiveLessonView = vi.fn();

vi.mock('../../api/_lib/init.js', () => ({ getAdapter: vi.fn() }));
vi.mock('../../lib/core/lesson-turn.js', () => ({
  lessonTurn: (...args) => mockLessonTurn(...args),
  readActiveLessonView: (...args) => mockReadActiveLessonView(...args),
}));
vi.mock('../../platforms/messaging/shared-lesson-state.js', () => ({
  getSharedLessonState: async () => mockState,
  getTelegramStudentState: async () => null,
  isScopedLessonChat: () => false,
  validTopicSlug: (s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s),
}));
vi.mock('../../platforms/messaging/config.js', () => ({ SCHEDULE: { timezone: 'UTC' } }));
vi.mock('../../platforms/messaging/lesson-media.js', () => ({
  sendConceptPhoto: vi.fn(async () => {}),
  sendLessonGlossary: vi.fn(async () => {}),
  sendSceneCaptions: vi.fn(async () => {}),
  sendSceneAnimation: vi.fn(async () => {}),
}));
vi.mock('../../platforms/messaging/ack.js', () => ({ reactToResult: vi.fn(async () => {}) }));
vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../platforms/messaging/state.js', () => ({
  readProgress: vi.fn(() => ({ active_topics: ['demo'] })),
  updateProgress: vi.fn(),
}));

import { deliverSharedLesson, answerSharedLesson } from '../../platforms/messaging/shared-lesson.js';
import { TelegramChannel, EFFECT_CELEBRATE } from '../../platforms/messaging/channels/telegram.js';

describe('Telegram confidence buttons & milestone message effects (#623)', () => {
  let channel;

  beforeEach(() => {
    vi.clearAllMocks();
    kv.clear();
    channel = {
      sendTyping: vi.fn(async () => {}),
      sendMessage: vi.fn(async () => ({ message_id: 10 })),
      editMessageButtons: vi.fn(async () => {}),
    };
  });

  it('offers 1-5 confidence buttons when askConfidence is true and sends tapped confidence with the answer', async () => {
    const view = {
      lessonId: 'les-1',
      step: 2,
      revision: 'rev-1',
      done: false,
      askConfidence: true,
      reply: 'Apply this concept to a new case.',
      lesson: { day: 1, title: 'L1' },
    };
    mockLessonTurn.mockResolvedValueOnce({ status: 200, body: view });
    await deliverSharedLesson('demo', 123, channel, new Map());

    const sentOpts = channel.sendMessage.mock.calls.at(-1)[2];
    const confRow = sentOpts.buttons.find((row) => row.length === 5 && row[0].text === '1/5');
    expect(confRow).toBeDefined();
    expect(confRow.map((b) => b.text)).toEqual(['1/5', '2/5', '3/5', '4/5', '5/5']);

    // Tap 4/5 before answering
    kv.set('bot_active_lesson_topic', 'demo');
    mockReadActiveLessonView.mockResolvedValue(view);
    const tap4 = confRow[3].callback_data;
    await answerSharedLesson('', 123, channel, { callbackData: tap4, messageId: 10 });
    expect(channel.editMessageButtons).toHaveBeenCalledTimes(1);
    const updatedButtons = channel.editMessageButtons.mock.calls[0][2];
    const updatedConfRow = updatedButtons.find((row) => row.length === 5);
    expect(updatedConfRow[3].text).toBe('✓ 4/5');

    // Now send typed answer without explicit "4/5" text
    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: { done: true, reply: 'Nice work!', message: 'All lessons completed!', nextTopics: ['algebra'] },
    });
    await answerSharedLesson('Here is my applied explanation.', 123, channel);
    expect(mockLessonTurn).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ confidence: 4, answer: 'Here is my applied explanation.' }),
      { surface: 'telegram' },
    );

    // Course completion milestone in private chat attaches EFFECT_CELEBRATE and next-topic buttons
    const finalOpts = channel.sendMessage.mock.calls.at(-1)[2];
    expect(finalOpts.messageEffectId).toBe(EFFECT_CELEBRATE);
    expect(finalOpts.buttons).toEqual([
      [{ text: '📖 algebra', callback_data: 'go:topic:algebra' }],
      [{ text: '📊 Progress', callback_data: 'go:progress' }, { text: '➕ New topic', callback_data: 'go:add' }],
    ]);
  });

  it('shows teacher header on step 0, Next lesson + Tutor + Progress buttons after finishing a regular lesson in private chat, and omits them in groups', async () => {
    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: {
        done: false,
        step: 0,
        lessonId: 'les-t',
        reply: 'Let us begin.',
        teacher: { name: 'Elena', role: 'Game Theory teacher' },
        lesson: { day: 1, title: 'Payoffs' },
      },
    });
    await deliverSharedLesson('demo', 123, channel, new Map());
    expect(channel.sendMessage.mock.calls.at(-1)[1]).toContain('👩‍🏫 **Elena** · Game Theory teacher');

    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: { done: true, reply: 'Great wrap-up!' },
    });
    await deliverSharedLesson('demo', 123, channel, new Map());
    expect(channel.sendMessage.mock.calls.at(-1)[2].buttons).toEqual([
      [
        { text: '▶️ Next lesson', callback_data: 'go:next' },
        { text: '💬 Tutor', callback_data: 'go:debrief' },
        { text: '📊 Progress', callback_data: 'go:progress' },
      ],
    ]);

    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: { done: true, reply: 'Course done!', nextTopics: [{ slug: 'game-theory', topic: 'Game Theory' }] },
    });
    await deliverSharedLesson('demo', 123, channel, new Map());
    expect(channel.sendMessage.mock.calls.at(-1)[2].buttons[0]).toEqual([
      { text: '📖 Game Theory', callback_data: 'go:topic:game-theory' },
    ]);

    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: { done: true, reply: 'Group lesson done!' },
    });
    await deliverSharedLesson('demo', -100999, channel, new Map(), -100999);
    expect(channel.sendMessage.mock.calls.at(-1)[2].buttons).toBeUndefined();
  });

  it('does not attach messageEffectId in group chats or on skipped completions', async () => {
    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: { done: true, skipped: true, reply: 'Skipped.', nextTopics: [] },
    });
    await deliverSharedLesson('demo', 123, channel, new Map());
    expect(channel.sendMessage.mock.calls.at(-1)[2].messageEffectId).toBeUndefined();

    mockLessonTurn.mockResolvedValueOnce({
      status: 200,
      body: { done: true, reply: 'Done!', nextTopics: ['algebra'] },
    });
    await deliverSharedLesson('demo', -100999, channel, new Map(), -100999);
    expect(channel.sendMessage.mock.calls.at(-1)[2].messageEffectId).toBeUndefined();
  });

  it('TelegramChannel sends message_effect_id only in private chats and falls back to plain send if refused', async () => {
    const tg = new TelegramChannel('fake-token');
    const calls = [];
    tg._call = vi.fn(async (method, body) => {
      calls.push({ method, body: { ...body } });
      if (body.message_effect_id) throw new Error('Bad Request: EFFECT_ID_INVALID');
      return { message_id: 77 };
    });

    // Private chat: tries with message_effect_id, then falls back cleanly without it
    const res = await tg.sendMessage(123, 'Milestone!', { messageEffectId: EFFECT_CELEBRATE });
    expect(res).toEqual({ message_id: 77 });
    expect(calls).toHaveLength(2);
    expect(calls[0].body.message_effect_id).toBe(EFFECT_CELEBRATE);
    expect(calls[1].body.message_effect_id).toBeUndefined();

    // Group chat: never attaches message_effect_id
    calls.length = 0;
    await tg.sendMessage(-100555, 'Group milestone!', { messageEffectId: EFFECT_CELEBRATE });
    expect(calls).toHaveLength(1);
    expect(calls[0].body.message_effect_id).toBeUndefined();
  });
});
