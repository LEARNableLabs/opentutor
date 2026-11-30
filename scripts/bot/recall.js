import { getState } from '../../api/_lib/init.js';
import { recordLearningEvents } from '../../lib/core/learning-events.js';
import { recallEvent } from '../../lib/core/recall.js';
import { readCurriculum, updateProgress } from './state.js';
import { recordReview } from './spaced-repetition.js';

export async function recordBotRecall(id, { topic, concept, grade, source, now }) {
  try {
    // #214: The bot's teaching history lives in the shared workspace; use the unnamed event scope too.
    const curriculum = concept ? readCurriculum(topic) : null;
    const event = recallEvent(`telegram:${id}`, { topic, concept, grade, surface: 'telegram', source, curriculum, now });
    await recordLearningEvents(await getState(), event);
  } catch {
    console.error('[learning-events] Could not record bot recall.');
  }
}

export function recordCardAnswer(card, grade, source = card.source ?? 'poll') {
  const now = Date.now();
  if (grade == null || card.schedule === false) {
    // #214: Ungraded cards and extra quiz questions are observed without advancing the schedule.
    updateProgress((p) => { p.review_cards = p.review_cards.filter(({ id }) => id !== card.id); });
  } else {
    recordReview(card.topic, card.concept, grade === 1 ? 'easy' : 'wrong', card.id);
  }
  return recordBotRecall(`card:${card.id}`, { topic: card.topic, concept: card.concept, grade, source, now });
}
