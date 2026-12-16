import { LEARNING_IDLE_MS } from '../learning-events.js';

const DAY_MS = 86_400_000;

export async function readLearningReport(root, now = Date.now()) {
  const rows = await root.readLearningEventsForReport();
  const funnel = { started: 0, steps: {}, completed: 0, skipped: 0, abandoned: 0 };
  const answers = { button: 0, typed: 0 };
  const recall = [['1', 1], ['2–6', 6], ['7–13', 13], ['14–29', 29], ['30+', Infinity]]
    .map(([delay, through]) => ({ delay, through, checks: 0, recalled: 0 }));
  const topics = new Map();
  const attempts = new Map();
  const sessions = new Map();
  for (const { user_id, occurred_at, event, data } of rows) {
    const time = Date.parse(occurred_at);
    const { topic, attempt_id } = data;
    if (event === 'session_started') {
      if (!sessions.has(user_id)) sessions.set(user_id, new Set());
      sessions.get(user_id).add(Math.floor(time / DAY_MS));
      continue;
    }
    if (event === 'recall_checked') {
      const { days_since_taught: days, grade } = data;
      // #214: Same-day checks and checks without a known delay or grade cannot measure delayed recall.
      if (Number.isInteger(days) && days > 0 && typeof grade === 'number' && grade >= 0 && grade <= 1) {
        const bucket = recall.find(({ through }) => days <= through);
        bucket.checks++;
        if (grade >= 0.7) bucket.recalled++;
      }
      continue;
    }
    if (attempt_id && !attempts.has(attempt_id)) attempts.set(attempt_id, {});
    const attempt = attempts.get(attempt_id);
    if (event === 'lesson_started') {
      funnel.started++;
      if (!topics.has(topic)) topics.set(topic, { topic, started: 0, abandoned: 0 });
      topics.get(topic).started++;
      attempt.topic = topic;
      attempt.lastActivity = Math.max(attempt.lastActivity ?? time, time);
    } else if (event === 'step_answered') {
      funnel.steps[data.step] = (funnel.steps[data.step] || 0) + 1;
      answers[data.answered_by]++;
      if (attempt) attempt.lastActivity = Math.max(attempt.lastActivity ?? time, time);
    } else if (['lesson_completed', 'lesson_skipped', 'lesson_abandoned'].includes(event)) {
      funnel[event.slice('lesson_'.length)]++;
      if (event === 'lesson_abandoned') {
        if (!topics.has(topic)) topics.set(topic, { topic, started: 0, abandoned: 0 });
        topics.get(topic).abandoned++;
      }
      if (attempt) attempt.ended = true;
    }
  }

  // #299: Infer abandonment in the report so a student can still resume the lesson.
  for (const { ended, lastActivity, topic } of attempts.values()) {
    if (ended || !topic || now - lastActivity < LEARNING_IDLE_MS) continue;
    funnel.abandoned++;
    topics.get(topic).abandoned++;
  }
  const retention = [1, 7].map((days) => {
    let eligible = 0, returned = 0;
    const today = Math.floor(now / DAY_MS);
    for (const visited of sessions.values()) {
      const first = visited.values().next().value;
      if (first + days >= today) continue; // Only compare complete UTC days.
      eligible++;
      if (visited.has(first + days)) returned++;
    }
    return { days, eligible, returned };
  });

  // #299: Keep student identities and individual timelines inside the server.
  return {
    funnel, answers, topics: [...topics.values()], retention,
    recall: recall.map(({ delay, checks, recalled }) => ({ delay, checks, recalled, rate: checks ? recalled / checks : null })),
  };
}
