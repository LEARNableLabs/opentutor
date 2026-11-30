/**
 * Student model — computes adaptive difficulty, accuracy trends,
 * and engagement signals from learning history.
 *
 * Reads learning.md + curriculum progress. Produces a structured
 * assessment the Teacher uses to calibrate each lesson.
 */

// _userProfile is accepted for interface stability but not yet consumed by the model.
// `retested`: the concepts the student passed on a retest, from the practice feedback (#227).
export function buildStudentModel(learningMd, curriculum, _userProfile, retested = {}) {
  const exercises = parseExerciseHistory(learningMd);
  const recentAccuracy = computeAccuracy(exercises, 5);
  const overallAccuracy = computeAccuracy(exercises, exercises.length);
  const trend = computeTrend(exercises, 5);
  const difficulty = computeDifficulty(recentAccuracy, trend, curriculum);
  const engagement = parseEngagement(learningMd);
  const concepts = classifyConcepts(exercises, curriculum, retested);
  const ratings = parseConfidence(learningMd);
  const calibration = computeCalibration(ratings);
  const confidentlyWrong = findConfidentlyWrong(ratings);

  return {
    recentAccuracy,
    overallAccuracy,
    trend,
    difficulty,
    engagement,
    concepts,
    calibration,
    confidentlyWrong,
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

  return lines.join('\n');
}

// ── Confidence (#210) ───────────────────────────────────────

const RATINGS_HEADING = '## Confidence ratings';
const SURE = 4; // a 4 or 5 out of 5
const WRONG_BELOW = 0.4; // as a lesson grade counts "incorrect"
const TENDENCY = { over: 'surer than right', under: 'more often right than sure', even: 'no lean either way' };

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

// Over the last ten ratings, so a student who gets better at judging sees it. A confidence of 1
// to 5 reads as 0 to 1, the scale of a score; `match` is how close the two were, in percent.
function computeCalibration(ratings) {
  const gaps = ratings.slice(-10).map((r) => (r.confidence - 1) / 4 - r.score);
  if (!gaps.length) return null;
  const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const lean = mean(gaps);
  return {
    count: gaps.length,
    match: Math.round((1 - mean(gaps.map(Math.abs))) * 100),
    tendency: lean > 0.15 ? 'over' : lean < -0.15 ? 'under' : 'even',
  };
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

// Lesson grades that make a lesson's concepts count as shaky.
const SHAKY_GRADES = ['incorrect', 'minimal'];

/**
 * The latest evidence wins, per concept. A completed lesson grades all its concepts; a retest the
 * student passed (`retested`: concept → how many lessons were completed then) settles its one
 * concept, over every lesson before it (#227). Re-grading the lessons instead, as reviews once
 * did, released every other concept of those lessons untested.
 */
function classifyConcepts(exercises, curriculum, retested = {}) {
  if (!curriculum?.lessons) return { solid: [], shaky: [] };

  const completed = curriculum.lessons.filter((l) => l.status === 'completed');

  // Track the LATEST status per concept (last mention wins)
  const conceptStatus = new Map();
  for (const [i, lesson] of completed.entries()) {
    const concepts = lesson.concepts || [];
    const engagement = lesson.engagement;
    for (const c of concepts) {
      if (retested[c]?.at > i) {
        conceptStatus.set(c, retested[c].passed ? 'solid' : 'shaky');
      } else if (engagement === 'correct' || engagement === 'delivered' || engagement === 'high' || engagement === 'engaged') {
        conceptStatus.set(c, 'solid');
      } else if (SHAKY_GRADES.includes(engagement)) {
        conceptStatus.set(c, 'shaky');
      }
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
