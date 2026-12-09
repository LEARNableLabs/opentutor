/**
 * Inline button callback handler.
 * Handles suggested lesson answers, flashcard reviews, and onboarding choices.
 */

import { getActiveLesson, handleLessonAnswer } from './lesson.js';
import { suggestedAnswers } from '../../lib/core/answer-options.js';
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

  if (usesSharedLessons(chatId)) {
    if (callbackQuery.from?.id !== chatId) return;
    if (data.startsWith('sl:')) {
      if (getActiveLesson(chatId)) return channel.sendMessage(chatId, 'That question has passed. Answer the latest one.');
      return handleLessonAnswer('', chatId, channel, { callbackData: data, messageId });
    }
    if (!data.startsWith('ans:') && isScopedLessonChat(chatId)) return;
  }

  // Suggested answer option tapped during Socratic lesson
  if (data.startsWith('ans:')) {
    const match = data.match(/^ans:([a-f0-9]{8}):(\w+):(\d+)$/);
    const passed = async () => {
      try { await channel.editMessageButtons(chatId, messageId, []); } catch {}
      await channel.sendMessage(chatId, 'That question has passed. Answer the latest one, by tapping or in your own words.');
    };
    // Buttons from before lesson ids carry topic and day instead: they belong to a lesson that has moved on.
    if (!match) return passed();
    const [, lessonId, step, index] = match;
    const active = getActiveLesson(chatId);
    if (!active) {
      await channel.sendMessage(chatId, "That lesson has ended. Type /next for a new one.");
      return;
    }
    // A button answers only the question it came with: after a typed answer the old buttons stay on
    // screen, and a tap there must not answer whatever the lesson asks now (#259).
    if (active.id !== lessonId || active.steps?.[active.step] !== step) return passed();
    // The same cleaned list the buttons were built from (#255), so a tap sends what it showed.
    const options = suggestedAnswers(active.plan, step);
    const choice = Number(index);
    const answerText = options?.[choice];
    if (!answerText) return passed();
    try { await channel.editMessageButtons(chatId, messageId, []); } catch {}
    if (getActiveLesson(chatId) !== active) return true;
    return handleLessonAnswer(answerText, chatId, channel, choice);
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
