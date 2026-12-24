/**
 * Spaced repetition for the bot: the shared SM-2 (lib/core/spaced-repetition.js, #327)
 * kept in progress.json for legacy lessons and in the shared lesson store for private lessons.
 */

import { readProgress, updateProgress } from './state.js';
import { SCHEDULE } from './config.js';
import { registerConcepts, recordReviewResult, dueConcepts, summarize } from '../../lib/core/spaced-repetition.js';

const records = (p) => (p.spaced_repetition ??= {});
// Reviews turn over on the same local day as /progress (#513).
const reviewTimeZone = (p) => p.schedule?.timezone || SCHEDULE.timezone;

/** Register a concept for spaced repetition tracking after a lesson introduces it. */
export function registerConcept(topicSlug, concept) {
  return registerLessonConcepts(topicSlug, [concept]);
}

/** Register all concepts from a lesson. */
export function registerLessonConcepts(topicSlug, concepts) {
  return updateProgress((p) => { registerConcepts(records(p), topicSlug, concepts, undefined, reviewTimeZone(p)); });
}

/** Record a review result and consume the quiz poll or flashcard in the same write (#294). */
export function recordReview(topicSlug, concept, quality, cardId) {
  return updateProgress((p) => {
    if (cardId) p.review_cards = (p.review_cards || []).filter((c) => c.id !== cardId);
    recordReviewResult(records(p), topicSlug, concept, quality, undefined, reviewTimeZone(p));
  });
}

/** Concepts due for review today, optionally for one topic. Rotates across topics when unfiltered. */
export function getDueReviews(topicSlug, limit = 3, progress = readProgress()) {
  return dueConcepts(progress.spaced_repetition ?? undefined, {
    topicSlug,
    limit,
    timeZone: reviewTimeZone(progress),
    diversify: !topicSlug,
  });
}

export function getRepetitionSummary(topicSlug, progress = readProgress()) {
  return summarize(progress.spaced_repetition ?? undefined, topicSlug, undefined, reviewTimeZone(progress));
}
