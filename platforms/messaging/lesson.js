/**
 * Telegram lesson delivery — delegates directly to the shared lessonTurn engine (#295).
 */

import { deliverSharedLesson, answerSharedLesson } from './shared-lesson.js';

export async function deliverNextLesson(topicSlug, chatId, channel, skills, telegramGroupId, options) {
  return deliverSharedLesson(topicSlug, chatId, channel, skills, telegramGroupId, options);
}

export async function handleLessonAnswer(text, chatId, channel, options) {
  return answerSharedLesson(text, chatId, channel, options);
}
