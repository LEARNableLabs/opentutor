// #292: a student's streak and how each of their topics is going, computed once for every
// surface: the local server and the Vercel route answer GET /api/progress with progressView(),
// and the bot's /progress counts its streak with streakDays().

import { buildStudentModel } from '../student-model.js';
import { parseRetested } from '../deliberate-practice.js';
import { topicProgress } from '../progress.js';
import { isTopicSlug } from '../generated-topics.js';
import { dueConcepts, summarize } from '../spaced-repetition.js';
import { addCalendarDays, dayIn } from '../calendar-day.js';

const utcDay = dayIn();

/**
 * The date of each history entry where the student is, and the date to count back from (#310).
 * An entry says when it happened in `at`. Older ones hold only a UTC `date`, which stands.
 */
function studentDays(history, now, timeZone) {
  const local = dayIn(timeZone);
  const timed = (entry) => Number.isFinite(Date.parse(entry?.at));
  // #464: passing over an entire lesson can move the course forward without earning a streak day.
  const entries = (history || []).filter((entry) => entry?.engagement !== 'skipped');
  const days = entries.map((entry) => (timed(entry) ? local(Date.parse(entry.at)) : entry?.date));
  // West of UTC an older entry can be dated after the student's today. That lesson has happened,
  // so until their day catches up the count ends on the UTC date, as it did before.
  const ahead = utcDay(now) > local(now) && entries.some((entry) => !timed(entry) && entry?.date === utcDay(now));
  return { days, today: ahead ? utcDay(now) : local(now) };
}

/**
 * Days in a row with a lesson, up to today, or up to yesterday while today is still open,
 * in the student's time zone (#310). 0 when there is no streak: a broken one is not a loss
 * to show, it just starts again.
 */
export function streakDays(history, now = Date.now(), timeZone) {
  const { days, today } = studentDays(history, now, timeZone);
  const had = new Set(days);
  let streak = 0;
  for (let day = had.has(today) ? today : addCalendarDays(today, -1); had.has(day); day = addCalendarDays(day, -1)) streak++;
  return streak;
}

export function recentLessonStats(history, now, timeZone) {
  // The last seven days, today included: only those dates count, never a later or malformed one.
  const { days, today } = studentDays(history, now, timeZone);
  const week = new Set(Array.from({ length: 7 }, (_, i) => addCalendarDays(today, -i)));
  return { streak: streakDays(history, now, timeZone), lessonsThisWeek: days.filter((day) => week.has(day)).length };
}

/** GET /api/progress, as the Vercel route and the local server both answer it. */
export async function progressView(state, timeZone, now = Date.now()) {
  const progress = await state.readProgress();
  const topics = await topicProgressViews(state, progress);
  const webProgress = { ...progress };
  // Pending Telegram cards include chat ids and poll answer keys.
  delete webProgress.shared_review_cards;
  delete webProgress.review_cards;
  delete webProgress.bot_review_cards_imported;
  delete webProgress.bot_progress_merged;
  const records = progress?.spaced_repetition ?? undefined;
  const activeSet = new Set(topics.map((t) => t.slug));
  let deckTotal = 0;
  let deckDue = 0;
  let deckMastered = 0;
  const topicViews = topics.map(({ concepts, ...topic }) => {
    const schedule = summarize(records, topic.slug, now, timeZone);
    deckTotal += schedule.total;
    deckDue += schedule.due;
    deckMastered += schedule.mastered;
    return {
      ...topic, mastered: concepts.solid.length,
      reviewDue: schedule.total ? schedule.due : concepts.shaky.length,
      // #357: only the saved schedule can tell the learner when work is due.
      scheduledReviews: schedule.due,
    };
  });
  const topicBySlug = new Map(topicViews.map((t) => [t.slug, t.topic]));
  const activeRecords = records
    ? Object.fromEntries(Object.entries(records).filter(([, entry]) => activeSet.has(entry?.topic)))
    : undefined;
  const dueCards = dueConcepts(activeRecords, { limit: 6, now, timeZone, diversify: true })
    .map((entry) => ({
      topicSlug: entry.topic,
      topic: topicBySlug.get(entry.topic) || entry.topic,
      concept: entry.concept,
      interval: entry.interval,
      nextReview: entry.next_review,
      reps: entry.reps,
      streak: entry.streak,
    }));
  return {
    ...webProgress,
    ...recentLessonStats(progress?.history, now, timeZone),
    memoryDeck: { total: deckTotal, due: deckDue, mastered: deckMastered, dueCards },
    topics: topicViews,
  };
}

export async function topicProgressViews(state, progress) {
  // No store writes another, but one that isn't a topic slug would fail every read, not just its own.
  const active = (progress?.active_topics || []).filter(isTopicSlug);
  // On Supabase each topic's reads cost four round trips; readTopicStates() makes them a
  // query per table, however many topics (#143). Local stores read their own files, awaited
  // though they are synchronous: an unawaited read would hand the model a Promise.
  const topics = !active.length ? []
    : typeof state.readTopicStates === 'function' ? await state.readTopicStates(active)
      : await Promise.all(active.map(async (slug) => ({
        slug,
        curriculum: await state.readCurriculum(slug),
        learning: await state.readDomainFile(slug, 'learning.md'),
        feedback: await state.readDomainFile(slug, 'practice-feedback.md'),
      })));
  return topics.filter(({ curriculum }) => Array.isArray(curriculum?.lessons)).map(({ slug, curriculum, learning, feedback }) => {
    const { topic, completed, total, percent, current } = topicProgress(curriculum);
    const model = buildStudentModel(learning || '', curriculum, '', parseRetested(feedback)); // #227
    return {
      slug, topic, completed, total, percent,
      // Before a graded lesson the model's 50% is a starting guess, not the student's score.
      accuracy: model.exerciseCount ? Math.round(model.recentAccuracy * 100) : null,
      // How well the student's confidence matched their scores; null before a rating (#210).
      calibration: model.calibration,
      concepts: model.concepts,
      nextLesson: current?.title || null,
    };
  });
}
