/**
 * Student model — computes adaptive difficulty, accuracy trends,
 * and engagement signals from learning history.
 *
 * Reads learning.md + curriculum progress. Produces a structured
 * assessment the Teacher uses to calibrate each lesson.
 */

import { describeLearner, formatLearner } from '../learner-record.js';
import { computeCalibration, TENDENCY } from '../calibration.js';
import { FIRST_REVISION, curriculumRevision, recordsForRevision, revisionOf, selectRecords } from '../progress.js';

// `learnerRecord`: what other courses showed about this student (#211). USER.md text, which
// some callers still pass here, is not a record and adds nothing.
// `retested`: the concepts the student passed on a retest, from the practice feedback (#227).
export function buildStudentModel(learningMd, curriculum, learnerRecord, retested = {}) {
  const exercises = parseExerciseHistory(learningMd);
  const recentAccuracy = computeAccuracy(exercises, 5);
  const overallAccuracy = computeAccuracy(exercises, exercises.length);
  const trend = computeTrend(exercises, 5);
  const difficulty = computeDifficulty(recentAccuracy, trend, curriculum);
  const engagement = parseEngagement(learningMd);
  const scores = parseConceptScores(learningMd, curriculum);
  const concepts = classifyConcepts(curriculum, retested, scores, carriedScores(learningMd, curriculum), scoreTimes(learningMd, curriculum));
  const ratings = parseConfidence(learningMd);
  const calibration = computeCalibration(ratings);
  // #336: a confident error on a concept this course no longer teaches or grades (a rebuilt
  // course dropped it) is nothing to revisit here.
  const taught = taughtConcepts(curriculum, scores);
  // Without a curriculum there is no course to compare with.
  const confidentlyWrong = findConfidentlyWrong(ratings).filter((c) => !Array.isArray(curriculum?.lessons) || taught.has(c));

  return {
    recentAccuracy,
    overallAccuracy,
    trend,
    difficulty,
    engagement,
    concepts,
    calibration,
    confidentlyWrong,
    // No time zone here, so no time of day.
    learner: describeLearner(learnerRecord),
    exerciseCount: exercises.length,
    recommendations: generateRecommendations(recentAccuracy, trend, engagement, concepts),
  };
}

export function formatStudentModel(model) {
  const lines = [
    '## Student Model (computed)',
    '',
    '## Accuracy',
    `- **Recent (last 5):** ${Math.round(model.recentAccuracy * 100)}%`,
    `- **Overall:** ${Math.round(model.overallAccuracy * 100)}% across ${model.exerciseCount} exercises`,
    `- **Trend:** ${model.trend}`,
    '',
    '## Difficulty',
    `- **Current level:** ${model.difficulty.level} (${model.difficulty.label})`,
    `- **Adjustment:** ${model.difficulty.adjustment}`,
    '',
    '## Engagement',
    `- **Level:** ${model.engagement}`,
    '',
    '## Concepts',
  ];

  if (model.concepts.solid.length) {
    lines.push(`- **Solid:** ${model.concepts.solid.join(', ')}`);
  }
  if (model.concepts.shaky.length) {
    lines.push(`- **Shaky (needs reinforcement):** ${model.concepts.shaky.join(', ')}`);
  }

  if (model.calibration) {
    const { count, match, tendency } = model.calibration;
    lines.push('', '## Confidence');
    lines.push(`- **Calibration:** confidence matched the score ${match}% over ${count} ratings (${TENDENCY[tendency]})`);
    if (model.confidentlyWrong.length) lines.push(`- **Confidently wrong:** ${model.confidentlyWrong.join(', ')}`);
  }

  if (model.recommendations.length) {
    lines.push('', '## Recommendations');
    for (const r of model.recommendations) {
      lines.push(`- ${r}`);
    }
  }

  const learner = model.learner ? formatLearner(model.learner) : [];
  if (learner.length) lines.push('', ...learner); // #211

  return lines.join('\n');
}

// ── Confidence (#210) ───────────────────────────────────────

const RATINGS_HEADING = '## Confidence ratings';
const SURE = 4; // a 4 or 5 out of 5
const WRONG_BELOW = 0.4; // as a lesson grade counts "incorrect"

export const isConfidence = (value) => Number.isInteger(value) && value >= 1 && value <= 5;

/**
 * The ratings a learning log carries, oldest first: `{ confidence, score, concepts }`. The log is
 * rewritten after every lesson, so each one carries the earlier ratings forward. `concepts` are
 * those the rating is still evidence about: a later pass takes a concept off it.
 */
export function parseConfidence(learningMd) {
  // The last such section: the log writes it after the model-written text.
  const parts = String(learningMd || '').split(new RegExp(`^${RATINGS_HEADING}$`, 'm'));
  if (parts.length < 2) return [];
  const ratings = [];
  for (const [, confidence, score, list] of parts.at(-1).matchAll(/^- ([1-5])\/5 scored ([\d.e+-]+) on (\[.*\])$/gm)) {
    try {
      ratings.push({ confidence: Number(confidence), score: Number(score), concepts: JSON.parse(list) });
    } catch { /* an edited or cut line is no rating */ }
  }
  return ratings;
}

export function formatConfidence(ratings) {
  if (!ratings.length) return [];
  return [RATINGS_HEADING, ...ratings.map((r) => `- ${r.confidence}/5 scored ${r.score} on ${JSON.stringify(r.concepts)}`)];
}

// Concepts whose newest rating was sure and wrong, newest first.
function findConfidentlyWrong(ratings) {
  const latest = new Map();
  for (const { confidence, score, concepts } of [...ratings].reverse()) {
    for (const concept of concepts) {
      if (!latest.has(concept)) latest.set(concept, confidence >= SURE && score < WRONG_BELOW);
    }
  }
  return [...latest].filter(([, wrong]) => wrong).map(([concept]) => concept);
}

// ── Parsing ─────────────────────────────────────────────────

export const CONCEPT_SCORES_HEADING = '## Concept scores';

/**
 * Every concept-score row in a learning log, oldest first: `{ day, revision, entries }`.
 * #336: a row names its course revision when that is not "1", since a lesson number
 * means something only within one revision.
 */
export function parseConceptScoreRows(learningMd) {
  const rows = [];
  const log = String(learningMd || '');
  // #512: Module quiz rows already contain the same evidence as ordinary lesson rows.
  const heading = /^## Concept scores$/m.test(log) ? /^## Concept scores$/m : /^## Module quiz scores$/m;
  const sections = log.split(heading);
  if (sections.length < 2) return rows;
  const section = sections.at(-1).split(/^## /m)[0];
  for (const [, row] of section.matchAll(/^- (\[.*\])$/gm)) {
    try {
      const [day, entries, revision, position, earned] = JSON.parse(row);
      rows.push({ day, revision: revisionOf(revision), entries: new Map(entries.filter(([concept, score]) =>
        typeof concept === 'string' && typeof score === 'number' && score >= 0 && score <= 1)),
      ...(Number.isSafeInteger(position) && position >= 0 && { position }),
      ...(Number.isSafeInteger(earned) && earned > 0 && { earned }) });
    } catch { /* an edited or cut line is no result */ }
  }
  return rows;
}

/** The scores by lesson number that count for this curriculum: its revision's, and those its carryover maps (#336). */
export function parseConceptScores(learningMd, curriculum) {
  const byRevision = new Map();
  for (const { day, revision, entries } of parseConceptScoreRows(learningMd)) {
    if (!byRevision.has(revision)) byRevision.set(revision, {});
    byRevision.get(revision)[String(day)] = entries;
  }
  const scores = recordsForRevision((revision) => byRevision.get(revision), curriculum);
  return new Map(Object.entries(scores).map(([day, entries]) => [Number(day), entries]));
}

/**
 * #336: the lessons whose scores parseConceptScores takes from an earlier revision through the
 * carryover, by new number: `{ revision, day }`, the revision and number they were earned under.
 */
export function carriedScores(learningMd, curriculum) {
  const carried = new Map();
  for (const [day, row] of countedRows(learningMd, curriculum)) {
    if (!row.carried) continue;
    // Where it stood among its revision's completed lessons, when the row says (#336), and when it
    // was earned: the one order that holds across revisions.
    carried.set(day, { revision: row.revision, day: row.day, position: row.position ?? row.day - 1,
      ...(row.earned && { earned: row.earned }) });
  }
  return carried;
}

/** #336: when each counted lesson's scores were earned (ms), for the rows that say. */
export function scoreTimes(learningMd, curriculum) {
  const times = new Map();
  for (const [day, row] of countedRows(learningMd, curriculum)) if (row.earned) times.set(day, row.earned);
  return times;
}

function countedRows(learningMd, curriculum) {
  const byRevision = new Map();
  for (const row of parseConceptScoreRows(learningMd)) {
    if (!byRevision.has(row.revision)) byRevision.set(row.revision, {});
    byRevision.get(row.revision)[String(row.day)] = row;
  }
  let selected;
  try { selected = selectRecords((revision) => byRevision.get(revision), curriculum); } catch { return new Map(); }
  return new Map(Object.entries(selected.records).map(([day, row]) =>
    [Number(day), { ...row, carried: selected.sources.has(day) }]));
}

/**
 * #336: the completed lessons in the order they were finished. Lessons the carryover brought
 * (the overlay marks their completion `carriedFrom`; a carried score says the same) were finished
 * before any lesson of this revision, so they come first, in their source revision's order; this
 * revision's own follow in curriculum order, the order it is taught. A retest's `at` (lessons
 * completed when it was taken) counts positions in this order.
 */
export function completedInOrder(curriculum, carried = new Map()) {
  const completed = (curriculum?.lessons || []).filter((l) => l?.status === 'completed');
  const day = (lesson) => lesson.day || lesson.lesson;
  // A carried score knows its lesson's place in its own revision; a bare carried completion
  // has only its number there.
  const place = (lesson) => {
    const scored = carried.get(day(lesson));
    if (scored) return scored.position;
    const from = lesson.carriedFrom;
    return from && Number.isFinite(from.day) ? from.day - 1 : undefined;
  };
  // Every lesson finished since #336 has a row saying when, scored or not, and those times hold
  // across revisions. A carried lesson without one was finished before any that has one, so those
  // come first, in their source revision's order: its lesson numbers, the order it taught them.
  // (A score's position also counts what its revision had inherited, which a lesson number
  // does not, so positions only rank retests.)
  const source = (lesson) => carried.get(day(lesson))?.revision ?? lesson.carriedFrom?.revision;
  const sourceDay = (lesson) => carried.get(day(lesson))?.day ?? lesson.carriedFrom.day;
  const brought = completed.filter((l) => place(l) !== undefined);
  const sources = [...new Set(brought.map(source))];
  const key = (lesson) => [carried.get(day(lesson))?.earned ?? 0, sources.indexOf(source(lesson)), sourceDay(lesson)];
  const byOrder = (a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  };
  return [
    ...brought.sort(byOrder),
    ...completed.filter((l) => place(l) === undefined),
  ];
}

function parseExerciseHistory(learningMd) {
  if (!learningMd) return [];

  const exercises = [];
  const resultPattern = /\*\*Last exercise:\*\*\s*(correct|incorrect|pending)/gi;
  let m;
  while ((m = resultPattern.exec(learningMd)) !== null) {
    exercises.push({ result: m[1].toLowerCase() });
  }

  const results = { '✓': 'correct', '◐': 'partial', '✗': 'incorrect' };
  const historyPattern = /([✓◐✗])(?=\s|$)/g;
  while ((m = historyPattern.exec(learningMd)) !== null) {
    exercises.push({ result: results[m[1]] });
  }

  return exercises;
}

function parseEngagement(learningMd) {
  if (!learningMd) return 'unknown';

  // The lesson log records minimal | brief | engaged | high; both disengaged labels are this model's "low"
  const logged = learningMd.match(/\*\*Engagement:\*\*\s*(\w+)/i)?.[1].toLowerCase();
  if (logged === 'minimal' || logged === 'brief') return 'low';
  if (logged === 'engaged' || logged === 'high' || logged === 'low') return logged;

  if (/engagement.*low/i.test(learningMd)) return 'low';
  if (/engagement.*high/i.test(learningMd)) return 'high';
  if (/trending shorter/i.test(learningMd)) return 'declining';
  return 'steady';
}

// ── Computation ─────────────────────────────────────────────

function computeAccuracy(exercises, windowSize) {
  if (!exercises.length) return 0.5;

  const window = exercises.slice(-windowSize);
  const scored = window.filter((e) => e.result !== 'pending');
  if (!scored.length) return 0.5;

  const points = { correct: 1, partial: 0.5, incorrect: 0 };
  return scored.reduce((sum, e) => sum + points[e.result], 0) / scored.length;
}

function computeTrend(exercises, windowSize) {
  if (exercises.length < 4) return 'insufficient data';

  const half = Math.floor(windowSize / 2);
  const recent = exercises.slice(-half);
  const earlier = exercises.slice(-(half * 2), -half);

  if (!recent.length || !earlier.length) return 'insufficient data';

  const recentAcc = computeAccuracy(recent, recent.length);
  const earlierAcc = computeAccuracy(earlier, earlier.length);
  const delta = recentAcc - earlierAcc;

  if (delta > 0.15) return 'improving';
  if (delta < -0.15) return 'declining';
  return 'plateaued';
}

function computeDifficulty(recentAccuracy, trend, curriculum) {
  // Find current difficulty from next pending lesson
  const nextLesson = curriculum?.lessons?.find((l) => l.status === 'pending');
  const baseDifficulty = nextLesson?.difficulty || 3;

  let level = baseDifficulty;
  let adjustment = 'none';

  if (recentAccuracy > 0.8 && trend !== 'declining') {
    level = Math.min(5, baseDifficulty + 1);
    adjustment = 'bump up — student is breezing through';
  } else if (recentAccuracy < 0.4) {
    level = Math.max(1, baseDifficulty - 1);
    adjustment = 'drop back — student needs more scaffolding';
  } else if (trend === 'plateaued' && recentAccuracy > 0.5) {
    level = Math.min(5, baseDifficulty + 1);
    adjustment = 'nudge up — plateaued, ready for a challenge';
  } else if (trend === 'declining') {
    level = Math.max(1, baseDifficulty - 1);
    adjustment = 'ease off — accuracy declining';
  }

  const labels = { 1: 'review', 2: 'accessible', 3: 'standard', 4: 'challenging', 5: 'peak' };
  return { level, label: labels[level] || 'standard', adjustment };
}

/**
 * #512: Only scored concepts have mastery evidence. A retest settles its one
 * concept over every lesson completed before it (#227).
 */
/** The concepts a course teaches or its counted scores grade (#336). */
function taughtConcepts(curriculum, conceptScores) {
  const taught = new Set((curriculum?.lessons || []).flatMap((l) => (Array.isArray(l?.concepts) ? l.concepts : [])));
  for (const entries of conceptScores.values()) for (const concept of entries.keys()) taught.add(concept);
  return taught;
}

function classifyConcepts(curriculum, retested, conceptScores, carried = new Map(), times = new Map()) {
  if (!curriculum?.lessons) return { solid: [], shaky: [] };

  const completed = completedInOrder(curriculum, carried);
  // #336: `at` counts lessons of the revision the retest was taken in. One from another revision
  // came before every lesson earned in this one, so their grades are newer evidence. A score the
  // carryover brought from the retest's own revision keeps its place there: lesson N of that
  // revision ranks as its Nth lesson. A retest from another revision counts only for a concept
  // this course still teaches or grades, so a rebuilt course is never held back on removed material.
  const own = curriculumRevision(curriculum);
  const revisionOfRetest = (result) => result.revision ?? FIRST_REVISION;
  // When both say when they happened, that settles it, across revisions as within one.
  const outranks = (result, i, day) => {
    if (result.time && times.has(day) && result.time !== times.get(day)) return result.time > times.get(day);
    if (revisionOfRetest(result) === own) return result.at > i;
    const source = carried.get(day);
    return source?.revision === revisionOfRetest(result) && result.at > source.position;
  };
  const taught = taughtConcepts(curriculum, conceptScores);
  const counted = Object.fromEntries(Object.entries(retested).filter(([concept, result]) =>
    revisionOfRetest(result) === own || taught.has(concept)));

  const conceptStatus = new Map(Object.entries(counted).map(([concept, result]) =>
    [concept, result.passed ? 'solid' : 'shaky']));
  for (const [i, lesson] of completed.entries()) {
    const day = lesson.day || lesson.lesson;
    for (const [concept, score] of conceptScores.get(day) || []) {
      if (counted[concept] && outranks(counted[concept], i, day)) continue;
      conceptStatus.set(concept, score >= 0.7 ? 'solid' : 'shaky');
    }
  }

  const solid = [];
  const shaky = [];
  for (const [concept, status] of conceptStatus) {
    if (status === 'solid') solid.push(concept);
    else shaky.push(concept);
  }

  return {
    solid: solid.slice(0, 10),
    shaky: shaky.slice(0, 10),
  };
}

function generateRecommendations(accuracy, trend, engagement, concepts) {
  const recs = [];

  if (accuracy > 0.8) recs.push('Skip diagnostic — go straight to a challenge');
  if (accuracy < 0.4) recs.push('Use more analogies and concrete examples before abstract concepts');
  if (trend === 'declining') recs.push('Shorter sessions, more encouragement, check if topic is still interesting');
  if (trend === 'plateaued') recs.push('Vary the exercise format — try teach-back or real-world application');
  if (engagement === 'low' || engagement === 'declining') recs.push('Lead with a curiosity hook, end with a cliffhanger for next time');
  if (concepts.shaky.length > 2) recs.push(`Reinforce before proceeding: ${concepts.shaky.slice(0, 3).join(', ')}`);
  if (!recs.length) recs.push('Standard delivery — student is on track');

  return recs;
}
