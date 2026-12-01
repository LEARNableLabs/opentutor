import { createHash } from 'node:crypto';
import { getAdapter } from '../../api/_lib/init.js';
import { lessonTurn, readActiveLessonView } from '../../api/lesson.js';
import { turnText } from '../../lib/core/llm-access.js';
import { moonPhases, moonPosition, sequenceAngles } from '../../public/lessons/moon-phases-script.js';
import { getSharedLessonState, isScopedLessonChat, validTopicSlug } from './shared-lesson-state.js';
import { getDueReviews, recordReview, registerLessonConcepts, registerStoredLessonConcepts } from './spaced-repetition.js';
import { sendConceptPhoto, sendLessonGlossary } from './lesson-media.js';
import { markdownToTelegramHTML } from './markdown.js';
import { stripTelegramHtml } from './message.js';

const ACTIVE_TOPIC = 'bot_active_lesson_topic';
const PASSED = 'That question has passed. Type /next to see your current question.';
const moonPhasesText = [
  `Earth is at the center, with 0° to its right and angles increasing counterclockwise. ${moonPhases.sunlight}`,
  ...sequenceAngles.map((angle) => {
    const { phase, lit } = moonPosition(angle);
    return `${angle}° · ${phase} · ${lit}% lit from Earth`;
  }),
].join('\n');

// #295: Bind each tap to the shared question revision and option index, within Telegram's 64 bytes.
function buttonData(view, action) {
  const key = createHash('sha256')
    .update(JSON.stringify([view.lessonId, view.step, view.revision]))
    .digest('base64url');
  return `sl:${key}:${action}`;
}

function spacedReview(state, chatId, topicSlug, dueConcept) {
  const scoped = isScopedLessonChat(chatId);
  return {
    dueConcept,
    register: (concepts) => scoped
      ? registerStoredLessonConcepts(state, topicSlug, concepts)
      : registerLessonConcepts(topicSlug, concepts),
    record: (concept, score, seconds) => recordReview(topicSlug, concept,
      score < 0.4 ? 'wrong' : score < 0.7 || seconds > 30 ? 'hard' : 'easy', undefined,
      scoped ? state.updateProgress.bind(state) : undefined),
  };
}

async function showTurn(chatId, channel, { status, body }) {
  if (status !== 200) {
    await channel.sendMessage(chatId, status === 409 && body.stale ? PASSED : body.error, { markdown: true });
    return;
  }

  const options = body.done ? [] : body.options || [];
  const numbered = options.some((text) => text.length > 45);
  const buttons = options.map((text, index) => [{
    text: numbered ? String(index + 1) : text,
    callback_data: buttonData(body, index),
  }]);
  if (!body.done) {
    const canGoDeeper = body.canGoDeeper !== false && !body.lesson?.review && !body.scene;
    buttons.push([
      ...(canGoDeeper ? [{ text: 'Go deeper', callback_data: buttonData(body, 'deeper') }] : []),
      { text: 'Skip', callback_data: buttonData(body, 'skip') },
    ]);
  }
  const listedOptions = numbered && options.map((text, i) => `${i + 1}\\. ${escapeMarkdown(text)}`).join('\n');
  const visualLink = body.visual?.kind === 'video' && `[Watch the lesson video](https://www.youtube.com/watch?v=${body.visual.id})`;
  const reply = [body.note, body.resourceFirst && visualLink, body.scene?.id === moonPhases.id && moonPhasesText,
    body.reply, !body.resourceFirst && visualLink,
    explainerText(body.explainer), listedOptions,
    !body.done && body.askConfidence && 'Optionally include your confidence, for example “4/5”, with your answer.',
    body.message, body.warning].filter(Boolean).join('\n\n');
  const visual = () => sendConceptPhoto(channel, chatId, body.visual);
  if (body.resourceFirst) await visual();
  if (body.visual?.kind === 'scene') {
    const captions = body.visual.scene.timeline.map(({ caption }) => escapeMarkdown(caption)).join('\n');
    await channel.sendMessage(chatId, captions, { markdown: true });
  }
  const chunks = splitReply(reply);
  for (const [index, chunk] of chunks.entries()) {
    if (index === chunks.length - 1 && buttons.length) chunk.options.buttons = buttons;
    await channel.sendMessage(chatId, chunk.text, chunk.options);
  }
  if (!body.resourceFirst) await visual();
  await sendLessonGlossary(channel, chatId, body.glossary);
}

function escapeMarkdown(text) {
  return text.replace(/[\\`*_{}\[\]()#+.!|>~<&=-]/g, '\\$&');
}

function explainerText(explainer) {
  if (!explainer) return null;
  const { paragraph, keyPoints, quote } = explainer;
  return [
    escapeMarkdown(paragraph),
    keyPoints.map(point => `- ${escapeMarkdown(point)}`).join('\n'),
    quote && `> ${escapeMarkdown(quote.text)}\n\n[${escapeMarkdown(quote.source.title)}](<${quote.source.url}>)`,
  ].filter(Boolean).join('\n\n');
}

function splitReply(reply) {
  const html = markdownToTelegramHTML(reply);
  if (stripTelegramHtml(html).length <= 4096) return [{ text: reply, options: { markdown: true } }];
  // #295: A long model turn must still deliver the question and its buttons.
  // The Markdown renderer has already filtered and escaped these link targets.
  const plain = stripTelegramHtml(html.replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g, '$2 ($1)'));
  const parts = [];
  let rest = plain;
  while (rest.length > 4000) {
    const limit = Math.max(rest.lastIndexOf('\n', 4000), rest.lastIndexOf(' ', 4000));
    const end = limit > 0 ? limit : Array.from(rest).slice(0, 2000).join('').length;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  parts.push(rest);
  return parts.map((text) => ({
    text: text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('*', '&#42;').replaceAll('_', '&#95;'),
    options: {},
  }));
}

export async function deliverSharedLesson(topicSlug, chatId, channel, skills) {
  const state = await getSharedLessonState(chatId);
  const progress = await state.readProgress();
  const due = getDueReviews(topicSlug, 1, isScopedLessonChat(chatId) ? progress : undefined)[0]?.concept;
  await channel.sendTyping(chatId);
  const result = await lessonTurn({ state, getAdapter, skills }, { topicSlug },
    { spacedReview: spacedReview(state, chatId, topicSlug, due) });
  if (result.status === 200 && !result.body.done) {
    if (!progress.active_topics?.includes(topicSlug)) {
      await state.updateProgress((p) => {
        p.active_topics ??= [];
        if (!p.active_topics.includes(topicSlug)) p.active_topics.push(topicSlug);
      });
    }
    await state.writeKV(ACTIVE_TOPIC, topicSlug);
  }
  return showTurn(chatId, channel, result);
}

export async function answerSharedLesson(text, chatId, channel, { callbackData, messageId } = {}) {
  const state = await getSharedLessonState(chatId);
  const topicSlug = await state.readKV(ACTIVE_TOPIC);
  const active = validTopicSlug(topicSlug) && await readActiveLessonView(state, topicSlug);
  if (!active && !callbackData) return false;

  let choice;
  if (callbackData) {
    const action = callbackData.split(':').at(-1);
    if (!active || callbackData !== buttonData(active, action)) {
      await channel.sendMessage(chatId, PASSED);
      return true;
    }
    if (action === 'skip' || action === 'deeper') text = action === 'skip' ? 'skip' : 'go deeper';
    else if (/^[0-4]$/.test(action) && active.options?.[Number(action)]) {
      choice = Number(action);
      text = active.options[choice];
    } else {
      await channel.sendMessage(chatId, PASSED);
      return true;
    }
  }
  const answer = turnText(text.toLowerCase() === 'next' && choice == null ? 'skip' : text);
  if (answer == null) {
    await channel.sendMessage(chatId, 'An answer must be text of 1 to 4,000 characters.');
    return true;
  }

  await channel.sendTyping(chatId);
  const result = await lessonTurn({ state, getAdapter }, {
    topicSlug, answer, choice, lessonId: active.lessonId, step: active.step, revision: active.revision,
    confidence: active.askConfidence && choice == null ? statedConfidence(answer) : undefined,
  }, { spacedReview: spacedReview(state, chatId, topicSlug) });
  if (callbackData && result.status === 200) {
    try { await channel.editMessageButtons(chatId, messageId, []); } catch { /* The turn is already saved. */ }
  }
  await showTurn(chatId, channel, result);
  return true;
}

function statedConfidence(answer) {
  const match = answer.match(/(?:\bconfidence\s*[:=]?\s*([1-5])\b|\b([1-5])\s*(?:\/|out of)\s*5\b)(?!\.\d)/i);
  if (!match || !answer.replace(match[0], '').match(/\p{L}/u)) return undefined;
  return Number(match[1] || match[2]);
}
