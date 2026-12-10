/**
 * Socratic lesson delivery — adaptive multi-turn conversation.
 *
 * Three modes based on student state + context:
 *   Quick    (~1 min):  retrieval check + one question
 *   Standard (~3-5 min): retrieval → diagnostic → follow-up → application
 *   Deep     (~8-10 min): adds scaffolding, teach-back, extra examples
 *
 * Mid-lesson branching: steps expand or contract based on student answers.
 */

import { randomBytes } from 'node:crypto';
import { assessSuggestedAnswer, suggestedAnswers, settleOptions } from '../../lib/core/answer-options.js';
import { generate } from './claude.js';
import { buildLessonPlanPrompt, buildSocraticResponsePrompt, TELEGRAM_MARKDOWN, untrustedData, withoutSuggestedAnswers } from '../../lib/core/prompts.js';
import { parseFirstJson } from '../../lib/core/json.js';
import { keepVerifiedGlossary, lessonLinks } from '../../lib/core/links.js';
import { parseAssessment, readSafetyReply } from '../../lib/core/assessment.js';
import { assessedConcept, gradeFromAssessments, lessonResultMark, stepScores, carryRatings, carryConceptScores } from '../../lib/core/lesson-completion.js';
import { buildStudentModel, formatStudentModel, formatConfidence, isConfidence } from '../../lib/core/student-model.js';
import { lessonVideoResources, videoIsAvailable } from '../../lib/core/lesson-video.js';
import { selectLessonVisual, selectSceneVisual } from '../../lib/core/lesson-visual.js';
import { lessonPlanningOptions, lessonSteps, resolveLessonDelivery, resourceSummaryForStep, selectMode, assessEngagement } from '../../lib/core/lesson-mode.js';
import { evaluatePractice, formatPracticeFeedback, parseDirectives, applyDirectives, reviewLesson, parseRetested, withRetest, retestOutcome, namesConcept } from '../../lib/core/deliberate-practice.js';
import { getNextLesson, markLessonComplete, readCurriculum, readDomainFile, writeDomainFile, readUser, appendMemory, coreState } from './state.js';
import { PATHS } from './config.js';
import { appendMessage } from './session.js';
import { normalizeTelegramText, stripTelegramHtml, modelHtml, splitHtmlMessage } from './message.js';
import { escapeMarkdown } from './markdown.js';
import { registerLessonConcepts, getDueReviews, recordReview } from './spaced-repetition.js';
import { parseConceptGraph, getPrerequisites } from '../../lib/core/concept-graph.js';
import { openDatabaseFromEnv } from '../../lib/core/db.js';
import { log } from './logger.js';
import { escapeHtml, sendConceptPhoto, sendSceneCaptions, sendSceneAnimation, formatLessonGlossary, sendLessonGlossary } from './lesson-media.js';
import { usesSharedLessons } from './shared-lesson-state.js';
import { deliverSharedLesson, answerSharedLesson } from './shared-lesson.js';
import { recordBotRecall } from './recall.js';
import { reactToResult } from './ack.js';

// Lazy SQLite connection for lesson state persistence
let _db;
function getDb() {
  if (!_db) {
    try { _db = openDatabaseFromEnv(PATHS.root); } catch { return null; }
  }
  return _db;
}

// ── Active lessons (in-flight Socratic conversations) ──────

const activeLessons = {};

export function getActiveLesson(chatId) {
  if (activeLessons[chatId]) return activeLessons[chatId];
  // Fall back to persisted state (survives restart)
  const db = getDb();
  if (db) {
    try {
      const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(`active_lesson:${chatId}`);
      if (row) {
        activeLessons[chatId] = JSON.parse(row.value);
        return activeLessons[chatId];
      }
    } catch {}
  }
  return null;
}

function persistActiveLesson(chatId) {
  const db = getDb();
  if (!db) return;
  try {
    const data = activeLessons[chatId];
    if (data) {
      db.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(`active_lesson:${chatId}`, JSON.stringify(data));
    }
  } catch {}
}

export function clearActiveLesson(chatId) {
  delete activeLessons[chatId];
  const db = getDb();
  if (db) {
    try { db.prepare('DELETE FROM kv WHERE key = ?').run(`active_lesson:${chatId}`); } catch {}
  }
}

// ── Main entry: generate plan and send diagnostic ──────────

export async function deliverNextLesson(topicSlug, chatId, channel, skills) {
  if (usesSharedLessons(chatId)) {
    if (getActiveLesson(chatId)) {
      return channel.sendMessage(chatId, 'A lesson is already in progress. Answer its latest question or type skip to finish it.');
    }
    return deliverSharedLesson(topicSlug, chatId, channel, skills);
  }
  const curriculum = readCurriculum(topicSlug);

  // Read and enforce deliberate practice directives
  const feedbackMd = readDomainFile(topicSlug, 'practice-feedback.md') || '';
  const directives = parseDirectives(feedbackMd);
  const retested = parseRetested(feedbackMd);
  const constraints = applyDirectives(directives);

  // A BLOCK the last lesson raised is still reviewed, at that lesson, before "all done" (#235),
  // as the web does (#149).
  const lesson = getNextLesson(topicSlug) || (constraints.blocked ? curriculum?.lessons?.at(-1) : null);
  if (!lesson) {
    await channel.sendMessage(chatId, `🎉 <b>You've completed all ${curriculum?.lessons?.length || 0} lessons in ${curriculum?.topic || topicSlug}!</b>\n\nType /quiz for a final review, or /add to start something new.`);
    return;
  }

  await channel.sendTyping(chatId);

  const lessonDay = lesson.day || lesson.lesson;
  const learningMd = readDomainFile(topicSlug, 'learning.md') || '';
  const userProfile = readUser();

  // BLOCK — if a concept must be retested before advancing
  if (constraints.blocked) {
    log.info({ topic: topicSlug, blocked: constraints.blockedConcept }, 'blocked by deliberate practice');
    await channel.sendMessage(chatId, `Before we move on, let's make sure you've got <b>${constraints.blockedConcept}</b> down.\n\nExplain it to me in your own words — what is it and why does it matter?`);

    const review = reviewLesson(constraints.blockedConcept); // shared with the web lesson (#149)
    activeLessons[chatId] = {
    id: newLessonId(),
      topicSlug,
      lessonDay,
      lesson,
      plan: review.plan,
      // Same shape as a regular lesson — handleLessonAnswer walks `steps` and pushes to `assessments`
      steps: review.steps,
      step: 0,
      mode: 'standard',
      history: [],
      assessments: [],
      studentModel: buildStudentModel(learningMd, curriculum, userProfile, retested),
      startedAt: Date.now(),
      stepStartedAt: Date.now(),
      isReview: true,
      reviewConcept: constraints.blockedConcept,
    };
    persistActiveLesson(chatId);
    return;
  }

  log.info({ topic: topicSlug, lesson_id: lessonDay, title: lesson.title, constraints }, 'generating lesson plan');

  // Pick a concept for retrieval check (from SM-2 scheduler + REVISIT directives)
  const dueReviews = getDueReviews(topicSlug, 3);
  const revisitConcepts = constraints.revisitConcepts || [];
  const retrievalConcept = revisitConcepts[0]
    || dueReviews[0]?.concept
    || null;

  // Pick an interleave concept — prefer confusable pairs from concept map
  const completedLessons = curriculum?.lessons?.filter((l) => l.status === 'completed') || [];
  const conceptMap = readDomainFile(topicSlug, 'concept-map.md') || '';
  const currentConcepts = lesson.concepts || [];
  let interleaveConcept = null;

  if (conceptMap && currentConcepts.length > 0) {
    const mapLines = conceptMap.split('\n');
    const confusable = [];
    for (const concept of currentConcepts) {
      for (const line of mapLines) {
        if (line.toLowerCase().includes(concept.toLowerCase())) {
          const mentionedConcepts = line.match(/\*\*([^*]+)\*\*/g)?.map((m) => m.replace(/\*\*/g, '')) || [];
          for (const mentioned of mentionedConcepts) {
            if (!currentConcepts.some((c) => c.toLowerCase() === mentioned.toLowerCase())) {
              const coveredIn = completedLessons.find((l) =>
                (l.concepts || []).some((c) => c.toLowerCase() === mentioned.toLowerCase())
              );
              if (coveredIn) confusable.push(mentioned);
            }
          }
        }
      }
    }
    if (confusable.length > 0) {
      interleaveConcept = confusable[Math.floor(Math.random() * confusable.length)];
    }
  }

  if (!interleaveConcept) {
    const otherModuleLessons = completedLessons.filter((l) => l.module !== lesson.module);
    const interleaveSource = otherModuleLessons.length > 0
      ? otherModuleLessons[Math.floor(Math.random() * otherModuleLessons.length)]
      : null;
    interleaveConcept = interleaveSource?.concepts?.[0] || null;
  }

  // Build student model and select mode
  const studentModel = buildStudentModel(learningMd, curriculum, userProfile, retested);
  const modelText = formatStudentModel(studentModel);
  const mode = selectMode(studentModel, constraints);
  const planning = lessonPlanningOptions(lesson, curriculum, mode, lessonLinks(lesson.resources));
  const { type } = planning;

  // Build directive context for the lesson planner
  const directiveContext = [];
  if (constraints.difficultyOverride) directiveContext.push(`DIFFICULTY OVERRIDE: set to ${constraints.difficultyOverride}`);
  if (constraints.formatOverride) directiveContext.push(`FORMAT OVERRIDE: use ${constraints.formatOverride} format`);
  if (revisitConcepts.length) directiveContext.push(`REVISIT: weave in review of: ${revisitConcepts.join(', ')}`);
  if (constraints.requireGoal) directiveContext.push('GOAL REQUIRED: open with explicit testable goal, close with self-assessment');
  if (retrievalConcept) directiveContext.push(`RETRIEVAL: open with a retrieval check on "${retrievalConcept}" before today's questions`);
  if (interleaveConcept) directiveContext.push(`INTERLEAVE: connect the follow-up question to "${interleaveConcept}" from a different module`);
  directiveContext.push('SELF-EXPLANATION: in the application step, ask the student to explain the concept in their own words');
  const modeSteps = lessonSteps(type, mode, { ...planning, retrieval: retrievalConcept });
  directiveContext.push(`MODE: ${mode} (${modeSteps.join(' → ')})`);
  if (type === 'mini-lesson' && mode === 'quick') directiveContext.push('QUICK MODE: keep it brief — retrieval + one question/challenge, done in 60 seconds');
  if (type === 'mini-lesson' && mode === 'deep') directiveContext.push('DEEP MODE: add extra scaffolding and a teach-back step where the student explains the concept to you');
  const directiveText = directiveContext.length ? `\n\n## Deliberate Practice Directives\n${directiveContext.join('\n')}` : '';

  // Generate lesson plan (1 strong call)
  // The bot applies its directives itself (above), so they travel in the student-model text.
  const videoResources = lessonVideoResources(lesson.resources);
  const prebuiltScene = selectSceneVisual(lesson.visual);
  const completedInCourse = (curriculum?.lessons || []).filter((l) => l.status === 'completed').length;
  const firstLessonOfCourse = completedInCourse === 0;
  const botProgress = coreState.readProgress?.();
  const firstTimeEver = firstLessonOfCourse && botProgress != null && !(botProgress.history?.length > 0);
  const planPrompt = buildLessonPlanPrompt(skills, lesson, {
    teacherConfig: coreState.readDomainFile(topicSlug, 'teacher.md'),
    teachingNotes: coreState.readDomainFile(topicSlug, 'teaching-notes.md'),
    conceptMap: coreState.readDomainFile(topicSlug, 'concept-map.md'),
    resources: coreState.readDomainFile(topicSlug, 'resources.md'),
    user: coreState.readUser(),
    studentModel: modelText + directiveText,
    videoResources, prebuiltScene: prebuiltScene?.visual.scene, ...planning, mode: type === 'mini-lesson' ? undefined : mode,
    // USER.md belongs to the installation's owner (#324): a group's lesson is not set in their world (#212).
    personalize: Number(chatId) > 0,
    firstLessonOfCourse, firstTimeEver,
  });
  const planResponse = await generate(planPrompt.system, [
    { role: 'user', content: `Plan a Socratic lesson for Day ${lessonDay}: "${lesson.title}"` },
  ], { model: planPrompt.model, outputMode: planPrompt.outputMode });

  const lessonPlan = parseFirstJson(planResponse.text) || {};
  if (!Object.keys(lessonPlan).length) {
    log.error({ topic: topicSlug, lessonDay }, 'lesson plan parse failed, falling back');
  }
  const delivery = await resolveLessonDelivery({
    ...planning, mode, plan: lessonPlan, retrieval: retrievalConcept,
  });
  const { resource, steps } = delivery;
  const concept = (lesson.concepts || []).join(' and ') || lesson.title;
  const fallback = {
    diagnostic: `What do you already know about ${concept}?`,
    followUp: 'Can you think of a real-world example?',
    application: 'How would you explain this to someone else?',
    scaffolding: `What is one simple example of ${concept}?`,
    teachBack: `How would you explain ${concept} to a beginner?`,
  };
  for (const step of steps.filter((step) => step !== 'retrieval')) {
    if (typeof lessonPlan[step] === 'string' && lessonPlan[step].trim()) continue;
    lessonPlan[step] = fallback[step];
    delete lessonPlan[`${step}Options`];
    if (step === 'diagnostic') delete lessonPlan.mcOptions;
  }

  // #255: A rewritten diagnostic no longer has the exact question the key was written for.
  const plannedDiagnostic = lessonPlan.diagnostic;
  // Validate diagnostic question quality
  if (lessonPlan.diagnostic && lessonPlan.diagnostic.length < 20) {
    lessonPlan.diagnostic = `Think about this: what do you already know about ${(lesson.concepts || []).join(' and ')}? What comes to mind?`;
    log.warn({ topic: topicSlug, lessonDay }, 'diagnostic too short, using fallback');
  }
  const genericPatterns = [
    /^what do you know about/i,
    /^what have you heard about/i,
    /^tell me about/i,
    /^do you know anything about/i,
  ];
  if (genericPatterns.some((p) => p.test(lessonPlan.diagnostic))) {
    const concepts = (lesson.concepts || []).join(' and ');
    lessonPlan.diagnostic = `Here's a puzzle: ${lessonPlan.diagnostic.replace(/\?$/, '')}. Specifically, if you had to explain ${concepts} to a friend, what would you say?`;
    log.warn({ topic: topicSlug, lessonDay }, 'generic diagnostic enhanced');
  }

  // Select exercise format based on domain + student behavior
  const teacherConfig = readDomainFile(topicSlug, 'teacher.md') || '';
  const exerciseFormat = selectExerciseFormat(studentModel, lessonPlan, teacherConfig);

  // The planner's question is the retest only if it names the concept as a whole (#227); otherwise
  // the lesson asks its own, and keeps it in the plan, so the answer is graded against it.
  if (retrievalConcept && !(lessonPlan.retrieval && namesConcept(lessonPlan.retrieval, retrievalConcept))) {
    lessonPlan.retrieval = `Before we start — quick check: what's **${escapeMarkdown(retrievalConcept)}** and why does it matter?`;
    lessonPlan.retrievalOptions = null; // the planner's answers were for a different question
  }
  settleOptions(lessonPlan);
  if (plannedDiagnostic !== lessonPlan.diagnostic && lessonPlan.settledAnswerKeys) delete lessonPlan.settledAnswerKeys.diagnostic;
  const glossary = await keepVerifiedGlossary(lessonPlan.glossary, lesson.resources);
  if (glossary) lessonPlan.glossary = glossary;
  else delete lessonPlan.glossary;
  const selected = resource ? null
    : prebuiltScene ?? await selectLessonVisual(lessonPlan.visual, videoResources);
  const visual = selected?.visual;
  delete lessonPlan.visual;
  if (resource) lessonPlan.resourceUrl = resource.url;
  else delete lessonPlan.resourceUrl;
  if (resource?.summary) lessonPlan.resourceSummary = resource.summary;
  else delete lessonPlan.resourceSummary;

  // Store active lesson state with dynamic steps
  const active = {
    id: newLessonId(),
    topicSlug,
    lessonDay,
    lesson,
    // Older sessions have a curriculum type but already started on the old sequence.
    deliveryType: delivery.type,
    plan: lessonPlan,
    ...(visual?.kind === 'image' && { visual }),
    steps,
    step: 0,
    mode,
    exerciseFormat,
    history: [],
    assessments: [],
    studentModel,
    startedAt: Date.now(),
    stepStartedAt: Date.now(),
    retrievalConcept,
    interleaveConcept,
    ...(delivery.type === 'review' && { reviewConcepts: planning.reviewConcepts }),
  };
  const first = steps[0];
  const question = first === 'diagnostic' ? formatDiagnosticMessage(active) : lessonPlan[first];
  const goal = first !== 'retrieval' && lessonPlan.goal ? `**Goal:** ${lessonPlan.goal}\n\n` : '';
  const typed = delivery.type !== 'mini-lesson';
  if (typed) active.history.push({ role: 'assistant', content: question });
  activeLessons[chatId] = active;
  persistActiveLesson(chatId);

  log.info({ topic: topicSlug, lessonDay, difficulty: lessonPlan.difficulty, retrieval: retrievalConcept, interleave: interleaveConcept }, 'lesson plan generated');

  // #289: Put the resource before the question, with Telegram's own link preview.
  if (resource) await channel.sendMessage(chatId, new URL(resource.url).href, { disablePreview: false });
  const intro = firstLessonOfCourse && typeof lessonPlan.intro === 'string' && lessonPlan.intro.trim()
    ? `${lessonPlan.intro.trim().slice(0, 600)}\n\n` : '';
  const { text: msgText, msgOptions } = appendOptionsHintAndButtons(intro + goal + question, active, first);
  await sendSceneCaptions(channel, chatId, visual);
  await sendLessonReply(channel, chatId, msgText, msgOptions, glossary);
  appendMessage(chatId, 'assistant', question);
  if (typed) await sendConceptPhoto(channel, chatId, visual);
  await sendSceneAnimation(channel, chatId, visual);
  // #286: Telegram makes its own preview for the vetted lesson link.
  if (visual?.kind === 'video' && await videoIsAvailable(visual.id)) {
    await channel.sendMessage(chatId, new URL(selected.url).href, { disablePreview: false });
  }
}

// ── Handle student's answer during a Socratic lesson ───────

export async function handleLessonAnswer(text, chatId, channel, choice) {
  const active = getActiveLesson(chatId);
  if (!active) return usesSharedLessons(chatId) ? answerSharedLesson(text, chatId, channel, choice) : false;

  // Student autonomy: allow explicit control
  const lower = choice == null ? text.toLowerCase().trim() : null;
  if (lower === 'skip' || lower === 'move on' || lower === 'next') {
    await channel.sendMessage(chatId, "Got it — moving on. Type /next when you're ready.");
    if (activeLessons[chatId] === active) completeSocraticLesson(chatId, active, text);
    return true;
  }

  const answeredAt = Date.now();
  const responseTimeMs = answeredAt - (active.stepStartedAt || answeredAt);
  await channel.sendTyping(chatId);

  const stepName = active.steps[active.step];
  const typed = active.deliveryType && active.deliveryType !== 'mini-lesson';
  if (lower === 'go deeper' || lower === 'explain more') {
    // A request for help opens a scaffolding question without submitting an answer (#324).
    const steps = [...active.steps];
    const step = typed || stepName === 'scaffolding' ? active.step : active.step + 1;
    if (steps[step] !== 'scaffolding') steps.splice(step, 0, 'scaffolding');
    const prompt = [
      `The student asked for a deeper explanation of the current question. Give a concise concrete example and ask one simple scaffolding question. ${TELEGRAM_MARKDOWN}`,
      `Current step: ${stepName}`,
      untrustedData('lesson-plan', JSON.stringify(withoutSuggestedAnswers(active.plan)), 8_000),
    ].join('\n\n');
    const messages = [...active.history, { role: 'user', content: text }];
    const response = await generate(prompt, messages, { model: 'cheap', outputMode: 'student' });
    const { visible } = parseAssessment(response.text);
    if (activeLessons[chatId] !== active) return true;
    await sendLessonReply(channel, chatId, modelHtml(visible), undefined, active.plan.glossary);
    if (activeLessons[chatId] !== active) return true;
    activeLessons[chatId] = {
      ...active, mode: 'deep', steps, step, stepStartedAt: Date.now(),
      history: [...active.history, { role: 'assistant', content: visible }],
    };
    persistActiveLesson(chatId);
    appendMessage(chatId, 'assistant', visible);
    if (stepName === 'diagnostic') await sendConceptPhoto(channel, chatId, active.visual);
    return true;
  }

  const history = [...active.history, { role: 'user', content: text, responseTimeMs }];
  const steps = [...active.steps];
  log.info({ topic: active.topicSlug, lessonDay: active.lessonDay, step: stepName, mode: active.mode, responseTimeMs }, 'student answered');

  const keyedAssessment = assessSuggestedAnswer(active.plan, stepName, choice);
  let quality;
  if (stepName === 'retrieval' && active.retrievalConcept) {
    // #255: The same key settles both lesson accuracy and spaced-repetition recall.
    quality = keyedAssessment ? (keyedAssessment.score === 1 ? 'easy' : 'wrong')
      : await assessRetrievalQuality(text, active.retrievalConcept);
    // Slow but correct recall is still fragile.
    if (quality === 'easy' && responseTimeMs > 30000) quality = 'hard';
  }

  const user = readUser();
  // A strong diagnostic answer skips the follow-up, so the prompt must ask what really comes next (#255).
  // Judged by the step answered: a retrieval turn lengthens the history but changes nothing here (#420).
  const step = active.step + 1;
  if (active.mode === 'standard' && step < steps.length - 1
    && stepName === 'diagnostic' && text.length > 80 && steps[step] === 'followUp') {
    steps.splice(step, 1);
    log.info({ topic: active.topicSlug }, 'student nailed it — skipping follow-up');
  }
  const nextStep = steps[step];
  // The bot supplies the planned diagnostic with the goal and choices, so the model only gives feedback (#324).
  const deferQuestion = nextStep === 'diagnostic' || !!(nextStep && (typed || active.plan.settledAnswerKeys?.[nextStep]));
  const askAsPlanned = !deferQuestion && !!suggestedAnswers(active.plan, nextStep);
  const reviewConcept = active.reviewConcepts?.[stepName];
  const recentScores = [...(active.assessments || []), ...(keyedAssessment ? [keyedAssessment] : [])]
    .map((a) => a?.score).filter((s) => typeof s === 'number');
  const skipAphorism = recentScores.length >= 2 && recentScores.slice(-2).every((s) => s < 0.5);
  const responsePrompt = buildSocraticResponsePrompt(active.plan, text, stepName, user, {
    askAsPlanned, nextStep, deferQuestion, final: !nextStep && (typed || stepName === 'scaffolding'),
    type: active.deliveryType, reviewConcept, keyedAssessment, skipAphorism,
  });
  const response = await generate(responsePrompt.system, history, { model: responsePrompt.model, outputMode: responsePrompt.outputMode });

  const safetyReply = readSafetyReply(response.text);
  if (safetyReply) {
    // #514: Keep the current question and avoid committing a disclosure to teaching history.
    if (activeLessons[chatId] === active) await sendLessonReply(channel, chatId, modelHtml(safetyReply));
    return true;
  }

  const { assessment: modelAssessment, visible: visibleText } = parseAssessment(response.text);
  const assessment = keyedAssessment ?? modelAssessment;
  const diagnostic = nextStep === 'diagnostic';
  const question = diagnostic ? formatDiagnosticMessage(active) : deferQuestion ? active.plan[nextStep] : '';
  const goal = (diagnostic || (typed && stepName === 'retrieval')) && active.plan.goal ? `**Today's goal:** ${active.plan.goal}` : '';
  const reply = [visibleText, goal, question].filter(Boolean).join('\n\n');
  const delivered = { ...active, history, steps, step };
  const { text: msgText, msgOptions } = appendOptionsHintAndButtons(reply, delivered, nextStep);
  if (activeLessons[chatId] !== active) return true;
  await sendLessonReply(channel, chatId, msgText, msgOptions, active.plan.glossary);
  if (activeLessons[chatId] !== active) return true;

  // Only delivered turns advance the lesson and count toward review or accuracy (#324).
  history.push({ role: 'assistant', content: visibleText });
  if (question) history.push({ role: 'assistant', content: question });
  delivered.stepStartedAt = Date.now();
  if (assessment) {
    const confidence = statedConfidence(assessment.confidence, text);
    const planned = active.plan[stepName];
    const shown = active.history.at(-1)?.content ?? (active.step === 0 ? planned : undefined);
    // #512: Choices and guided retries can grade the lesson without establishing mastery.
    const numberedChoices = stepName === 'diagnostic' && active.exerciseFormat === 'mc' && Array.isArray(active.plan.mcOptions);
    const unaided = choice == null && !numberedChoices && !getOptionsForStep(active, stepName) && stepName !== 'retry';
    const concept = unaided && stepName !== 'retrieval'
      ? reviewConcept || assessedConcept(active.lesson, planned, shown) : undefined;
    delivered.assessments = [...(active.assessments || []), {
      ...assessment, step: stepName, confidence, concept,
    }];
    log.info({ step: stepName, score: assessment.score, understanding: assessment.understanding }, 'step assessment');
    void reactToResult(channel, assessment.score); // #457: best effort, never awaited into the reply
  }
  activeLessons[chatId] = delivered;
  persistActiveLesson(chatId);
  if (quality) {
    recordReview(active.topicSlug, active.retrievalConcept, quality);
    log.info({ concept: active.retrievalConcept, quality, responseTimeMs }, 'retrieval recorded');

    // Knowledge-graph credit propagation
    try {
      const conceptMapMd = readDomainFile(active.topicSlug, 'concept-map.md');
      if (conceptMapMd && quality === 'easy') {
        const graph = parseConceptGraph(conceptMapMd);
        const prereqs = getPrerequisites(graph, active.retrievalConcept);
        if (prereqs.length) {
          log.info({ concept: active.retrievalConcept, prereqs }, 'propagating mastery credit to prerequisites');
        }
      }
    } catch {}
  }

  appendMessage(chatId, 'user', text);
  appendMessage(chatId, 'assistant', visibleText);
  if (question) appendMessage(chatId, 'assistant', question);

  const recall = stepName === 'retrieval' ? recordBotRecall(`lesson:${active.id || active.topicSlug}:${active.startedAt}:${active.step}`, {
    topic: active.topicSlug, concept: active.retrievalConcept, grade: assessment?.score,
    source: 'retrieval', now: answeredAt,
  }) : undefined;

  if (step >= steps.length) {
    completeSocraticLesson(chatId, delivered, text);
    if (active.mode !== 'quick') {
      try {
        await channel.sendMessage(chatId, '\n\nWant to <b>go deeper</b> on this, or <b>move on</b> to the next topic?');
      } catch (err) {
        log.warn({ err }, 'completed lesson follow-up could not be delivered');
      }
    }
  }

  // #285: The diagnostic reply introduces the concept. Quick mode teaches it in the application feedback.
  if (!typed && (stepName === 'diagnostic' || (active.mode === 'quick' && stepName === 'application'))) {
    await sendConceptPhoto(channel, chatId, active.visual);
  }

  await recall;
  return true;
}

// #210: the grader copies a rating out of the answer. It counts only when the student typed that
// number, beside an answer: a reply that is only a rating gave nothing to be sure of.
function statedConfidence(value, text) {
  const onlyRating = /^\s*[1-5](\s*(\/|out of)\s*5)?\s*[.!]?\s*$/i.test(text);
  return isConfidence(value) && !onlyRating && new RegExp(`(?<![\\d.])${value}(?!\\d)`).test(text) ? value : undefined;
}

async function assessRetrievalQuality(answer, concept) {
  if (answer.length < 5) return 'wrong';

  try {
    const response = await generate(
      `You are assessing whether a student correctly recalled a concept. The concept is "${concept}". Rate the quality of their recall.\n\nOutput ONLY one word: "easy" (correct and confident), "hard" (partially correct or vague), or "wrong" (incorrect or irrelevant).`,
      [{ role: 'user', content: answer }],
      { model: 'cheap', outputMode: 'student' },
    );
    const rating = response.text.trim().toLowerCase();
    if (['easy', 'hard', 'wrong'].includes(rating)) return rating;
    if (rating.includes('easy')) return 'easy';
    if (rating.includes('hard')) return 'hard';
    return 'wrong';
  } catch {
    // Fallback: any substantial answer counts as "hard"
    return answer.length > 20 ? 'hard' : 'wrong';
  }
}

// ── Complete a Socratic lesson ─────────────────────────────

function completeSocraticLesson(chatId, active, _lastAnswer) {
  const { topicSlug, lessonDay, lesson, startedAt } = active;

  const engagement = assessEngagement(active.history);

  const accuracyLabel = gradeFromAssessments(active.assessments, engagement);

  // Skip marking complete if this was a review (BLOCK directive)
  if (!active.isReview) {
    appendMemory(`Socratic lesson completed: Day ${lessonDay} — ${lesson.title} (${topicSlug}). ${active.history.length} exchanges, accuracy: ${accuracyLabel}, engagement: ${engagement}`);
    markLessonComplete(topicSlug, lessonDay, accuracyLabel);

    if (lesson.concepts?.length) {
      registerLessonConcepts(topicSlug, lesson.concepts);
    }
  } else {
    appendMemory(`Review completed: ${active.reviewConcept} (${topicSlug}). Engagement: ${engagement}`);
  }

  writeLearningLog(topicSlug, lesson, active, accuracyLabel);

  // Run DeliberatePractitioner — evaluate and write directives
  try {
    const learningMd = readDomainFile(topicSlug, 'learning.md') || '';
    const curriculum = readCurriculum(topicSlug);
    const userProfile = readUser();
    // The bot releases a BLOCK after any review, and a lesson's right opening retrieval settles its
    // concept, as on the web: either counts as a passed retest (#227).
    const before = parseRetested(readDomainFile(topicSlug, 'practice-feedback.md'));
    const outcome = retestOutcome(active, { passedReview: true });
    const retested = withRetest(before, outcome, curriculum, { openedThisLesson: !active.isReview });
    const evaluation = evaluatePractice(learningMd, curriculum, userProfile, retested);
    const feedback = formatPracticeFeedback(evaluation, curriculum?.topic || topicSlug);
    writeDomainFile(topicSlug, 'practice-feedback.md', feedback);

    const criticalDirectives = evaluation.directives.filter((d) => d.priority === 'critical' || d.priority === 'high');
    if (criticalDirectives.length) {
      log.info({ topic: topicSlug, directives: criticalDirectives.map((d) => `${d.type}:${d.target}`) }, 'deliberate practice directives issued');
    }
  } catch (err) {
    log.warn({ err, topic: topicSlug }, 'deliberate practice evaluation failed');
  }

  clearActiveLesson(chatId);

  log.info({
    topic: topicSlug,
    lessonDay,
    isReview: !!active.isReview,
    exchanges: active.history.length,
    engagement,
    duration_ms: Date.now() - startedAt,
  }, 'socratic lesson complete');
}

// ── Learning log (enriched with student model) ─────────────

function writeLearningLog(topicSlug, lesson, active, grade) {
  const curriculum = readCurriculum(topicSlug);
  if (!curriculum) return;

  const completed = curriculum.lessons.filter((l) => l.status === 'completed');
  const pending = curriculum.lessons.filter((l) => l.status === 'pending');
  const nextLesson = pending[0];
  const lessonDay = lesson.day || lesson.lesson;
  const engagement = assessEngagement(active.history);

  const studentMessages = active.history.filter((m) => m.role === 'user');
  const exerciseHistory = completed.map((l) => lessonResultMark(l.engagement)).filter(Boolean).slice(-5).join(' ');
  const previousLog = readDomainFile(topicSlug, 'learning.md');
  const completion = { session: active, lesson, grade, outcome: retestOutcome(active, { passedReview: true }) };
  const ratings = carryRatings(previousLog, completion);
  const conceptScores = carryConceptScores(previousLog, completion);

  const lines = [
    `# Learning Log: ${curriculum.topic || topicSlug}`,
    '',
    '## Position',
    `- **Last lesson:** Day ${lessonDay} — ${lesson.title}`,
    `- **Next lesson:** ${nextLesson ? `Day ${nextLesson.day || nextLesson.lesson} — ${nextLesson.title}` : 'Curriculum complete'}`,
    `- **Progress:** ${completed.length}/${curriculum.lessons.length} lessons (${Math.round((completed.length / curriculum.lessons.length) * 100)}%)`,
    '',
    '## Accuracy Trend',
    `- **Last 5:** ${exerciseHistory || 'no data yet'}`,
    `- **Engagement:** ${engagement}`,
    `- **Step scores:** ${stepScores(active.assessments, active.deliveryType)}`,
    `- **Exercise format:** ${active.exerciseFormat || 'socratic'}`,
    '',
    '## Session',
    `- **Date:** ${new Date().toISOString().split('T')[0]}`,
    `- **Time:** ${new Date().toLocaleTimeString('en-US', { hour12: false })}`,
    `- **Exchanges:** ${active.history.length}`,
    `- **Avg answer length:** ${studentMessages.length ? Math.round(studentMessages.reduce((s, m) => s + m.content.length, 0) / studentMessages.length) : 0} chars`,
    `- **Avg response time:** ${studentMessages.length ? Math.round(studentMessages.reduce((s, m) => s + (m.responseTimeMs || 0), 0) / studentMessages.length / 1000) : 0}s`,
    '',
    '## Notes for Next Session',
    `Last covered: ${lesson.title}. Concepts: ${(lesson.concepts || []).join(', ')}.`,
    active.plan?.goal ? `Goal was: ${active.plan.goal}` : '',
    engagement === 'minimal' || engagement === 'brief' ? 'Student gave short answers — try more engaging hooks next time.' : '',
    ...formatConfidence(ratings),
    ...conceptScores,
  ].filter(Boolean);

  writeDomainFile(topicSlug, 'learning.md', lines.join('\n'));
  log.debug({ topic: topicSlug, lessonDay }, 'learning.md written');
}

// ── Assessment parsing ─────────────────────────────────────

// ── Exercise format selection ──────────────────────────────

function selectExerciseFormat(studentModel, lessonPlan, domainConfig) {
  // Explicit format from lesson plan takes priority
  if (lessonPlan?.exerciseFormat && lessonPlan.exerciseFormat !== 'socratic') {
    return lessonPlan.exerciseFormat;
  }

  // Domain preference from teacher.md
  const domainPreference = parseDomainExercisePreference(domainConfig);

  // Student behavior overrides (strongest signal)
  if (studentModel.engagement === 'low') {
    return domainPreference === 'socratic' ? 'mixed' : 'mc';
  }
  if (studentModel.recentAccuracy < 0.3 && studentModel.exerciseCount < 5) {
    return 'mc';
  }

  // Domain preference (if specified)
  if (domainPreference) return domainPreference;

  // Default based on student behavior
  if (studentModel.recentAccuracy > 0.5 && studentModel.engagement === 'engaged') {
    return 'mixed';
  }

  return 'socratic';
}

function parseDomainExercisePreference(domainConfig) {
  if (!domainConfig) return null;

  const lower = domainConfig.toLowerCase();

  // Domains that strongly prefer free text
  if (/proof|derivation|code|programming|implement|design|compose|write/i.test(lower)) {
    return 'socratic';
  }
  // Domains that work well with MC
  if (/identification|recognition|vocabulary|terminology|factual|recall|classify|categorize/i.test(lower)) {
    return 'mc';
  }
  // Domains that benefit from mixed
  if (/hands-on|practical|applied|mixed|both/i.test(lower)) {
    return 'mixed';
  }

  return null;
}

function formatDiagnosticMessage(active) {
  const plan = active.plan;

  // MC format: show as numbered options
  if (active.exerciseFormat === 'mc' && plan.mcOptions && Array.isArray(plan.mcOptions)) {
    const options = plan.mcOptions.map((opt, i) => `${i + 1}. ${opt.text || opt}`).join('\n');
    return `${plan.diagnostic}\n\n${options}\n\n*Reply with a number, or answer in your own words.*`;
  }

  return plan.diagnostic;
}

// ── Suggested answer options ───────────────────────────────

// A button names the lesson it belongs to by a per-lesson id (#259): /next can replan the same
// topic, day and step, and an old button must not answer the new plan. It also keeps
// callback_data short (Telegram allows 64 bytes; a long topic slug did not fit with everything else).
export function newLessonId() {
  return randomBytes(4).toString('hex');
}

// A button shows what a tap sends (#259). Answers that fit on a button go on it whole; when any is
// too long, the message lists them in full and the buttons carry only their numbers.
const BUTTON_TEXT = 45;
async function sendLessonReply(channel, chatId, text, options, glossary) {
  // #290: `text` is Telegram HTML by now. A reply past the limit goes in whole-tag parts, the buttons on the last.
  const send = async (html) => {
    const parts = splitHtmlMessage(html);
    for (const [i, part] of parts.entries()) {
      const last = i === parts.length - 1;
      await (last && options ? channel.sendMessage(chatId, part, options) : channel.sendMessage(chatId, part));
    }
  };
  if (!glossary?.length) return send(text);
  const quote = formatLessonGlossary(glossary);
  const combined = `${text}\n\n${quote}`;
  // An explanation should never keep the question and its buttons from being delivered (#328).
  if (stripTelegramHtml(normalizeTelegramText(combined)).length <= 4096) {
    return channel.sendMessage(chatId, combined, options);
  }
  await send(text);
  await sendLessonGlossary(channel, chatId, glossary);
}

function buildSuggestedOptions(options, lessonId, step, numbersOnly) {
  if (!options || !Array.isArray(options) || options.length < 2) return null;
  const data = (i) => `ans:${lessonId}:${step}:${i}`;
  if (numbersOnly) return [options.map((_, i) => ({ text: String(i + 1), callback_data: data(i) }))];
  return options.map((opt, i) => [{ text: `${i + 1}. ${opt}`, callback_data: data(i) }]);
}

function getOptionsForStep(active, stepName) {
  if (!active?.plan || !stepName) return null;
  // A numbered multiple-choice diagnostic already shows its own answers: one set, not two.
  if (stepName === 'diagnostic' && active.exerciseFormat === 'mc' && Array.isArray(active.plan.mcOptions)) return null;
  return suggestedAnswers(active.plan, stepName);
}

// #290: `text` is the model's markdown (the lesson plan's and the tutor's words); it becomes
// Telegram HTML here, once. The options list and the hint are the bot's own HTML.
function appendOptionsHintAndButtons(text, active, stepName) {
  text = modelHtml(text);
  const resourceSummary = resourceSummaryForStep(active.plan, stepName);
  if (resourceSummary) text = `<b>Text version:</b> ${escapeHtml(resourceSummary)}\n\n${text}`;
  const options = getOptionsForStep(active, stepName);
  active.id ||= newLessonId(); // a lesson saved before ids existed gets one now
  const numbersOnly = !!options?.some((o) => o.length > BUTTON_TEXT);
  const buttons = buildSuggestedOptions(options, active.id, stepName, numbersOnly);
  if (buttons && numbersOnly) text += '\n\n' + options.map((o, i) => `${i + 1}. ${escapeHtml(o)}`).join('\n');
  const hint = buttons ? '\n\n<i>Tap an option or type your own answer.</i>' : '';
  return { text: text + hint, msgOptions: buttons ? { buttons } : {} };
}

// ── Legacy exports (for callbacks.js compatibility) ────────

export function getCorrectAnswer() { return null; }
export function getLessonContext(topicSlug, day) {
  return { title: `Lesson ${day}`, concepts: [], topicSlug };
}
export function setLastExerciseResult() {}
export function completeLessonAfterExercise() {}
export function stripAnswerKey(text) {
  return text.replace(/^\s*(?:correct|answer)\s*(?:is)?\s*[:\s]\s*\(?[A-D]\)?\s*$/gim, '').trim();
}
