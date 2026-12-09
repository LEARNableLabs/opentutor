import { isVideoResourcePage, parseVideoResource, selectLessonVideo, videoIsAvailable } from '../lesson-video.js';

// Keep the bot and scripted students on the same lesson rules without starting the bot (#296).

export const MODE_STEPS = {
  quick:    ['retrieval', 'application'],
  standard: ['retrieval', 'diagnostic', 'followUp', 'application'],
  deep:     ['retrieval', 'diagnostic', 'scaffolding', 'followUp', 'teachBack', 'application'],
};

const TYPE_STEPS = {
  'mini-lesson': (mode) => MODE_STEPS[mode],
  question: () => ['challenge', 'retry'],
  'resource-drop': (mode) => mode === 'quick' ? ['resourceQuestion'] : ['resourceQuestion', 'resourceFollowUp'],
  'real-world': (mode) => mode === 'deep' ? ['scenario', 'scaffolding', 'application'] : ['scenario', 'application'],
  'teach-back': (mode) => mode === 'deep' ? ['teachBack', 'scaffolding', 'probe'] : ['teachBack', 'probe'],
  review: (_mode, concepts) => Object.keys(concepts),
};

export const normalizeLessonType = (type) => typeof type === 'string' && Object.hasOwn(TYPE_STEPS, type) ? type : 'mini-lesson';

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

// #289: A curriculum review draws distinct concepts from its module without a scheduling dependency.
function moduleReviewConcepts(lesson, curriculum, mode) {
  const limit = { quick: 2, standard: 3, deep: 4 }[mode];
  const concepts = lesson.module == null ? lesson.concepts || [] : [
    ...(lesson.concepts || []),
    ...(curriculum?.lessons || []).filter((other) => other.module === lesson.module).flatMap((other) => other.concepts || []),
  ];
  const distinct = new Map();
  for (const concept of concepts.filter(hasText)) {
    const name = concept.trim();
    if (!distinct.has(name.toLowerCase())) distinct.set(name.toLowerCase(), name);
  }
  return Object.fromEntries([...distinct.values()].slice(0, limit).map((name, index) => [`review${index + 1}`, name]));
}

function lessonResourceChoices(resources) {
  return resources.filter((resource) => {
    const url = new URL(resource); // lessonLinks already checked the URL shape
    // Keep the URL compatible with the lesson's Markdown link renderer.
    if (url.username || url.password || url.port || !/^https?:\/\/(?:[^()\s\\<>]|\([^()\s\\<>]*\))+$/.test(resource)) return false;
    const host = url.hostname.replace(/\.$/, '');
    // #289: A YouTube URL must pass the video path, even if it cannot supply a player.
    return !/(^|\.)(youtube(-nocookie)?\.com|youtu\.be)$/.test(host) || !!parseVideoResource(resource);
  });
}

export function lessonPlanningOptions(lesson, curriculum, mode, resources) {
  const type = normalizeLessonType(lesson.type);
  if (type === 'review') return { type, reviewConcepts: moduleReviewConcepts(lesson, curriculum, mode), resourceChoices: [] };
  if (type !== 'resource-drop') return { type, resourceChoices: [] };
  const resourceChoices = lessonResourceChoices(resources);
  return { type: resourceChoices.length ? type : 'mini-lesson', resourceChoices };
}

export function lessonSteps(type, mode, { reviewConcepts, retrieval } = {}) {
  const steps = TYPE_STEPS[type](mode, reviewConcepts);
  const questions = type === 'mini-lesson' ? steps.filter((step) => step !== 'retrieval') : steps;
  return retrieval ? ['retrieval', ...questions] : questions;
}

export function resourceSummaryForStep(plan, step) {
  if (step === 'resourceQuestion' || step === 'resourceFollowUp') return plan.resourceSummary;
}

export async function resolveLessonDelivery({ type, mode, plan, resourceChoices, reviewConcepts, retrieval }) {
  let steps = lessonSteps(type, mode, { reviewConcepts });
  let resource;
  if (type === 'resource-drop') {
    const chosen = plan?.resourceUrl;
    const url = resourceChoices.includes(chosen) ? chosen : typeof chosen === 'string' && chosen.replaceAll('&amp;', '&');
    if (resourceChoices.includes(url)) {
      if (isVideoResourcePage(url)) {
        // #516: Availability says nothing about whether the student can answer without playing the video.
        const summary = hasText(plan.resourceSummary) && plan.resourceSummary.trim();
        if (summary && summary.length <= 1000) {
          const video = selectLessonVideo({ kind: 'video', url, caption: plan.visual?.caption }, resourceChoices);
          if (!video || await videoIsAvailable(video.visual.id)) resource = { url, ...video, summary };
        }
      } else resource = { url };
    }
  }
  // #289: A partial typed plan must still leave the student with answerable questions.
  // Mini-lessons repair their usual fields in each delivery adapter.
  if (type !== 'mini-lesson' && (!steps.length || (type === 'resource-drop' && !resource)
    || steps.some((step) => step !== 'scaffolding' && !hasText(plan?.[step])))) {
    type = 'mini-lesson';
    steps = lessonSteps(type, mode);
    resource = undefined;
  }
  return { type, steps: retrieval ? ['retrieval', ...steps] : steps, resource };
}

export function selectMode(studentModel, constraints, options = {}) {
  if (options.mode) return options.mode;

  // Student state
  if (constraints.blocked) return 'deep';
  if (studentModel.recentAccuracy < 0.3) return 'deep';
  if (studentModel.trend === 'declining') return 'deep';

  // Quick mode ONLY for students who are both accurate AND engaged
  if (studentModel.recentAccuracy > 0.85
    && studentModel.trend === 'improving'
    && studentModel.engagement !== 'low'
    && studentModel.engagement !== 'declining') {
    return 'quick';
  }

  // Disengaged students get standard (not quick) — they need engagement hooks, not less attention
  return 'standard';
}

export function assessEngagement(history) {
  const studentMessages = history.filter((m) => m.role === 'user');
  if (!studentMessages.length) return 'minimal';

  // Multiple signals, not just length
  const avgLength = studentMessages.reduce((sum, m) => sum + m.content.length, 0) / studentMessages.length;
  const messageCount = studentMessages.length;
  const askedQuestions = studentMessages.some((m) => m.content.includes('?'));
  const usedBecause = studentMessages.some((m) => /because|since|therefore|so that/i.test(m.content));
  const saidSkip = studentMessages.some((m) => /^(skip|next|move on|idk|i don'?t know)$/i.test(m.content.trim()));

  if (saidSkip) return 'minimal';
  if (askedQuestions) return 'high';
  if (usedBecause && avgLength > 20) return 'high';
  if (messageCount >= 3 && avgLength > 15) return 'engaged';
  if (avgLength > 30) return 'engaged';
  if (avgLength > 10) return 'brief';
  return 'minimal';
}
