import { namesConcept } from '../deliberate-practice.js';
import { learningEvent } from '../learning-events.js';

const DAY_MS = 86_400_000;
const conceptKey = (name) => name.trim().toLowerCase();

export function recallEvent(id, { topic, concept, grade, surface, source, curriculum, question, now }) {
  const day = Math.floor(now / DAY_MS);
  // #214: Completion dates survive upgrades and track reteaching, even after the review schedule moves on.
  const taught = new Map();
  for (const lesson of curriculum?.lessons || []) {
    if (lesson.status !== 'completed' || lesson.engagement === 'skipped') continue;
    const delivered = Math.floor(Date.parse(lesson.delivered) / DAY_MS);
    if (!Number.isFinite(delivered) || delivered > day) continue;
    for (const name of Array.isArray(lesson.concepts) ? lesson.concepts : []) {
      if (typeof name !== 'string' || !name.trim()) continue;
      const key = conceptKey(name);
      if (!taught.has(key) || delivered > taught.get(key).delivered) taught.set(key, { name, delivered });
    }
  }
  if (!concept && question) {
    // #214: A planner-only opener can lack an explicit target. Use an unambiguous curriculum match.
    const matches = [...taught.values()].filter(({ name }) => namesConcept(question, name));
    if (matches.length === 1) concept = matches[0].name;
  }
  const lastTaught = concept ? taught.get(conceptKey(concept))?.delivered : undefined;
  return learningEvent('recall_checked', id, {
    topic, concept: concept ?? null, days_since_taught: lastTaught == null ? null : day - lastTaught,
    grade: grade ?? null, surface, source,
  }, now);
}
