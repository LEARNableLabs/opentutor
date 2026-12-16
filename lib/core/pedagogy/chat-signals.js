// #252: what the chat shows about a student's topics, as a soft signal for practice.
//
// A message that names a concept of an active topic is recorded as a `chat_concept` learning event
// (#299): the topic, the concept and whether the wording suggests a misconception. Never the message,
// and no model call: the match is the one practice already uses for questions (`namesConcept`).
// Two or more such chats in a week, or one that suggests a misconception, lets the practitioner
// suggest a REVISIT. A signal never becomes a BLOCK and never touches a grade, a completion or progress.

import { randomUUID } from 'node:crypto';
import { learningEvent, recordLearningEvents } from '../learning-events.js';
import { namesConcept } from '../deliberate-practice.js';

const LEARNER_KEY = 'learner_record'; // learner-record.js imports this file, so the key is not imported back
export const CHAT_EVENT = 'chat_concept';
export const REPEAT_WINDOW_MS = 7 * 86_400_000;
export const REPEAT_CHATS = 2;
const MAX_PER_MESSAGE = 3; // a long message that lists every concept is not a signal about each
const MAX_CONCEPT = 80;

// Wording of someone who believes something that may be wrong, or who is lost. A cue, not a verdict:
// the practitioner only suggests a retest.
const MISCONCEPTION = /\b(i thought|i always (?:thought|assumed)|so (?:it|that|this) (?:is|means)|doesn'?t (?:that|it) mean|isn'?t (?:it|that)|is it (?:true|always)|i don'?t (?:get|understand)|i'?m confused|still confused|makes no sense|that can'?t be)\b/i;

// A concept goes into practice-feedback.md, a line-based format: a line break or `*` could write a
// directive of its own (a BLOCK). Generated curricula are not sanitized, so refuse such names here.
export const safeConcept = (c) => !/[\r\n\u2028\u2029\u0085*]/.test(c);

/** Concepts of the topic's curriculum that the message names, as whole words. */
export function conceptsNamed(text, curriculum) {
  const all = new Set((curriculum?.lessons || []).flatMap((l) => Array.isArray(l?.concepts) ? l.concepts : [])
    .filter((c) => typeof c === 'string' && c.trim().length >= 3 && c.length <= MAX_CONCEPT && safeConcept(c)));
  return [...all].filter((concept) => namesConcept(text, concept)).slice(0, MAX_PER_MESSAGE);
}

/** Record what one chat message shows about each active topic. Best effort: chat never waits on it. */
export async function recordChatSignals(state, { text, topics, now = Date.now() }) {
  const misconception = MISCONCEPTION.test(text);
  const rows = topics.flatMap(({ slug, curriculum }) => conceptsNamed(text, curriculum).map((concept) =>
    learningEvent(CHAT_EVENT, `${CHAT_EVENT}:${randomUUID()}`, { topic: slug, concept, misconception }, now)));
  await recordLearningEvents(state, ...rows);
  return rows.length;
}

/** The chat events the student has not cleared, newest window only when `since` is given. */
async function chatEvents(state, since) {
  if (!state.readLearningEvents) return [];
  let cleared = '';
  try {
    const raw = await state.readKV(LEARNER_KEY);
    const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (typeof record?.chatClearedAt === 'string') cleared = record.chatClearedAt;
  } catch { /* a damaged record clears nothing */ }
  const sinceMs = Date.parse(since);
  const clearedMs = Date.parse(cleared);
  const from = clearedMs > sinceMs ? cleared : since;
  try {
    return (await state.readLearningEvents(from)).filter((e) => {
      if (e.event !== CHAT_EVENT) return false;
      const occurredMs = Date.parse(e.occurred_at);
      // #491: a chat at the clear timestamp has already been cleared, even with a different UTC spelling.
      return occurredMs >= sinceMs && (!Number.isFinite(clearedMs) || occurredMs > clearedMs);
    });
  } catch {
    return []; // #299: telemetry outage must not stop a lesson from being saved
  }
}

/** Concepts of one topic to suggest revisiting: asked about in 2+ chats this week, or a misconception cue. */
export async function chatRevisits(state, topic, now = Date.now()) {
  const events = await chatEvents(state, new Date(now - REPEAT_WINDOW_MS).toISOString());
  const byConcept = new Map();
  for (const { data } of events) {
    if (data?.topic !== topic || typeof data.concept !== 'string') continue;
    const seen = byConcept.get(data.concept) || { chats: 0, misconception: false };
    seen.chats++;
    seen.misconception ||= data.misconception === true;
    byConcept.set(data.concept, seen);
  }
  return [...byConcept].filter(([, s]) => s.chats >= REPEAT_CHATS || s.misconception)
    .map(([concept, s]) => ({ concept, chats: s.chats, misconception: s.misconception }));
}

/** The learner-record lines: concepts asked about in chat in the last 30 days. */
export async function chatLines(state, now = Date.now()) {
  const events = await chatEvents(state, new Date(now - 30 * 86_400_000).toISOString());
  const counts = new Map();
  for (const { data } of events) if (typeof data?.concept === 'string') counts.set(data.concept, (counts.get(data.concept) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([concept, n]) => `Asked about "${concept}" in chat ${n} time${n === 1 ? '' : 's'}`);
}

// The directive reasons evaluatePractice writes for chat signals (#252); they mark provenance.
const CHAT_REASON = /^- \*\*REVISIT\*\*.* — (?:Student's chat about ".*" suggests a misconception|Student asked about ".*" in \d+ chats this week)\s*$/;

/**
 * practice-feedback.md without the chat REVISITs that predate the student forgetting chat signals.
 * The file is a cache written at lesson completion, so the marker must filter it on read too.
 */
export async function withoutForgottenChat(state, feedbackMd) {
  if (!feedbackMd) return feedbackMd;
  let cleared = '';
  try {
    const raw = await state.readKV(LEARNER_KEY);
    const record = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (typeof record?.chatClearedAt === 'string') cleared = record.chatClearedAt;
  } catch { return feedbackMd; }
  if (!cleared) return feedbackMd;
  const updated = /^Updated: (.+)$/m.exec(feedbackMd)?.[1]?.trim() || '';
  if (updated > cleared) return feedbackMd; // written after forgetting: built from newer chats only
  return feedbackMd.split('\n').filter((line) => !CHAT_REASON.test(line)).join('\n');
}
