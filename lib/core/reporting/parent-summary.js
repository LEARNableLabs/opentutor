import { recentLessonStats, topicProgressViews } from '../progress-stats.js';

const DAY = 86_400_000;

export async function parentSummary(state, now = Date.now()) {
  // #300: Match progress's seven calendar days (in UTC) and use the recorded
  // durations of finished attempts, including reviews. Older lessons still count
  // through progress history even if they predate duration recording.
  const since = new Date((Math.floor(now / DAY) - 6) * DAY).toISOString();
  const [progress, events] = await Promise.all([state.readProgress(), state.readLearningEvents(since)]);
  const topics = await topicProgressViews(state, progress);
  const secondsThisWeek = events.reduce((total, { occurred_at, event, data }) => {
    const seconds = data?.total_seconds;
    return event === 'lesson_completed' && Date.parse(occurred_at) <= now &&
      Number.isSafeInteger(seconds) && seconds >= 0 ? total + seconds : total;
  }, 0);

  // #300: Explicitly project the summary so new fields in progress, events or
  // the student model cannot start sharing private lesson material.
  return {
    ...recentLessonStats(progress?.history, now),
    secondsThisWeek,
    topics: topics.map(({ topic, completed, total, concepts }) => ({
      topic, completed, total,
      goingWell: concepts.solid.filter((concept) => typeof concept === 'string'),
      toReview: concepts.shaky.filter((concept) => typeof concept === 'string'),
    })),
  };
}
