/**
 * General chat handler — for non-command, non-onboarding messages.
 */

import { generate } from './claude.js';
import { buildChatPrompt } from './context.js';
import { appendMessage, getRecentHistory } from './session.js';
import { sendStructuredMessage } from './message.js';
import { keepTyping } from './typing.js';
import { getSharedViewState } from './shared-lesson-state.js';
import { readLearnerRecord } from '../../lib/core/learner-record.js';
import { log } from './logger.js';

async function privateInterests(chatId) {
  if (typeof chatId === 'number' ? chatId < 0 : String(chatId).startsWith('-')) return [];
  try {
    const state = await getSharedViewState(chatId);
    if (!state) return [];
    const record = await readLearnerRecord(state);
    return (Array.isArray(record?.context) ? record.context : [])
      .map((item) => (typeof item?.text === 'string' ? item.text.trim() : ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function handleChat(text, chatId, channel, skills) {
  log.info({ user_id: chatId }, 'chat message');
  // Show typing while generating
  await channel.sendTyping(chatId);
  const stopTyping = keepTyping(channel, chatId);

  // Log user message
  appendMessage(chatId, 'user', text);

  // Build prompt and get history (include saved private /interests so chat feels continuous)
  const interests = await privateInterests(chatId);
  const { system, model, outputMode } = buildChatPrompt(skills, { interests });
  const history = getRecentHistory(chatId);

  try {
    const response = await generate(system, history, { model, outputMode });

    // Log assistant response
    appendMessage(chatId, 'assistant', response.text);

    await sendStructuredMessage(channel, chatId, response.text, { markdown: true }); // #290
  } catch (err) {
    log.error({ err, user_id: chatId }, 'chat generation failed');
    await channel.sendMessage(chatId, 'Something went wrong — try again in a moment.');
  } finally {
    stopTyping();
  }
}
