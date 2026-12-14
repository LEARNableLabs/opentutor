import { GENERATED_PREFIX, isTopicSlug } from '../generated-topics.js';
import { readLearnerRecord } from '../learner-record.js';

const LESSON_PREFIX = 'web_lesson:';

function topicRecords(rows, prefix) {
  return rows.flatMap(({ key, value }) => {
    // SQL LIKE treats underscores in these prefixes as wildcards.
    if (!key.startsWith(prefix)) return [];
    const slug = key.slice(prefix.length);
    if (!isTopicSlug(slug)) return [];
    try {
      const record = typeof value === 'string' ? JSON.parse(value) : value;
      return record && typeof record === 'object' ? [{ slug, record }] : [];
    } catch {
      return []; // One damaged record should not block the rest of the download.
    }
  });
}

export async function studentExport(state) {
  // #520: Read named learning records so new credential or internal KV entries
  // cannot become part of an export merely by being written to this workspace.
  const [profile, progress, learnerRecord, completions, lessons, generated, learningEvents] = await Promise.all([
    state.readUser(),
    state.readProgress(),
    readLearnerRecord(state),
    state.readCompletions(),
    state.listKV(LESSON_PREFIX),
    state.listKV(GENERATED_PREFIX),
    state.readLearningEvents(),
  ]);
  const inFlightLessons = topicRecords(lessons, LESSON_PREFIX).flatMap(({ slug, record }) => {
    if (!record.plan) return [];
    const { lesson, plan, step, steps, reply, history, assessments, startedAt } = record;
    return [{ slug, lesson: { lesson, plan, step, steps, reply, history, assessments, startedAt } }];
  });
  const generatedTopics = topicRecords(generated, GENERATED_PREFIX).map(({ slug, record }) => {
    const { topic, level, curriculum, files } = record;
    return { slug, topic, level, curriculum, files };
  });
  const slugs = new Set([
    ...(progress.active_topics || []),
    ...(progress.history || []).map(({ topic }) => topic),
    ...Object.keys(completions),
    ...inFlightLessons.map(({ slug }) => slug),
    ...generatedTopics.map(({ slug }) => slug),
  ]);
  const notes = await Promise.all([...slugs].filter(isTopicSlug).map(async (slug) => {
    const [learning, feedback] = await Promise.all([
      state.readDomainFile(slug, 'learning.md'),
      state.readDomainFile(slug, 'practice-feedback.md'),
    ]);
    return { slug, learning, feedback };
  }));
  return {
    profile, progress, learnerRecord, completions, inFlightLessons, generatedTopics, learningEvents,
    topics: notes.filter(({ learning, feedback }) => learning != null || feedback != null),
  };
}
