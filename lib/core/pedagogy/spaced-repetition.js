/**
 * Spaced repetition — SM-2 review scheduling, shared by the web, the bot and agents (#327).
 *
 * Pure functions over a record map (`progress.spaced_repetition`), so any store can keep it:
 * the caller reads the map, calls one of these inside updateProgress, and writes it back.
 *
 *   - First review: 1 day after learning
 *   - Second review: 3 days later
 *   - Third+: previous interval × ease
 *   - Wrong answer: interval back to 1 day, ease down
 */

import { addCalendarDays, DAY_MS, dayIn } from '../calendar-day.js';

const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
const DEFAULT_EASE = 2.5;
const dateOf = (now, timeZone) => dayIn(timeZone)(new Date(now).getTime());
const daysBetween = (from, to) => Math.floor((new Date(to) - new Date(from)) / DAY_MS);

export const conceptKey = (topicSlug, concept) => `${topicSlug}::${String(concept).toLowerCase().replace(/\s+/g, '-')}`;

/** Start tracking concepts a lesson introduced. One already tracked keeps its schedule. */
export function registerConcepts(records, topicSlug, concepts = [], now = new Date(), timeZone) {
  let today;
  for (const concept of concepts) {
    const key = conceptKey(topicSlug, concept);
    if (records[key] != null) continue;
    today ??= dateOf(now, timeZone);
    records[key] = {
      topic: topicSlug, concept, ease: DEFAULT_EASE, interval: 1, next_review: addCalendarDays(today, 1),
      reps: 0, streak: 0, first_seen: today,
    };
  }
  return records;
}

/** Apply one review result: 'easy', 'hard' or 'wrong'. An untracked concept is left alone. */
export function recordReviewResult(records, topicSlug, concept, quality, now = new Date(), timeZone) {
  const record = records[conceptKey(topicSlug, concept)];
  if (!record) return records;
  record.reps += 1;
  if (quality === 'wrong') {
    record.interval = 1;
    record.streak = 0;
    record.ease = Math.max(MIN_EASE, record.ease - 0.2);
  } else if (quality === 'hard') {
    record.interval = Math.max(1, Math.ceil(record.interval * 1.2));
    record.streak += 1;
  } else {
    record.interval = record.streak === 0 ? 1 : record.streak === 1 ? 3 : Math.ceil(record.interval * record.ease);
    record.streak += 1;
    record.ease = Math.min(MAX_EASE, record.ease + 0.1);
  }
  record.next_review = addCalendarDays(dateOf(now, timeZone), record.interval);
  record.reviewed_at = new Date(now).getTime();
  return records;
}

/** A partial or slow unaided lesson retest needs a shorter interval (#295). */
export function lessonRetestQuality(score, responseMs) {
  if (score < 0.4) return 'wrong';
  return score < 0.7 || responseMs > 30_000 ? 'hard' : 'easy';
}

/** A retrieval can be saved after its turn and retried at lesson completion. */
export function recordLessonRetest(records, topicSlug, concept, quality, attemptId, now, timeZone) {
  registerConcepts(records, topicSlug, [concept], now, timeZone);
  const record = records[conceptKey(topicSlug, concept)];
  if (attemptId && record.last_retest_id === attemptId) return;
  // A recovered answer must not overwrite a review given after it.
  if (record.reviewed_at > new Date(now ?? Date.now()).getTime()) return;
  recordReviewResult(records, topicSlug, concept, quality, now, timeZone);
  if (attemptId) record.last_retest_id = attemptId;
}

/**
 * Concepts due today or overdue, most overdue first, then weakest.
 * Saved dates keep their YYYY-MM-DD labels and become due on that local date (#513).
 * When `diversify` is true and no single `topicSlug` is requested, rotates round-robin across
 * topics with due concepts so one overdue topic cannot monopolize the review batch.
 */
export function dueConcepts(records = {}, { topicSlug, limit = 3, exclude = [], now = new Date(), timeZone, diversify = false } = {}) {
  const today = dateOf(now, timeZone);
  const skip = new Set(exclude.map((c) => conceptKey(topicSlug ?? '', c)));
  const sorted = Object.entries(records)
    .filter(([key, r]) => (!topicSlug || r.topic === topicSlug) && r.next_review <= today && !skip.has(key))
    .map(([, r]) => r)
    .sort((a, b) => daysBetween(b.next_review, today) - daysBetween(a.next_review, today) || a.streak - b.streak);
  if (!diversify || topicSlug || sorted.length <= 1) return sorted.slice(0, limit);

  const byTopic = new Map();
  for (const record of sorted) {
    const key = record.topic ?? '';
    if (!byTopic.has(key)) byTopic.set(key, []);
    byTopic.get(key).push(record);
  }
  const picked = [];
  const queues = [...byTopic.values()];
  for (let round = 0; picked.length < limit; round++) {
    let added = false;
    for (const queue of queues) {
      if (round < queue.length) {
        picked.push(queue[round]);
        added = true;
        if (picked.length === limit) break;
      }
    }
    if (!added) break;
  }
  return picked;
}

export function summarize(records = {}, topicSlug, now = new Date(), timeZone) {
  const today = dateOf(now, timeZone);
  const concepts = Object.values(records).filter((r) => r.topic === topicSlug);
  return {
    total: concepts.length,
    due: concepts.filter((r) => r.next_review <= today).length,
    mastered: concepts.filter((r) => r.interval >= 30).length,
    struggling: concepts.filter((r) => r.ease < 2.0).length,
  };
}
