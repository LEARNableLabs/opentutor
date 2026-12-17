// Quiz polls in the shape the current Bot API documents (Bot API 9.6 replaced correct_option_id).
import { afterEach, expect, it, vi } from 'vitest';
import { TelegramChannel } from '../../platforms/messaging/channels/telegram.js';

afterEach(() => vi.unstubAllGlobals());

function sent() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push({ method: url.split('/').pop(), body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ ok: true, result: { message_id: 1, poll: { id: 'p1' } } }) };
  }));
  return calls;
}

it('sends a quiz poll with correct_option_ids and option objects', async () => {
  const calls = sent();
  await new TelegramChannel({ token: 't', chatId: null }).sendPoll(42, 'Which is prime?', ['4', '7', '9'], { correctOptionId: 1, explanation: '7 has no divisors but 1 and itself.' });
  const { method, body } = calls.at(-1);
  expect(method).toBe('sendPoll');
  expect(body).toMatchObject({
    chat_id: 42, type: 'quiz', is_anonymous: false,
    options: [{ text: '4' }, { text: '7' }, { text: '9' }],
    correct_option_ids: [1],
    explanation: '7 has no divisors but 1 and itself.',
  });
});

it('sends a regular poll without quiz fields', async () => {
  const calls = sent();
  await new TelegramChannel({ token: 't', chatId: null }).sendPoll(42, 'Pick one', ['a', 'b']);
  const { body } = calls.at(-1);
  expect(body.type).toBeUndefined();
  expect(body.correct_option_ids).toBeUndefined();
  expect(body.options).toEqual([{ text: 'a' }, { text: 'b' }]);
});
