// #457: the bot reacts to the student's message and quotes it, against a fake Telegram API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/context.js', () => ({
  buildChatPrompt: vi.fn(() => ({ system: 'chat', model: 'cheap', outputMode: 'student' })),
}));
vi.mock('../../platforms/messaging/session.js', () => ({ appendMessage: vi.fn(), getRecentHistory: vi.fn(() => []) }));
vi.mock('../../platforms/messaging/commands.js', () => ({ handleCommand: vi.fn(), isCommand: vi.fn(() => false) }));
vi.mock('../../platforms/messaging/onboarding.js', () => ({ handleOnboarding: vi.fn(), isOnboarding: vi.fn(() => false) }));
vi.mock('../../platforms/messaging/lesson.js', () => ({ getActiveLesson: vi.fn(() => null), handleLessonAnswer: vi.fn() }));
vi.mock('../../platforms/messaging/state.js', () => ({
  appendMemory: vi.fn(), isGroupChat: vi.fn(() => false), addGroupMember: vi.fn(),
  findReviewCard: vi.fn(), findSharedReviewCard: vi.fn(),
}));
vi.mock('../../platforms/messaging/shared-lesson-state.js', () => ({
  getSharedReviewState: vi.fn(), isScopedLessonChat: vi.fn(() => false),
  // #479: The router checks shared groups first, even in a fixture for legacy chats.
  usesSharedGroup: vi.fn(() => false), usesSharedLessons: vi.fn(() => false), LegacyLessonStateError: class extends Error {},
}));
vi.mock('../../platforms/messaging/recall.js', () => ({ recordCardAnswer: vi.fn() }));
vi.mock('../../platforms/messaging/voice.js', () => ({ readVoice: vi.fn() }));
vi.mock('../../platforms/messaging/logger.js', () => ({
  runWithReqId: (fn) => fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { route } from '../../platforms/messaging/router.js';
import { generate } from '../../platforms/messaging/claude.js';
import { handleLessonAnswer, getActiveLesson } from '../../platforms/messaging/lesson.js';
import { readVoice } from '../../platforms/messaging/voice.js';
import { isGroupChat } from '../../platforms/messaging/state.js';
import { TelegramChannel } from '../../platforms/messaging/channels/telegram.js';
import { reactToResult } from '../../platforms/messaging/ack.js';
import { log } from '../../platforms/messaging/logger.js';

let calls;
let failing;
const realFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  failing = new Set();
  globalThis.fetch = vi.fn(async (url, init) => {
    const method = String(url).split('/').pop();
    const body = JSON.parse(init.body);
    calls.push({ method, body });
    if (failing.has(method)) {
      return { json: async () => ({ ok: false, error_code: 400, description: `Bad Request: ${method} refused` }) };
    }
    return { json: async () => ({ ok: true, result: { message_id: 900 } }) };
  });
});
afterEach(() => { globalThis.fetch = realFetch; });

const channel = () => new TelegramChannel({ token: 't', chatId: null });
const sent = () => calls.filter((c) => c.method === 'sendMessage');
const reactions = () => calls.filter((c) => c.method === 'setMessageReaction');
const text = (t, extra = {}) => ({ message: { text: t, message_id: 55, chat: { id: 7 }, from: { id: 7 }, ...extra } });

describe('reaction and quote on a chat reply (#457)', () => {
  it('reacts 👀 to the message and quotes it on the first chunk only', async () => {
    generate.mockResolvedValue({ text: '🧠 first part\n\n💡 second part\n\n❓ third part' });
    await route(text('hello'), channel(), new Map());

    expect(reactions()).toHaveLength(1);
    expect(reactions()[0].body).toEqual({ chat_id: 7, message_id: 55, reaction: [{ type: 'emoji', emoji: '👀' }] });
    expect(sent().length).toBeGreaterThan(1);
    expect(sent()[0].body.reply_parameters).toEqual({ message_id: 55, allow_sending_without_reply: true });
    for (const later of sent().slice(1)) expect(later.body.reply_parameters).toBeUndefined();
    expect(sent()[0].body.replyTo).toBeUndefined();
  });

  it('still delivers the reply when the reaction fails', async () => {
    failing.add('setMessageReaction');
    generate.mockResolvedValue({ text: 'the answer' });
    await route(text('secret words'), channel(), new Map());

    expect(sent()).toHaveLength(1);
    expect(sent()[0].body.text).toBe('the answer');
    const logged = JSON.stringify(log.warn.mock.calls);
    expect(logged).not.toContain('secret words');
  });

  it('resends without the quote when Telegram refuses it, so the reply is not lost', async () => {
    let first = true;
    globalThis.fetch = vi.fn(async (url, init) => {
      const method = String(url).split('/').pop();
      const body = JSON.parse(init.body);
      calls.push({ method, body });
      if (method === 'sendMessage' && body.reply_parameters && first) {
        first = false;
        return { json: async () => ({ ok: false, error_code: 400, description: 'Bad Request: message to be replied not found' }) };
      }
      return { json: async () => ({ ok: true, result: {} }) };
    });
    generate.mockResolvedValue({ text: 'still here' });
    await route(text('hi'), channel(), new Map());

    const messages = sent();
    expect(messages).toHaveLength(2);
    expect(messages[0].body.reply_parameters).toBeDefined();
    expect(messages[1].body.reply_parameters).toBeUndefined();
    expect(messages[1].body.text).toBe('still here');
  });

  it('only uses reactions from Telegram’s set', async () => {
    const ch = channel();
    expect(await ch.react(7, 55, '🧨')).toBe(false);
    expect(reactions()).toHaveLength(0);
  });
});

describe('lesson, voice and groups (#457)', () => {
  it('quotes the lesson reply and reflects a graded answer in the reaction', async () => {
    getActiveLesson.mockReturnValue({});
    handleLessonAnswer.mockImplementation(async (_t, chatId, ch) => {
      await ch.sendMessage(chatId, 'feedback');
      await ch.sendMessage(chatId, 'next question');
      await reactToResult(ch, 0.9);
      return true;
    });
    await route(text('my answer'), channel(), new Map());

    expect(reactions().map((r) => r.body.reaction[0].emoji)).toEqual(['👀', '💯']);
    expect(sent()[0].body.reply_parameters.message_id).toBe(55);
    expect(sent()[1].body.reply_parameters).toBeUndefined();
  });

  it('maps partial and incorrect scores to 👍 and 🤔', async () => {
    const view = { inbound: { chatId: 7, messageId: 55, seen: Promise.resolve() }, react: vi.fn() };
    await reactToResult(view, 0.6);
    await reactToResult(view, 0.1);
    expect(view.react.mock.calls.map((c) => c[2])).toEqual(['👍', '🤔']);
  });

  it('reacts to the voice message and quotes it with the answer, not the transcript echo', async () => {
    readVoice.mockImplementation(async (_v, chatId, ch) => {
      await ch.sendMessage(chatId, '🎙️ I heard: hi');
      return 'hi';
    });
    generate.mockResolvedValue({ text: 'reply to voice' });
    await route({ message: { voice: { file_id: 'f', duration: 2 }, message_id: 56, chat: { id: 7 }, from: { id: 7 } } }, channel(), new Map());

    expect(reactions()[0].body.message_id).toBe(56);
    const [echo, answer] = sent();
    expect(echo.body.reply_parameters).toBeUndefined();
    expect(answer.body.reply_parameters.message_id).toBe(56);
  });

  it('reacts in the group and never quotes a group message from a DM', async () => {
    isGroupChat.mockReturnValue(true);
    getActiveLesson.mockReturnValue({});
    handleLessonAnswer.mockImplementation(async (_t, _chatId, ch) => {
      await ch.sendMessage(1234, 'private feedback'); // the student's DM
      await ch.sendMessage(-100, 'group stats');
      return true;
    });
    await route({ message: { text: 'answer', message_id: 77, chat: { id: -100 }, from: { id: 1234 } } }, channel(), new Map());

    expect(reactions()[0].body.chat_id).toBe(-100);
    const dm = sent().find((c) => c.body.chat_id === 1234);
    const group = sent().find((c) => c.body.chat_id === -100);
    expect(dm.body.reply_parameters).toBeUndefined();
    expect(group.body.reply_parameters.message_id).toBe(77);
  });

  it('leaves scheduled pushes alone: no reply_parameters without an inbound message', async () => {
    await channel().sendMessage(7, 'Time for your lesson');
    expect(sent()[0].body.reply_parameters).toBeUndefined();
    expect(reactions()).toHaveLength(0);
  });
});

it('sends a dev summary as plain text and omits a Telegram error that echoes the summary (#479)', async () => {
  vi.useFakeTimers();
  try {
    globalThis.fetch.mockResolvedValueOnce({
      json: async () => ({ ok: false, error_code: 500, description: 'Raw agent output: sensitive text' }),
    });
    const result = channel().sendMessage(7, '<a>literal & **text**', { plainText: true });
    await vi.advanceTimersByTimeAsync(3000);
    await result;
    expect(sent().at(-1).body.text).toBe('<a>literal & **text**');
    expect(sent().at(-1).body.parse_mode).toBeUndefined();
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('sensitive text');
  } finally {
    vi.useRealTimers();
  }
});
