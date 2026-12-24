import { createHash } from 'node:crypto';
import { getAdapter } from '../../api/_lib/init.js';
import { lessonTurn, readActiveLessonView } from '../../lib/core/lesson-turn.js';
import { turnText } from '../../lib/core/llm-access.js';
import { moonPhases, moonPosition, sequenceAngles } from '../../public/lessons/moon-phases-script.js';
import { SCHEDULE } from './config.js';
import { getSharedLessonState, getTelegramStudentState, isScopedLessonChat, validTopicSlug } from './shared-lesson-state.js';
import { sendConceptPhoto, sendLessonGlossary, sendSceneCaptions, sendSceneAnimation } from './lesson-media.js';
import { escapeMarkdown, markdownToTelegramHTML } from './markdown.js';
import { stripTelegramHtml } from './message.js';
import { reactToResult } from './ack.js';
import { EFFECT_CELEBRATE } from './channels/telegram.js';
import { log } from './logger.js';
import { readProgress, updateProgress } from './state.js';

const ACTIVE_TOPIC = 'bot_active_lesson_topic';
// #626: each topic's last "no course" notice day per schedule zone, so later slots that day stay quiet.
const MISSING_COURSE_NOTICES = 'bot_missing_course_notices';
const pending = new Map();
// #623: optional 1–5 confidence tapped before answering, keyed by chat + question revision.
const pendingConfidence = new Map();
const MAX_PENDING_CONFIDENCE = 200;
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

function confidenceKey(chatId, view) {
  return `${chatId}:${view.lessonId}:${view.step}:${view.revision}`;
}

function rememberConfidence(chatId, view, value) {
  const key = confidenceKey(chatId, view);
  pendingConfidence.delete(key);
  pendingConfidence.set(key, value);
  if (pendingConfidence.size > MAX_PENDING_CONFIDENCE) {
    pendingConfidence.delete(pendingConfidence.keys().next().value);
  }
}

function consumeConfidence(chatId, view) {
  const key = confidenceKey(chatId, view);
  const value = pendingConfidence.get(key);
  pendingConfidence.delete(key);
  return value;
}

function buildTurnButtons(body, selectedConfidence = null) {
  const showControls = !body.done && !body.safety;
  const options = showControls ? body.options || [] : [];
  const numbered = options.some((text) => text.length > 45);
  const buttons = options.map((text, index) => [{
    text: numbered ? String(index + 1) : text,
    callback_data: buttonData(body, index),
  }]);
  if (showControls && body.askConfidence) {
    // #623: optional 1–5 confidence row collected before feedback; typed form still works too.
    buttons.push([1, 2, 3, 4, 5].map((n) => ({
      text: selectedConfidence === n ? `✓ ${n}/5` : `${n}/5`,
      callback_data: buttonData(body, `conf${n}`),
    })));
  }
  if (showControls) {
    const canGoDeeper = body.canGoDeeper !== false && !body.lesson?.review && !body.scene;
    buttons.push([
      ...(canGoDeeper ? [{ text: 'Go deeper', callback_data: buttonData(body, 'deeper') }] : []),
      ...(body.hint || options.length ? [] : [{ text: 'Hint', callback_data: buttonData(body, 'hint') }]),
      { text: 'Skip', callback_data: buttonData(body, 'skip') },
    ]);
  }
  return { buttons, options, numbered };
}

function isPrivateChat(chatId) {
  return typeof chatId === 'number' ? chatId > 0 : !String(chatId).startsWith('-');
}

function buildClosingButtons(body, chatId) {
  if (!body?.done || body.safety || !isPrivateChat(chatId)) return [];
  const rows = [];
  if (Array.isArray(body.nextTopics)) {
    for (const item of body.nextTopics.slice(0, 3)) {
      const slug = typeof item === 'string' ? item : item?.slug;
      const label = typeof item === 'string' ? item.replace(/-/g, ' ') : item?.topic || slug;
      if (!validTopicSlug(slug) || !label || `go:topic:${slug}`.length > 64) continue;
      rows.push([{ text: `📖 ${String(label).slice(0, 32)}`, callback_data: `go:topic:${slug}` }]);
    }
    rows.push([
      { text: '📊 Progress', callback_data: 'go:progress' },
      isScopedLessonChat(chatId)
        ? { text: '📚 Topics', callback_data: 'go:topics' }
        : { text: '➕ New topic', callback_data: 'go:add' },
    ]);
    return rows;
  }
  rows.push([
    { text: '▶️ Next lesson', callback_data: 'go:next' },
    ...(!isScopedLessonChat(chatId) ? [{ text: '💬 Tutor', callback_data: 'go:debrief' }] : []),
    { text: '📊 Progress', callback_data: 'go:progress' },
  ]);
  return rows;
}

function isMilestone(body) {
  if (!body?.done || body.skipped) return false;
  return Array.isArray(body.nextTopics)
    || Boolean(body.lesson?.review && body.lesson?.gate && body.mood === 'right');
}

async function showTurn(chatId, channel, { status, body }) {
  if (status !== 200) {
    await channel.sendMessage(chatId, status === 409 && body.stale ? PASSED : body.error, { markdown: true });
    return;
  }

  const { buttons: turnButtons, options, numbered } = buildTurnButtons(body);
  const buttons = turnButtons.length ? turnButtons : buildClosingButtons(body, chatId);
  const listedOptions = numbered && options.map((text, i) => `${i + 1}\\. ${escapeMarkdown(text)}`).join('\n');
  const visualLink = body.visual?.kind === 'video' && `[Watch the lesson video](https://www.youtube.com/watch?v=${body.visual.id})`;
  const teacherHeader = !body.done && body.step === 0 && !body.resumed && !body.hint && !body.lesson?.review && body.teacher?.name
    ? `👩‍🏫 **${escapeMarkdown(body.teacher.name)}** · ${escapeMarkdown(body.teacher.role || 'Course teacher')}`
    : null;
  const reply = [teacherHeader, body.hint && escapeMarkdown(body.hint), body.note, body.resourceFirst && visualLink, body.scene?.id === moonPhases.id && moonPhasesText,
    body.resourceSummary && `**Text version:** ${escapeMarkdown(body.resourceSummary)}`, body.reply, !body.resourceFirst && visualLink,
    explainerText(body.explainer), listedOptions,
    !body.done && body.askConfidence && 'Optionally tap your confidence (1–5) before answering, or include e.g. “4/5” in your reply.',
    body.message, body.warning].filter(Boolean).join('\n\n');
  const visual = () => sendConceptPhoto(channel, chatId, body.visual);
  if (body.resourceFirst) await visual();
  await sendSceneCaptions(channel, chatId, body.visual);
  const chunks = splitReply(reply);
  const celebrate = isMilestone(body) && isPrivateChat(chatId);
  for (const [index, chunk] of chunks.entries()) {
    if (index === chunks.length - 1 && buttons.length) chunk.options.buttons = buttons;
    if (index === chunks.length - 1 && celebrate) chunk.options.messageEffectId = EFFECT_CELEBRATE;
    if (visualLink && chunk.text.includes('youtube.com/watch?v=')) chunk.options.disablePreview = false;
    await channel.sendMessage(chatId, chunk.text, chunk.options);
  }
  if (body.mood === 'right' || body.mood === 'stuck') {
    void reactToResult(channel, body.mood === 'right' ? 0.9 : 0.2);
  }
  if (!body.resourceFirst) await visual();
  await sendLessonGlossary(channel, chatId, body.glossary);
  await sendSceneAnimation(channel, chatId, body.visual);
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

// #295: A cron push can arrive during a DM. Keep the displayed question and the DM's active topic in order.
async function inLessonChat(chatId, run) {
  const previous = pending.get(chatId) ?? Promise.resolve();
  const turn = previous.catch(() => {}).then(run);
  pending.set(chatId, turn);
  try { return await turn; }
  finally { if (pending.get(chatId) === turn) pending.delete(chatId); }
}

/**
 * Start or resume the topic's lesson in this chat. Resolves to `{ missingCourse: true }` when the
 * topic has no course to teach (#626), so a scheduled slot isn't counted as a delivery.
 * `scheduled` marks a push nobody asked for: it tells the student about a missing course once a day.
 */
export function deliverSharedLesson(topicSlug, chatId, channel, skills, telegramGroupId, { scheduled = false, scheduleZone } = {}) {
  return inLessonChat(chatId, () => deliver(topicSlug, chatId, channel, skills, telegramGroupId, scheduled, scheduleZone));
}

async function deliver(topicSlug, chatId, channel, skills, telegramGroupId, scheduled, scheduleZone) {
  const state = await getSharedLessonState(chatId, { group: telegramGroupId != null });
  const progress = await state.readProgress();
  await channel.sendTyping(chatId);
  const timeZone = progress.schedule?.timezone || SCHEDULE.timezone;
  const result = await lessonTurn({ state, getAdapter, skills, timeZone }, { topicSlug },
    { surface: 'telegram', telegramGroupId });
  if (result.status === 404 && result.body?.status === 'missing') {
    // A day is the schedule's own: a group's cron runs in the group's zone, not the member's.
    await missingCourse(state, { topicSlug, chatId, channel, telegramGroupId, scheduled, timeZone: scheduleZone || timeZone });
    return { missingCourse: true };
  }
  await showTurn(chatId, channel, result);
  if (result.status === 200 && !result.body.done) {
    if (!progress.active_topics?.includes(topicSlug)) {
      await state.updateProgress((p) => {
        p.active_topics ??= [];
        if (!p.active_topics.includes(topicSlug)) p.active_topics.push(topicSlug);
      });
    }
    await state.writeKV(ACTIVE_TOPIC, topicSlug);
    if (telegramGroupId == null && !isScopedLessonChat(chatId)) {
      // #295: The owner's private lessons still use the unnamed store.
      const groupState = await getTelegramStudentState(chatId);
      await groupState?.deleteKV(ACTIVE_TOPIC);
    }
  }
}

// #626: A topic with no course (a build that failed, or one never started) used to get the API's
// bare "No curriculum" error. Say what happened and offer the two ways out: build it, or drop it.
const courseKey = (slug) => createHash('sha256').update(slug).digest('base64url').slice(0, 16);
const topicName = (slug) => slug.replace(/-/g, ' ');

async function readNotices(state) {
  try {
    const notices = JSON.parse(await state.readKV(MISSING_COURSE_NOTICES) ?? '{}');
    return notices && typeof notices === 'object' && !Array.isArray(notices) ? notices : {};
  } catch { return {}; }
}

const activeTopics = async (state) => [...new Set([
  ...readProgress().active_topics || [], ...(await state.readProgress()).active_topics || [],
])];

async function missingCourse(state, { topicSlug, chatId, channel, telegramGroupId, scheduled, timeZone }) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
  const notices = await readNotices(state);
  const zones = (entry) => (entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {});
  const repeat = scheduled && zones(notices[topicSlug])[timeZone] === today;
  const warn = (notified) => log.warn({ topic: topicSlug, chat_id: chatId, scheduled, notified }, 'lesson: topic has no course');
  if (repeat) return warn(false);
  const owner = telegramGroupId == null && !isScopedLessonChat(chatId);
  // `/next <slug>` can ask for a topic that isn't on the list: there is nothing to drop then.
  const listed = owner && (await activeTopics(state)).includes(topicSlug);
  const name = `**${escapeMarkdown(topicName(topicSlug))}**`;
  const text = owner
    ? `📭 I can't teach ${name} yet: its course isn't built. The build may still be running, or it may have stopped partway.\n\n`
      + (listed ? 'I can build it now, or you can drop it from your topics.' : 'I can build it now.')
    : `📭 I can't teach ${name} yet: its course isn't built. Try again later, or pick another topic with /topics.`;
  const buttons = owner && [[
    { text: '🔨 Build it now', callback_data: `mc:build:${courseKey(topicSlug)}` },
    ...(listed ? [{ text: '🗑 Drop this topic', callback_data: `mc:drop:${courseKey(topicSlug)}` }] : []),
  ]];
  let notified = false;
  try {
    await channel.sendMessage(chatId, text, { markdown: true, ...(buttons && { buttons }) });
    notified = true;
  } finally {
    warn(notified);
  }
  // A day per topic and zone, so missing topics (or groups in other zones) don't take turns
  // re-sending. Every zone's today is within a day of UTC's, so only days older than two are pruned.
  const cutoff = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const kept = {};
  for (const [slug, entry] of Object.entries(notices)) {
    const current = Object.entries(zones(entry)).filter(([, day]) => typeof day === 'string' && day >= cutoff);
    if (current.length) kept[slug] = Object.fromEntries(current);
  }
  kept[topicSlug] = { ...kept[topicSlug], [timeZone]: today };
  await state.writeKV(MISSING_COURSE_NOTICES, JSON.stringify(kept));
}

/** The owner's tap on a missing course notice (#626): `mc:build:<key>` or `mc:drop:<key>`. */
export async function handleMissingCourseButton(data, chatId, channel, skills, messageId) {
  const [, action, key] = data.split(':');
  if (isScopedLessonChat(chatId) || !['build', 'drop'].includes(action)) return;
  try { await channel.editMessageButtons(chatId, messageId, []); } catch { /* an old message */ }
  const state = await getSharedLessonState(chatId);
  const topics = (progress) => progress.active_topics || [];
  const listed = await activeTopics(state);
  // A build can also be for a topic asked for by slug and noticed today, but never listed.
  const candidates = action === 'build' ? [...listed, ...Object.keys(await readNotices(state))] : listed;
  const slug = candidates.find((t) => courseKey(t) === key);
  if (!slug) {
    await channel.sendMessage(chatId, 'That topic is no longer on your list. /topics shows the rest.');
    return;
  }
  if (action === 'build') {
    if ((await state.readCurriculum(slug))?.lessons?.length) return deliverSharedLesson(slug, chatId, channel, skills);
    const { handleCommand } = await import('./commands.js');
    return handleCommand(`/add ${topicName(slug)}`, chatId, channel, skills);
  }
  // In the chat's queue, so a delivery already running can't point the chat back at the dropped topic.
  // Only Drop: Build delivers through the same queue and would wait on itself.
  return inLessonChat(chatId, async () => {
    const drop = (p) => { p.active_topics = topics(p).filter((t) => t !== slug); };
    updateProgress(drop);
    await state.updateProgress(drop);
    if (await state.readKV(ACTIVE_TOPIC) === slug) await state.deleteKV(ACTIVE_TOPIC);
    const [next] = await activeTopics(state);
    await channel.sendMessage(chatId, `Dropped ${escapeMarkdown(topicName(slug))}. `
      + (next ? `Your lessons carry on with ${escapeMarkdown(topicName(next))}; /next starts one now.` : 'Tell me what you\'re curious about, or type /add.'),
    { markdown: true });
  });
}

export function answerSharedLesson(text, chatId, channel, options) {
  return inLessonChat(chatId, () => answer(text, chatId, channel, options));
}

/** The lesson this private chat has open, if any: its topic and current question (#623). */
export async function openLesson(chatId) {
  const { topicSlug, active } = await openQuestion(chatId);
  return active ? { topicSlug, view: active } : null;
}

/** Show the open question again: the one the next typed answer goes to, group lesson first (#623). */
export function resendOpenLesson(chatId, channel) {
  return inLessonChat(chatId, async () => {
    const { active } = await openQuestion(chatId);
    if (!active) return false;
    await showTurn(chatId, channel, { status: 200, body: active });
    return true;
  });
}

// The same choice answer() makes, so the card, Resume and the next answer agree on one lesson.
async function openQuestion(chatId) {
  const group = !isScopedLessonChat(chatId) && await activeQuestion(await getTelegramStudentState(chatId));
  return group?.active ? group : activeQuestion(await getSharedLessonState(chatId));
}

async function activeQuestion(state) {
  const topicSlug = await state?.readKV(ACTIVE_TOPIC);
  const active = validTopicSlug(topicSlug) && await readActiveLessonView(state, topicSlug);
  return { state, topicSlug, active };
}

async function answer(text, chatId, channel, { callbackData, messageId } = {}) {
  const { state, topicSlug, active } = await openQuestion(chatId);
  if (!active && !callbackData) return false;

  let choice;
  let hint;
  if (callbackData) {
    const action = callbackData.split(':').at(-1);
    if (!active || callbackData !== buttonData(active, action)) {
      await channel.sendMessage(chatId, PASSED);
      return true;
    }
    if (action === 'hint') hint = true;
    else if (action === 'skip' || action === 'deeper') text = action === 'skip' ? 'skip' : 'go deeper';
    else if (/^conf([1-5])$/.test(action) && active.askConfidence) {
      const rating = Number(action.slice(4));
      rememberConfidence(chatId, active, rating);
      try {
        await channel.editMessageButtons(chatId, messageId, buildTurnButtons(active, rating).buttons);
      } catch { /* message may be too old to edit */ }
      return true;
    } else if (/^[0-4]$/.test(action) && active.options?.[Number(action)]) {
      choice = Number(action);
      text = active.options[choice];
    } else {
      await channel.sendMessage(chatId, PASSED);
      return true;
    }
  }
  const answer = hint ? undefined : turnText(text.toLowerCase() === 'next' && choice == null ? 'skip' : text);
  if (!hint && answer == null) {
    await channel.sendMessage(chatId, 'An answer must be text of 1 to 4,000 characters.');
    return true;
  }

  await channel.sendTyping(chatId);
  const progress = await state.readProgress();
  const timeZone = progress.schedule?.timezone || SCHEDULE.timezone;
  const tappedConfidence = !hint && active.askConfidence ? consumeConfidence(chatId, active) : undefined;
  const typedConfidence = !hint && active.askConfidence && choice == null ? statedConfidence(answer) : undefined;
  const result = await lessonTurn({ state, getAdapter, timeZone }, {
    topicSlug, answer, choice, hint, lessonId: active.lessonId, step: active.step, revision: active.revision,
    confidence: typedConfidence ?? tappedConfidence,
  }, { surface: 'telegram' });
  if (hint && result.status === 200) {
    result.body = { ...active, ...result.body };
  }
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
