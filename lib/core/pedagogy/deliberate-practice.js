/**
 * DeliberatePractitioner agent — evaluates whether teaching follows
 * deliberate practice principles. Runs after each lesson, writes
 * enforceable directives to practice-feedback.md.
 *
 * Directives:
 *   BLOCK  — do not advance until a concept is retested
 *   BUMP   — increase difficulty for next lesson
 *   DROP   — decrease difficulty, add scaffolding
 *   VARY   — change lesson format (teach-back, real-world, etc.)
 *   REVISIT — re-test a specific shaky concept
 *   GOAL   — explicit goal the student must demonstrate
 */

import { buildStudentModel, carriedScores, completedInOrder, parseConceptScores, scoreTimes } from '../student-model.js';
import { FIRST_REVISION, curriculumRevision, revisionOf } from '../progress.js';

const DIRECTIVE_TYPES = ['BLOCK', 'BUMP', 'DROP', 'VARY', 'REVISIT', 'GOAL'];
const FAILED_GATE_ENGAGEMENTS = new Set(['incorrect', 'partial', 'assisted', 'skipped', 'minimal', 'brief']);

/**
 * Run the DeliberatePractitioner after a lesson.
 * Deterministic evaluation — no LLM call needed.
 */
export function evaluatePractice(learningMd, curriculum, userProfile, retested = {}, chat = []) {
  const model = buildStudentModel(learningMd, curriculum, userProfile, retested);
  const directives = [];
  const observations = [];

  const conceptScores = parseConceptScores(learningMd, curriculum);
  const carried = carriedScores(learningMd, curriculum);
  const times = scoreTimes(learningMd, curriculum);

  // 1. TARGET WEAKNESSES — are shaky concepts or mastery gates being addressed?
  // Filter: only concepts that are STILL shaky (not ones that have since been answered correctly)
  const stillShaky = model.concepts.shaky.filter((c) => !model.concepts.solid.includes(c));

  // #620: A completed lesson with a mastery `gate` opens a BLOCK immediately on failure,
  // reusing the existing review-lesson and retest release path (#149) instead of waiting 5 lessons.
  const failedGate = findFailedGate(curriculum, stillShaky, conceptScores, carried, times, retested);
  let blocked = failedGate?.concept || null;
  if (failedGate) {
    directives.push({
      type: 'BLOCK',
      target: failedGate.concept,
      reason: formatGateReason(failedGate),
      priority: 'critical',
    });
  }

  // #210: a confident error is the one most worth correcting soon, so it doesn't wait to go
  // stale, and it comes first in line: the planner retests the first REVISIT.
  const wrong = model.confidentlyWrong;

  if (stillShaky.length > 0 || wrong.length > 0) {
    const lessonsSinceShaky = countLessonsSinceConceptsWereShaky(curriculum, stillShaky, conceptScores, carried);

    // Sort by staleness — most neglected first
    const sorted = [...stillShaky].sort((a, b) => (lessonsSinceShaky[b] || 0) - (lessonsSinceShaky[a] || 0));

    // Cap: max 3 REVISITs, max 1 BLOCK per evaluation
    if (!blocked) {
      blocked = sorted.find((concept) => (lessonsSinceShaky[concept] || 0) >= 5) || null;
      if (blocked) {
        directives.push({
          type: 'BLOCK',
          target: blocked,
          reason: `BLOCK advancement until "${blocked}" is retested — ${lessonsSinceShaky[blocked]} lessons without addressing it`,
          priority: 'critical',
        });
      }
    }

    const stale = sorted.filter((concept) => (lessonsSinceShaky[concept] || 0) >= 3);
    const revisit = [...new Set([...wrong, ...stale])].filter((concept) => concept !== blocked).slice(0, 3);
    for (const concept of revisit) {
      directives.push({
        type: 'REVISIT',
        target: concept,
        reason: wrong.includes(concept)
          ? `Student was sure of an answer on "${concept}" and got it wrong`
          : `Concept "${concept}" was flagged as shaky ${lessonsSinceShaky[concept]} lessons ago`,
        priority: 'high',
      });
    }

    if (stillShaky.length > 2) {
      observations.push(`${stillShaky.length} shaky concepts accumulating without review`);
    }
  }

  // #252: a concept the student keeps asking about in chat, or asks about with a misconception cue,
  // is a soft REVISIT. It queues behind the ones lessons found, within the cap of 3, and never
  // becomes a BLOCK or changes a grade.
  for (const { concept, chats, misconception } of chat) {
    if (directives.filter((d) => d.type === 'REVISIT').length >= 3) break;
    if (/[\r\n\u2028\u2029\u0085*]/.test(concept)) continue; // would write a directive line of its own
    if (directives.some((d) => d.type !== 'GOAL' && d.target === concept)) continue;
    if (retested[concept]?.passed && !misconception) continue;
    directives.push({
      type: 'REVISIT',
      target: concept,
      reason: misconception
        ? `Student's chat about "${concept}" suggests a misconception`
        : `Student asked about "${concept}" in ${chats} chats this week`,
      priority: 'medium',
    });
  }

  // 2. STRETCH ZONE — is difficulty appropriate?
  if (model.recentAccuracy > 0.8 && model.difficulty.level < 4) {
    directives.push({
      type: 'BUMP',
      target: `difficulty to ${Math.min(5, model.difficulty.level + 1)}`,
      reason: `Student accuracy at ${Math.round(model.recentAccuracy * 100)}% — coasting below stretch zone`,
      priority: 'high',
    });
    observations.push('Student is coasting — accuracy too high for current difficulty');
  }

  if (model.recentAccuracy < 0.3) {
    directives.push({
      type: 'DROP',
      target: `difficulty to ${Math.max(1, model.difficulty.level - 1)}`,
      reason: `Accuracy at ${Math.round(model.recentAccuracy * 100)}% — frustration zone, need scaffolding`,
      priority: 'high',
    });
    observations.push('Student in frustration zone — too hard');
  }

  // 3. REPETITION WITH VARIATION — is the format varying?
  const recentFormats = getRecentLessonFormats(curriculum, 5);
  const uniqueFormats = new Set(recentFormats);
  if (recentFormats.length >= 4 && uniqueFormats.size <= 1) {
    const otherFormats = ['teach-back', 'real-world', 'question', 'resource-drop']
      .filter((f) => !uniqueFormats.has(f));
    directives.push({
      type: 'VARY',
      target: otherFormats[0] || 'teach-back',
      reason: `Last ${recentFormats.length} lessons all used "${recentFormats[0]}" format — no variation`,
      priority: 'medium',
    });
    observations.push('Lesson format has been monotonous');
  }

  // 4. ENGAGEMENT — is the student checked out?
  if (model.engagement === 'low' || model.engagement === 'declining') {
    if (!directives.some((d) => d.type === 'VARY')) {
      directives.push({
        type: 'VARY',
        target: 'real-world',
        reason: 'Engagement is declining — try a real-world application to re-engage',
        priority: 'high',
      });
    }
    observations.push('Engagement declining — need format change or curiosity hook');
  }

  // 5. GOALS — ensure next lesson has an explicit, testable goal
  directives.push({
    type: 'GOAL',
    target: 'required',
    reason: 'Every lesson must open with an explicit goal and close with self-assessment',
    priority: 'standard',
  });

  return {
    model,
    directives,
    observations,
    retested,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Record a retest's outcome (#227): `{ at, passed }`, where `at` is how many lessons were completed
 * then. Either way it is the newest word on the concept until a later lesson grades it again: a
 * pass settles it, a miss makes it shaky, whatever an older lesson said.
 */
export function withRetest(retested, outcome, curriculum, { openedThisLesson = false, revision: taken, completedBefore, startedAt } = {}) {
  if (!outcome) return retested;
  const completed = (curriculum?.lessons || []).filter((l) => l.status === 'completed').length;
  // #336: `at` counts lessons of one course revision, so a retest names its revision when that is
  // not "1". It is the revision the session was taught from (`taken`). When the course moved on
  // before the retest was filed, this curriculum can't count that revision's lessons, so it takes
  // the session's own count from its start (`completedBefore`): the lessons completed before it,
  // which is where its retest ranks either way. Without one it ranks before all of them.
  let revision = curriculumRevision(curriculum);
  try { if (taken != null) revision = revisionOf(taken); } catch { /* an unreadable stamp: the served revision */ }
  const counted = revision === curriculumRevision(curriculum);
  // A retest that opened the lesson just completed ranks before that lesson: when the concept is
  // one of its own, the rest of the lesson is the newer evidence, and its grade wins.
  const before = Number.isSafeInteger(completedBefore) && completedBefore > 0 ? completedBefore : 0;
  const entry = { at: counted ? Math.max(0, completed - (openedThisLesson ? 1 : 0)) : before, passed: outcome.passed,
    // When its session began: before the grades that session earned, after every earlier lesson's,
    // in any revision. Lesson counts are local to one revision; this is not.
    ...(Number.isSafeInteger(startedAt) && startedAt > 0 && { time: startedAt }) };
  return { ...retested, [outcome.concept]: revision === FIRST_REVISION ? entry : { ...entry, revision } };
}

/**
 * What a finished session's retest showed, or null when it had none (#227): `{ concept, passed }`.
 * A review retests its concept and passes on `passedReview` (the web asks for a passed retest, the
 * bot takes any review). A lesson retests the concept its opening retrieval step asked about, and
 * passes on 0.7 or more; an ungraded retrieval step shows nothing.
 */
export function retestOutcome(session, { passedReview }) {
  if (session.isReview) return session.reviewConcept ? { concept: session.reviewConcept, passed: Boolean(passedReview) } : null;
  const concept = session.retestConcept || session.retrievalConcept;
  const score = session.assessments?.find((a) => a.step === 'retrieval' && !a.assisted)?.score;
  // A score outside 0 to 1 is no grade: it neither settles a concept nor withdraws a pass.
  return concept && typeof score === 'number' && score >= 0 && score <= 1 ? { concept, passed: score >= 0.7 } : null;
}

/** Does this question name the concept as a whole word or phrase, not as part of another word? */
export function namesConcept(question, concept) {
  const escaped = String(concept).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(String(question));
}

/**
 * The passed retests a practice feedback file carries forward. Lesson grades can't say which of
 * a lesson's concepts a retest settled, so the practitioner keeps them here, beside the
 * directives they decide, in the one file every store and the bot already keep.
 */
export function parseRetested(feedbackMd) {
  const section = String(feedbackMd || '').split(/^## Retested$/m)[1]?.split(/^## /m)[0] || '';
  const entries = [];
  for (const m of section.matchAll(/^- (.+) — (passed|missed) after (\d+) lessons?(?: in revision (\S+))?(?: on (\S+))?$/gm)) {
    let revision = FIRST_REVISION;
    try { revision = revisionOf(m[4]); } catch { continue; } // an edited line naming no valid revision is no retest
    const time = m[5] ? Date.parse(m[5]) : NaN;
    const entry = { at: Number(m[3]), passed: m[2] === 'passed', ...(time > 0 && { time }) };
    entries.push([m[1], revision === FIRST_REVISION ? entry : { ...entry, revision }]);
  }
  return Object.fromEntries(entries);
}

/**
 * Format practice feedback as markdown for the domain directory.
 */
export function formatPracticeFeedback(evaluation, topicName, revision = FIRST_REVISION) {
  const lines = [
    `# Practice Feedback: ${topicName}`,
    `Updated: ${evaluation.timestamp}`,
    // #336: its directives count lessons of this course revision.
    ...(revision === FIRST_REVISION ? [] : [`Revision: ${revision}`]),
    '',
  ];

  if (evaluation.observations.length) {
    lines.push('## Observations');
    for (const obs of evaluation.observations) {
      lines.push(`- ${obs}`);
    }
    lines.push('');
  }

  lines.push('## Directives');
  if (!evaluation.directives.length) {
    lines.push('No issues — deliberate practice principles are being followed.');
  } else {
    const byPriority = { critical: [], high: [], medium: [], standard: [] };
    for (const d of evaluation.directives) {
      (byPriority[d.priority] || byPriority.standard).push(d);
    }
    for (const [priority, dirs] of Object.entries(byPriority)) {
      if (!dirs.length) continue;
      for (const d of dirs) {
        lines.push(`- **${d.type}** [${priority}]: ${d.target} — ${d.reason}`);
      }
    }
  }

  lines.push('', '## Student Snapshot');
  lines.push(`- Accuracy: ${Math.round(evaluation.model.recentAccuracy * 100)}% (last 5)`);
  lines.push(`- Trend: ${evaluation.model.trend}`);
  lines.push(`- Difficulty: ${evaluation.model.difficulty.level} (${evaluation.model.difficulty.label})`);
  lines.push(`- Engagement: ${evaluation.model.engagement}`);

  if (evaluation.model.concepts.shaky.length) {
    lines.push(`- Shaky: ${evaluation.model.concepts.shaky.join(', ')}`);
  }

  const retested = Object.entries(evaluation.retested || {});
  if (retested.length) {
    lines.push('', '## Retested');
    for (const [concept, { at, passed, revision, time }] of retested) {
      const where = revision && revision !== FIRST_REVISION ? ` in revision ${revision}` : '';
      const when = time ? ` on ${new Date(time).toISOString()}` : '';
      lines.push(`- ${concept} — ${passed ? 'passed' : 'missed'} after ${at} lessons${where}${when}`);
    }
  }

  return lines.join('\n');
}

/**
 * Parse directives from practice-feedback.md.
 * Returns structured directives that lesson delivery can enforce.
 */
/** The course revision a practice feedback file was computed under (#336): "1" when it names none. */
export function feedbackRevision(feedbackMd) {
  const named = String(feedbackMd || '').match(/^Revision: (\S+)$/m)?.[1];
  try { return revisionOf(named); } catch { return null; }
}

export function parseDirectives(feedbackMd) {
  if (!feedbackMd) return [];

  const directives = [];
  const pattern = new RegExp(`\\*\\*(${DIRECTIVE_TYPES.join('|')})\\*\\*\\s*\\[(\\w+)\\]:\\s*(.+?)(?:\\s*—\\s*(.+))?$`, 'gm');
  let m;
  while ((m = pattern.exec(feedbackMd)) !== null) {
    directives.push({
      type: m[1],
      priority: m[2],
      target: m[3].trim(),
      reason: m[4]?.trim() || '',
    });
  }

  return directives;
}

/**
 * Extract mastery-gate metadata from a BLOCK directive written by `formatGateReason`.
 * Returns `{ concept, id, pass }` for gate blocks, or null for ordinary staleness blocks.
 */
export function parseGateBlock(directive) {
  if (directive?.type !== 'BLOCK' || typeof directive.reason !== 'string') return null;
  const match = directive.reason.trim().match(/^Mastery gate(?:\s+([^\s]+))?\s+not passed for "[^"]+"(?:\s+\((.+)\))?$/);
  if (!match) return null;
  return { concept: directive.target, id: match[1] || null, pass: match[2] || null };
}

/**
 * The review lesson a BLOCK holds a student in, instead of the next lesson: the blocked
 * concept retested over the standard steps, with no retrieval check. Shared by the bot
 * and the web lesson (#149). A review is not a completion (`isReview`).
 */
export function reviewLesson(concept, gate = null) {
  const label = gate ? (gate.id ? `Gate ${gate.id}` : 'Mastery gate') : null;
  const goal = gate
    ? (gate.pass ? `Pass ${label}: ${gate.pass}` : `Pass ${label} on ${concept}`)
    : `Demonstrate solid understanding of ${concept}`;
  const conceptNote = gate
    ? (gate.pass ? `Mastery gate check (${label}): ${gate.pass}` : 'This mastery gate is required before moving on.')
    : 'This concept is foundational for what comes next.';

  return {
    plan: {
      diagnostic: `Explain "${concept}" in your own words.`,
      concept: conceptNote,
      followUp: `Can you give a concrete example of ${concept}?`,
      application: 'How would you use this concept in a real situation?',
      commonMisconceptions: [],
      goal,
    },
    steps: ['diagnostic', 'followUp', 'application'],
  };
}

/**
 * Apply directives to modify lesson delivery behavior.
 * Returns an object with enforced constraints.
 */
export function applyDirectives(directives) {
  const constraints = {
    blocked: false,
    blockedConcept: null,
    blockedGate: null,
    difficultyOverride: null,
    formatOverride: null,
    revisitConcepts: [],
    requireGoal: false,
  };

  for (const d of directives) {
    switch (d.type) {
      case 'BLOCK':
        constraints.blocked = true;
        constraints.blockedConcept = d.target;
        constraints.blockedGate = parseGateBlock(d);
        break;
      case 'BUMP': {
        const level = parseInt(d.target.match(/\d/)?.[0]);
        if (level) constraints.difficultyOverride = level;
        break;
      }
      case 'DROP': {
        const level = parseInt(d.target.match(/\d/)?.[0]);
        if (level) constraints.difficultyOverride = level;
        break;
      }
      case 'VARY':
        constraints.formatOverride = d.target;
        break;
      case 'REVISIT':
        constraints.revisitConcepts.push(d.target);
        break;
      case 'GOAL':
        constraints.requireGoal = true;
        break;
    }
  }

  return constraints;
}

// ── Helpers ─────────────────────────────────────────────────

function sanitizeGateText(value) {
  return typeof value === 'string' ? value.replace(/[\r\n\u2028\u2029\u0085]+/g, ' ').replace(/\*/g, '').trim() : '';
}

function formatGateReason({ concept, id, pass }) {
  const label = id ? `Mastery gate ${id}` : 'Mastery gate';
  const suffix = pass ? ` (${pass})` : '';
  return `${label} not passed for "${concept}"${suffix}`;
}

/**
 * #620: Check completed lessons with a machine-readable `gate` field (`{ id?, concepts?, minScore?, pass? }`).
 * Returns the first failing `{ concept, id, pass }` or null when all completed gates have passed or been
 * cleared by a subsequent passed retest / later lesson score.
 */
function findFailedGate(curriculum, stillShaky, conceptScores, carried, times, retested) {
  if (!curriculum?.lessons) return null;

  const completed = completedInOrder(curriculum, carried);
  const own = curriculumRevision(curriculum);
  const revisionOfRetest = (result) => result.revision ?? FIRST_REVISION;
  const outranks = (result, i, day) => {
    if (result.time && times.has(day) && result.time !== times.get(day)) return result.time > times.get(day);
    if (revisionOfRetest(result) === own) return result.at > i;
    const source = carried.get(day);
    return source?.revision === revisionOfRetest(result) && result.at > source.position;
  };

  const settledAfter = (concept, index, day, minScore) => {
    const retest = retested?.[concept];
    const retestApplies = Boolean(retest && outranks(retest, index, day));
    if (retestApplies && retest.passed) return true;

    let latestScore;
    for (let j = index + 1; j < completed.length; j++) {
      const laterDay = completed[j].day || completed[j].lesson;
      const score = conceptScores.get(laterDay)?.get(concept);
      if (typeof score !== 'number') continue;
      if (retest && outranks(retest, j, laterDay)) continue;
      latestScore = score;
    }
    if (typeof latestScore === 'number') return latestScore >= minScore;
    if (retestApplies) return false;
    return null;
  };

  for (const [i, lesson] of completed.entries()) {
    const gate = lesson?.gate;
    if (!gate || typeof gate !== 'object') continue;

    const rawConcepts = Array.isArray(gate.concepts) && gate.concepts.length ? gate.concepts : (lesson.concepts || []);
    const concepts = [...new Set(rawConcepts
      .filter((c) => typeof c === 'string' && c.trim() && !/[\r\n\u2028\u2029\u0085*]/.test(c))
      .map((c) => c.trim()))];
    if (!concepts.length) continue;

    const minScore = typeof gate.minScore === 'number' && gate.minScore > 0 && gate.minScore <= 1 ? gate.minScore : 0.7;
    const id = sanitizeGateText(gate.id);
    const pass = sanitizeGateText(gate.pass);
    const day = lesson.day || lesson.lesson;
    const lessonScores = conceptScores.get(day);

    for (const concept of concepts) {
      const after = settledAfter(concept, i, day, minScore);
      if (after === true) continue;
      if (after === false) return { concept, id, pass };
      if (lessonScores?.has(concept)) {
        if (lessonScores.get(concept) < minScore) return { concept, id, pass };
      } else if (stillShaky.includes(concept)) {
        return { concept, id, pass };
      }
    }

    if (FAILED_GATE_ENGAGEMENTS.has(lesson.engagement)) {
      const clearedByReview = concepts.some((c) => settledAfter(c, i, day, minScore) === true);
      if (!clearedByReview) {
        const target = concepts.find((c) => !(lessonScores?.get(c) >= minScore)) || concepts[0];
        return { concept: target, id, pass };
      }
    }
  }

  return null;
}

function countLessonsSinceConceptsWereShaky(curriculum, shakyConcepts, conceptScores, carried) {
  if (!curriculum?.lessons) return {};

  // #336: in the order the lessons were finished, carried-over ones first.
  const completed = completedInOrder(curriculum, carried);
  const counts = Object.create(null);

  for (const concept of shakyConcepts) {
    // #512: Covering a concept again does not reset its review clock without a score.
    const scored = completed.findLastIndex((lesson) => conceptScores.get(lesson.day || lesson.lesson)?.has(concept));
    // A missed retest can be the only evidence for a concept covered before scores were saved.
    const last = scored >= 0 ? scored : completed.findLastIndex((lesson) => lesson.concepts?.includes(concept));
    counts[concept] = completed.length - 1 - last;
  }

  return counts;
}

function getRecentLessonFormats(curriculum, count) {
  if (!curriculum?.lessons) return [];
  return curriculum.lessons
    .filter((l) => l.status === 'completed')
    .slice(-count)
    .map((l) => l.type || 'mini-lesson');
}
