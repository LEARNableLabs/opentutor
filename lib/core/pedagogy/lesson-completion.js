/**
 * What happens after a lesson ends.
 *
 * This is the adaptive half of the tutor: grade the session, write the learning
 * log, and run the DeliberatePractitioner so the next lesson can be calibrated.
 * It lived only in the Telegram bot, which meant web and serverless students got
 * a good conversation and a tutor that never learned anything about them (#106).
 *
 * Platform-agnostic: everything goes through the store interface, so the bot,
 * the local web server and the Vercel routes all call the same code.
 */

import { conceptKey, registerConcepts, recordLessonRetest, recordReviewResult, retentionStatus } from '../spaced-repetition.js';
import { chatRevisits } from '../chat-signals.js';
import { evaluatePractice, formatPracticeFeedback, namesConcept, parseRetested, withRetest, retestOutcome } from '../deliberate-practice.js';
import { isConfidence, parseConfidence, formatConfidence, parseConceptScoreRows, CONCEPT_SCORES_HEADING } from '../student-model.js';
import { recordLesson } from '../learner-record.js';
import { FIRST_REVISION, curriculumRevision } from '../progress.js';
import { extractLifeContext } from '../learner-context.js';

/**
 * Read engagement out of the conversation. Multi-signal rather than length
 * alone: a short "why?" is more engaged than a long shrug.
 */
export function assessEngagement(history = []) {
  const studentMessages = history.filter((m) => m.role === 'user');
  if (!studentMessages.length) return 'minimal';

  const avgLength = studentMessages.reduce((sum, m) => sum + String(m.content).length, 0) / studentMessages.length;
  const askedQuestions = studentMessages.some((m) => String(m.content).includes('?'));
  const usedReasoning = studentMessages.some((m) => /because|since|therefore|so that/i.test(m.content));
  const optedOut = studentMessages.some((m) => /^(skip|next|move on|idk|i don'?t know)$/i.test(String(m.content).trim()));

  if (optedOut) return 'minimal';
  if (askedQuestions) return 'high';
  if (usedReasoning && avgLength > 20) return 'high';
  if (studentMessages.length >= 3 && avgLength > 15) return 'engaged';
  if (avgLength > 30) return 'engaged';
  if (avgLength > 10) return 'brief';
  return 'minimal';
}

/** Turn the hidden per-step scores into the grade stored against the lesson. */
export function gradeFromAssessments(assessments = [], fallback) {
  // #214: The opener tests earlier material, so today's grade comes from today's questions.
  const current = assessments.filter(({ step }) => step !== 'retrieval');
  const scored = current.filter((a) => !a.assisted);
  // #465: Engagement can stand in for a missing grade, but guided practice is known evidence.
  if (!scored.length) return current.length ? 'assisted' : fallback;
  const avg = scored.reduce((sum, a) => sum + (a.score || 0), 0) / scored.length;
  return avg >= 0.7 ? 'correct' : avg >= 0.4 ? 'partial' : 'incorrect';
}

// A BLOCK's review passes when every step was graded, none incorrect, and the average is
// correct, on the thresholds above. Every step tests the blocked concept (reviewLesson).
function passedReview({ steps = [], assessments = [] }) {
  const scores = steps.map((step) => assessments.find((a) => a.step === step && !a.assisted)?.score);
  return scores.length > 0 && scores.every((s) => s >= 0.4) && scores.reduce((sum, s) => sum + s, 0) / scores.length >= 0.7;
}


export function lessonResultMark(engagement) {
  if (engagement === 'skipped' || engagement === 'assisted') return '';
  // The learning log feeds difficulty calibration, so a partial grade needs its own mark (#322).
  if (engagement === 'partial') return '◐';
  return ['high', 'engaged', 'correct'].includes(engagement) ? '✓' : '✗';
}

// #210: each rating sits next to the score of the step it was given with.
export function stepScores(assessments = [], deliveryType) {
  return assessments
    .map((a) => {
      // #512: Ordinary logs keep the question phase for difficulty and confidence review.
      const label = deliveryType === 'review' ? a.concept ?? a.step : a.step;
      return `${label}=${a.score ?? 'ungraded'}${a.assisted ? ' (assisted)' : ''}${isConfidence(a.confidence) ? ` (confidence ${a.confidence}/5)` : ''}`;
    })
    .join(', ') || 'no assessments';
}

export function assessedConcept(lesson, planned, shown) {
  // #512: The planned question can name a target only when the student actually saw it.
  if (typeof planned !== 'string' || !planned.trim() || typeof shown !== 'string' || !shown.trimEnd().endsWith(planned.trim())) return;
  const matches = [...new Set(lesson?.concepts || [])].filter((concept) =>
    typeof concept === 'string' && concept.trim() && namesConcept(planned, concept));
  if (matches.length === 1) return matches[0];
}

function lessonConceptScores(session) {
  // #512: Keep the latest unassisted score for each assessed concept, as module quizzes do.
  // Opening retrieval and standalone reviews already record their outcomes as retests.
  return new Map((session.assessments || [])
    .filter(({ step, concept, score, assisted }) => step !== 'retrieval' && !assisted
      && typeof concept === 'string' && concept.trim() && typeof score === 'number' && score >= 0 && score <= 1)
    .map(({ concept, score }) => [concept, score]));
}

export function carryConceptScores(previousLog, { lesson, session, grade, revision = FIRST_REVISION, now = Date.now() }) {
  // #336: where the lesson stands among its revision's completed lessons: those finished before it.
  const position = Number.isSafeInteger(session.completedLessons) && session.completedLessons >= 0 ? session.completedLessons : undefined;
  // #512: Each new log replaces the previous one, so carry forward graded concepts by lesson.
  // #336: every revision's rows are carried, so a rolled-back course finds its own again.
  const scores = new Map(parseConceptScoreRows(previousLog).map((row) => [`${row.revision}:${row.day}`, row]));
  if (!session.isReview) {
    const entries = grade !== 'skipped' ? lessonConceptScores(session) : new Map();
    const day = lesson.day || lesson.lesson;
    // #336: a lesson with no scores still gets a row, to say when it was finished: carried into
    // a rebuilt course, it is ordered among the others by that. It never replaces a scored row.
    if (entries.size || !scores.has(`${revision}:${day}`)) {
      scores.delete(`${revision}:${day}`);
      // When it was earned orders it against evidence from any revision (#336).
      scores.set(`${revision}:${day}`, { day, revision, entries, ...(position !== undefined && { position }), earned: now });
    }
  }
  // The final section is server-written even when prose earlier in the log contains the same heading.
  const row = ({ day, revision: r, entries, position, earned }) => (earned ? [day, [...entries], r, position ?? null, earned]
    : position !== undefined ? [day, [...entries], r, position] : r === FIRST_REVISION ? [day, [...entries]] : [day, [...entries], r]);
  return [CONCEPT_SCORES_HEADING, ...[...scores.values()].map((r) => `- ${JSON.stringify(row(r))}`)];
}

/**
 * The ratings the next learning log carries (#210): the earlier ones, then this session's. A passed
 * retest or a later pass on the same concept takes it off the earlier ratings, so an old
 * confident error stops asking for a REVISIT. This session's own ratings come after that.
 */
export function carryRatings(previousLog, { session, lesson, outcome, grade }) {
  const passed = new Set(outcome?.passed ? [outcome.concept] : []);
  // #512: A correct lesson grade can still contain a miss on a particular concept.
  if (!session.isReview && grade !== 'skipped') {
    for (const [concept, score] of lessonConceptScores(session)) {
      if (score >= 0.7) passed.add(concept);
    }
  }
  const earlier = parseConfidence(previousLog)
    .map((r) => ({ ...r, concepts: r.concepts.filter((c) => !passed.has(c)) }));
  const own = (session.isReview ? [session.reviewConcept] : lesson.concepts || []).filter(Boolean);
  const retrieved = [session.retestConcept || session.retrievalConcept].filter(Boolean);
  const now = (session.assessments || [])
    .filter((a) => !a.assisted && isConfidence(a.confidence) && typeof a.score === 'number')
    .map(({ step, concept, confidence, score }) => ({
      confidence, score, concepts: concept ? [concept] : step === 'retrieval' ? retrieved : own,
    }));
  return [...earlier, ...now].slice(-20);
}

export function buildLearningLog({ curriculum, topicSlug, lesson, session, engagement, ratings = [], conceptScores = [] }) {
  const lessons = curriculum?.lessons || [];
  const completed = lessons.filter((l) => l.status === 'completed');
  const pending = lessons.filter((l) => l.status === 'pending');
  const next = pending[0];
  const lessonDay = lesson.day || lesson.lesson;
  const history = session.history || [];
  const studentMessages = history.filter((m) => m.role === 'user');

  const recent = completed.map((l) => lessonResultMark(l.engagement))
    .filter(Boolean)
    .slice(-5)
    .join(' ');

  const avg = (pick) => (studentMessages.length
    ? Math.round(studentMessages.reduce((sum, m) => sum + pick(m), 0) / studentMessages.length)
    : 0);

  return [
    `# Learning Log: ${curriculum?.topic || topicSlug}`,
    '',
    '## Position',
    `- **Last lesson:** Day ${lessonDay} — ${lesson.title}`,
    `- **Next lesson:** ${next ? `Day ${next.day || next.lesson} — ${next.title}` : 'Curriculum complete'}`,
    `- **Progress:** ${completed.length}/${lessons.length} lessons (${lessons.length ? Math.round((completed.length / lessons.length) * 100) : 0}%)`,
    '',
    '## Accuracy Trend',
    `- **Last 5:** ${recent || 'no data yet'}`,
    `- **Engagement:** ${engagement}`,
    `- **Step scores:** ${stepScores(session.assessments, session.deliveryType)}`,
    `- **Exercise format:** ${session.exerciseFormat || 'socratic'}`,
    '',
    '## Session',
    `- **Date:** ${new Date().toISOString().split('T')[0]}`,
    `- **Time:** ${new Date().toLocaleTimeString('en-US', { hour12: false })}`,
    `- **Exchanges:** ${history.length}`,
    `- **Avg answer length:** ${avg((m) => String(m.content).length)} chars`,
    `- **Avg response time:** ${Math.round(avg((m) => m.responseTimeMs || 0) / 1000)}s`,
    '',
    '## Notes for Next Session',
    `Last covered: ${lesson.title}. Concepts: ${(lesson.concepts || []).join(', ')}.`,
    session.plan?.goal ? `Goal was: ${session.plan.goal}` : '',
    ['minimal', 'brief'].includes(engagement) ? 'Student gave short answers — try more engaging hooks next time.' : '',
    ...formatConfidence(ratings),
    ...conceptScores,
  ].filter(Boolean).join('\n');
}

/**
 * Grade the session, mark the lesson complete, write the learning log, add the lesson
 * to the learner record, and run the DeliberatePractitioner. Returns what happened so a caller can log it.
 *
 * `session` is the in-flight lesson: { history, assessments, plan, exerciseFormat, isReview, startedAt }.
 */
export async function completeLesson({ state, topicSlug, lesson, session, skipped = false, onCompletionPersisted, getAdapter, answeredAt = Date.now(), timeZone }) {
  const engagement = assessEngagement(session.history);
  // A skipped lesson advances progress without grading its concepts from unfinished work.
  const attempts = session.assessments || [];
  // #464: finishing after answering only a retrieval question earns participation without grading today's material.
  const noCurrentGrade = session.skippedQuestions > 0 && attempts.every(({ step }) => step === 'retrieval');
  const grade = skipped ? 'skipped' : gradeFromAssessments(attempts, noCurrentGrade ? 'assisted' : engagement);
  const lessonDay = lesson.day || lesson.lesson;

  if (!session.isReview) {
    // #336: filed under the revision the lesson was taught from, never a later one's same number.
    const revision = session.courseRevision;
    await state.markLessonComplete(topicSlug, lessonDay, grade, ...(revision == null ? [] : [{ revision }]));
    onCompletionPersisted?.();
  }

  const curriculum = await state.readCurriculum(topicSlug);
  const reviewId = session.isReview ? session.id : undefined;
  // #465: Without enough unaided evidence to pass or fail, leave an assisted review due.
  const passed = session.isReview && passedReview(session);
  const assistedReview = session.isReview && !passed && attempts.some((a) => a.assisted)
    && !attempts.some((a) => !a.assisted && a.score < 0.4);
  const outcome = assistedReview || (skipped && session.isReview) ? null : retestOutcome(session, { passedReview: passed });
  const unaidedScores = attempts.filter((a) => !a.assisted && typeof a.score === 'number').map((a) => a.score);
  const avgReviewScore = unaidedScores.length ? unaidedScores.reduce((sum, s) => sum + s, 0) / unaidedScores.length : 1;
  const reviewQuality = !outcome ? null : !outcome.passed ? 'wrong' : avgReviewScore < 0.85 ? 'hard' : 'easy';
  const retest = session.retrievalReview ?? (outcome && { concept: outcome.concept, quality: reviewQuality });
  let retention = [];
  // Spaced repetition (#327): a retest moves its concept's schedule, a lesson starts its concepts'.
  // An ordinary lesson stays completed if scheduling fails. A review needs its new
  // schedule saved before the caller can clear the active review.
  try {
    const registerLesson = !skipped && !session.isReview && !noCurrentGrade;
    if (retest || registerLesson) {
      let snapshot = [];
      await state.updateProgress((p) => {
        const records = (p.spaced_repetition ??= {});
        const completionId = session.id || session.eventId || null;
        const preservedKeys = new Set();
        const touched = [];
        const addTouched = (name, quality = null) => {
          if (typeof name !== 'string' || !name.trim()) return;
          const key = conceptKey(topicSlug, name);
          if (!touched.some((entry) => entry.key === key)) touched.push({ key, name: name.trim(), quality });
        };
        if (retest && !session.isReview) {
          // Retry a retrieval in the zone of its accepted answer, even if this turn came from another device (#513).
          const { answeredAt: retestAnsweredAt, timeZone: retestZone = timeZone } = retest;
          const retestId = session.eventId || session.id;
          const retestAt = new Date(retestAnsweredAt ?? Date.now()).getTime();
          recordLessonRetest(records, topicSlug, retest.concept, retest.quality, retestId, retestAnsweredAt, retestZone);
          const retestKey = conceptKey(topicSlug, retest.concept);
          const retestRec = records[retestKey];
          const matchesRetest = Boolean(retestRec)
            && (!retestId || retestRec.last_retest_id === retestId)
            && !(retestRec.reviewed_at > retestAt);
          if (matchesRetest && completionId) retestRec.last_lesson_id = completionId;
          else if (!matchesRetest) preservedKeys.add(retestKey);
          addTouched(retest.concept, matchesRetest ? retest.quality : null);
        } else if (retest && outcome) {
          // A concept the schedule has not met (a course from before it, a BLOCK's concept) starts here: the result counts.
          registerConcepts(records, topicSlug, [outcome.concept], answeredAt, timeZone);
          const record = records[conceptKey(topicSlug, outcome.concept)];
          // The schedule can have committed before the review's counter-only record was saved.
          if (!reviewId || record.last_review_id !== reviewId) {
            recordReviewResult(records, topicSlug, outcome.concept, reviewQuality, answeredAt, timeZone);
            if (reviewId) record.last_review_id = reviewId;
          }
          if (completionId && (!reviewId || record.last_review_id === reviewId)) {
            record.last_lesson_id = completionId;
          }
          addTouched(outcome.concept, reviewQuality);
        }
        if (registerLesson) {
          registerConcepts(records, topicSlug, lesson.concepts, answeredAt, timeZone);
          for (const concept of lesson.concepts || []) {
            const key = conceptKey(topicSlug, concept);
            const rec = records[key];
            if (rec && completionId && !preservedKeys.has(key) && !(rec.reviewed_at > answeredAt)) {
              rec.last_lesson_id = completionId;
            }
            addTouched(concept);
          }
        }
        snapshot = touched.flatMap(({ key, name, quality }) => {
          const rec = records[key];
          if (!rec) return [];
          return [{
            concept: rec.concept || name,
            status: retentionStatus(rec, quality),
            interval: rec.interval,
            nextReview: rec.next_review,
            reps: rec.reps,
            streak: rec.streak,
            ...(quality && { quality }),
          }];
        });
      });
      retention = snapshot;
    }
  } catch (err) {
    console.error('[lesson] spaced repetition update failed:', err.message);
    if (session.isReview) throw err;
  }

  let previousLog = '';
  try {
    previousLog = await state.readDomainFile(topicSlug, 'learning.md');
  } catch (err) {
    // The earlier ratings are worth less than the record of the lesson just done (#210).
    console.error('[lesson] earlier confidence ratings could not be read:', err.message);
  }
  // Replaying an interrupted review must not append the same confidence rating twice.
  const attemptLine = reviewId && `- **Review attempt:** ${reviewId}`;
  let learningMd = previousLog;
  if (!attemptLine || !previousLog?.split('\n').includes(attemptLine)) {
    const ratings = carryRatings(previousLog, { session, lesson, outcome, grade });
    const conceptScores = carryConceptScores(previousLog, { lesson, session, grade, revision: session.courseRevision ?? curriculumRevision(curriculum) });
    learningMd = buildLearningLog({ curriculum, topicSlug, lesson, session, engagement, ratings, conceptScores });
    if (attemptLine) learningMd += `\n${attemptLine}`;
    await state.writeDomainFile(topicSlug, 'learning.md', learningMd);
  }

  try {
    await recordLesson(state, { topicSlug, session, engagement }); // #211
  } catch (err) {
    console.error('[lesson] learner record failed:', err.message); // the lesson is saved either way
  }
  // #211: what the student said about their goals and work, at most once per lesson. It never throws.
  if (!skipped && getAdapter) await extractLifeContext({ state, topicSlug, session, getAdapter });

  let directives = [];
  try {
    // A passed retest settles its concept before the practitioner looks, which releases a BLOCK on
    // it. Anything less leaves the BLOCK standing, engagement included (#149).
    const before = parseRetested(await state.readDomainFile(topicSlug, 'practice-feedback.md'));
    const retested = withRetest(before, outcome, curriculum, { openedThisLesson: !session.isReview, revision: session.courseRevision, completedBefore: session.completedLessons, startedAt: session.startedAt });
    // Practice evaluation does not use the profile, whose read can fail independently (#322).
    const evaluation = evaluatePractice(learningMd, curriculum, '', retested, await chatRevisits(state, topicSlug));
    await state.writeDomainFile(topicSlug, 'practice-feedback.md',
      formatPracticeFeedback(evaluation, curriculum?.topic || topicSlug, curriculumRevision(curriculum)));
    directives = evaluation.directives;
  } catch (err) {
    // A failed evaluation must not cost the student their completed lesson. It is
    // logged, never swallowed (#117).
    console.error('[lesson] practice evaluation failed:', err.message);
  }

  return { engagement, grade, directives, curriculum, retest: outcome, retention };
}
