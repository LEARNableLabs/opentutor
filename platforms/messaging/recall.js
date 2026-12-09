import { getState } from '../../api/_lib/init.js';
import { recordLearningEvents } from '../../lib/core/learning-events.js';
import { recallEvent } from '../../lib/core/recall.js';
import { conceptKey, registerConcepts, recordReviewResult } from '../../lib/core/spaced-repetition.js';
import { SCHEDULE } from './config.js';
import { readCurriculum, updateProgress } from './state.js';
import { recordReview } from './spaced-repetition.js';

export async function recordBotRecall(id, { topic, concept, grade, source, now }, state) {
  try {
    // #214: The bot's teaching history lives in the shared workspace; use the unnamed event scope too.
    const curriculum = concept ? (state ? await state.readCurriculum(topic) : readCurriculum(topic)) : null;
    const event = recallEvent(`telegram:${id}`, { topic, concept, grade, surface: 'telegram', source, curriculum, now });
    await recordLearningEvents(state ?? await getState(), event);
  } catch {
    console.error('[learning-events] Could not record bot recall.');
  }
}

export async function recordCardAnswer(card, grade, source = card.source ?? 'poll', state) {
  const now = Date.now();
  const graded = grade != null && card.schedule !== false;
  const quality = grade === 1 ? 'easy' : 'wrong';
  if (state) {
    // A completed lesson can lack schedules if saving them failed. Its graded answer starts one;
    // a skipped lesson's concepts stay untracked.
    let taught = false;
    if (graded && !(await state.readProgress()).spaced_repetition?.[conceptKey(card.topic, card.concept)]) {
      const key = conceptKey(card.topic, card.concept);
      taught = !!(await state.readCurriculum(card.topic))?.lessons?.some((lesson) => lesson.status === 'completed'
        && lesson.engagement !== 'skipped' && lesson.concepts?.some((c) => conceptKey(card.topic, c) === key));
    }
    let consumed;
    await state.updateProgress((p) => {
      const cards = p.shared_review_cards ?? [];
      consumed = cards.some(({ id }) => id === card.id);
      if (!consumed) return;
      p.shared_review_cards = cards.filter(({ id }) => id !== card.id);
      if (!graded) return;
      const records = (p.spaced_repetition ??= {});
      const timeZone = p.schedule?.timezone || SCHEDULE.timezone;
      if (taught) registerConcepts(records, card.topic, [card.concept], now, timeZone);
      recordReviewResult(records, card.topic, card.concept, quality, now, timeZone);
    });
    if (!consumed) return false;
  } else if (!graded) {
    // #214: Ungraded cards and extra quiz questions are observed without advancing the schedule.
    updateProgress((p) => { p.review_cards = p.review_cards.filter(({ id }) => id !== card.id); });
  } else {
    recordReview(card.topic, card.concept, quality, card.id);
  }
  await recordBotRecall(`card:${card.id}`, { topic: card.topic, concept: card.concept, grade, source, now }, state);
  return true;
}
