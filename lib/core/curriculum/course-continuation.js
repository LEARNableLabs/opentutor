import { shippedCurricula } from '../catalog.js';
import { isTopicSlug } from '../generated-topics.js';

const LEVELS = ['beginner', 'intermediate', 'advanced'];
const STOP_WORDS = new Set('and for from into the with introduction fundamentals basics basic advanced theory application applications historical context'.split(' '));
const words = (text) => (String(text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
  .filter((word) => !STOP_WORDS.has(word));
const concepts = (curriculum) => curriculum.lessons.flatMap((lesson) => (Array.isArray(lesson.concepts) ? lesson.concepts : []))
  .filter((concept) => typeof concept === 'string' && concept.trim()).map((concept) => concept.trim());
const overlap = (a, b) => [...a].filter((value) => b.has(value)).length;

function courseSignals(curriculum, title) {
  const phrases = concepts(curriculum).map(words).filter((phrase) => phrase.length);
  return {
    title: new Set(words(title)),
    concepts: new Set(phrases.map((phrase) => phrase.join(' '))),
    vocabulary: new Set(phrases.flat()),
  };
}

export function finishedCourse(curriculum) {
  return !!curriculum?.lessons?.length && curriculum.lessons.every((lesson) => lesson.status === 'completed');
}

export async function nextCourses(state, slug, curriculum) {
  const from = courseSignals(curriculum, curriculum.topic || slug);
  const nextLevel = Math.min(LEVELS.indexOf(curriculum.level) + 1, LEVELS.length - 1);
  const candidates = [];

  for (const [candidate, course] of shippedCurricula(state.root)) {
    if (candidate === slug) continue;
    const topic = course.topic || candidate.replace(/-/g, ' ');
    const to = courseSignals(course, topic);
    // Related curricula may use different names for a concept. Count shared terms too,
    // scaled by vocabulary size so a sprawling course doesn't win on coverage alone (#213).
    const vocabularySize = Math.sqrt(from.vocabulary.size * to.vocabulary.size);
    const partial = vocabularySize ? overlap(from.vocabulary, to.vocabulary) / vocabularySize : 0;
    const score = 2 * overlap(from.concepts, to.concepts) + overlap(from.title, to.title) + 10 * partial;
    if (!score) continue;
    const level = LEVELS.indexOf(course.level);
    const distance = level < 0 ? LEVELS.length : Math.abs(level - nextLevel);
    candidates.push({ slug: candidate, topic, score, distance });
  }

  candidates.sort((a, b) => b.score - a.score || a.distance - b.distance || a.slug.localeCompare(b.slug));
  if (!candidates.length) return [];

  // Hosted stores can load progress in bulk instead of querying once per candidate.
  const progress = state.listTopicProgress
    ? new Map((await state.listTopicProgress()).map((topic) => [topic.slug, topic]))
    : null;
  const unfinished = [];
  for (const candidate of candidates) {
    const topic = progress?.get(candidate.slug);
    const finished = topic
      ? topic.total > 0 && topic.completed === topic.total
      : finishedCourse(await state.readCurriculum(candidate.slug));
    if (finished) continue;
    unfinished.push(candidate);
    if (unfinished.length === 3) break;
  }

  // Keep the third slot when its overlap is comparable to the second (#213).
  const count = unfinished[2]?.score >= unfinished[1]?.score / 2 ? 3 : 2;
  return unfinished.slice(0, count).map(({ slug, topic }) => ({ slug, topic }));
}

export async function priorCourseConcept(state, topicSlug, lessonDay, progress) {
  if (progress === undefined) progress = await state.readProgress?.();
  // Completion overlays confirm the whole course is done. History also finds courses that
  // are no longer in the picker and puts the most recently studied ones first (#213).
  const prior = new Set([
    ...(progress?.history || []).slice().reverse().map((entry) => entry?.topic),
    ...(progress?.active_topics || []),
  ]);
  prior.delete(topicSlug);
  for (const slug of prior) {
    if (!isTopicSlug(slug)) continue;
    const curriculum = await state.readCurriculum(slug);
    if (!finishedCourse(curriculum)) continue;
    const pool = [...new Set(concepts(curriculum))];
    // #214: Keep the source topic with the concept so the recall check uses the right teaching date.
    // Vary the opener by lesson without keeping a second record of a student's progress.
    if (pool.length) return { topic: slug, concept: pool[(Number(lessonDay) - 1) % pool.length] || pool[0] };
  }
  return null;
}
