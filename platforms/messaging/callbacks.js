/**
 * Inline button callback handler.
 * Handles suggested lesson answers, flashcard reviews, and onboarding choices.
 */

import { handleLessonAnswer } from './lesson.js';
import { log } from './logger.js';
import { usesSharedLessons, isScopedLessonChat } from './shared-lesson-state.js';

export async function handleCallback(callbackQuery, channel, skills) {
  const cbId = callbackQuery.id;
  const data = callbackQuery.data;
  const chatId = callbackQuery.message?.chat?.id;
  const messageId = callbackQuery.message?.message_id;

  if (!chatId || !data) {
    await channel.answerCallback(cbId);
    return;
  }

  log.info({ callback: data, user_id: chatId }, 'callback received');
  await channel.answerCallback(cbId);

  // The intro card's buttons (#623), each the same as typing its command.
  if (data.startsWith('go:')) {
    if (!usesSharedLessons(chatId) || callbackQuery.from?.id !== chatId) return;
    const { handleIntroButton } = await import('./intro.js');
    return handleIntroButton(data.slice(3), chatId, channel, skills);
  }

  if (usesSharedLessons(chatId)) {
    if (callbackQuery.from?.id !== chatId) return;
    if (data.startsWith('sl:')) {
      return handleLessonAnswer('', chatId, channel, { callbackData: data, messageId });
    }
    if (isScopedLessonChat(chatId)) return;
    if (data.startsWith('mc:')) {
      const { handleMissingCourseButton } = await import('./shared-lesson.js');
      return handleMissingCourseButton(data, chatId, channel, skills, messageId);
    }
  }

  // Legacy ans: buttons from pre-#295 lessons have expired.
  if (data.startsWith('ans:')) {
    try { await channel.editMessageButtons(chatId, messageId, []); } catch {}
    await channel.sendMessage(chatId, 'That question has passed. Type /next to see your current question.');
    return;
  }

  // Flashcard callbacks
  if (data.startsWith('fc::')) {
    const { handleFlashcardCallback } = await import('./flashcard.js');
    return handleFlashcardCallback(data, chatId, channel, messageId);
  }

  // Only numbered choices are still issued during onboarding (#294).
  if (data.startsWith('ot_')) {
    const { handleOnboardingCallback, isOnboarding } = await import('./onboarding.js');
    if (!isOnboarding()) {
      await channel.sendMessage(chatId, 'That choice belongs to an older question.');
      return;
    }
    try {
      await channel.editMessageButtons(chatId, messageId, []);
    } catch { /* old message */ }
    return handleOnboardingCallback(data, chatId, channel, skills);
  }
}
