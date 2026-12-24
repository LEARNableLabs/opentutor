/**
 * The tutor introducing itself (#623): the card a returning student gets from /start, and the
 * one the owner gets when the bot comes back up. Built from saved state, with no model call, so
 * it is quick and always says what is true: where the student is and what they can do next.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readProgress, readCurriculum, getTopicProgress } from './state.js';
import { PATHS } from './config.js';
import { getDueReviews } from './spaced-repetition.js';
import { getSharedViewState, isScopedLessonChat, usesSharedLessons, validTopicSlug } from './shared-lesson-state.js';
import { topicProgress } from '../../lib/core/progress.js';
import { streakDays } from '../../lib/core/progress-stats.js';
import { log } from './logger.js';

const HOURS_6 = 6 * 3_600_000;
const escape = (text) => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// What the bot says about itself in Telegram's own screens: the empty chat before Start, and
// the bot's profile. Telegram allows 512 and 120 characters.
export const BOT_DESCRIPTION = 'I’m OpenTutor. Name anything you’re curious about and I’ll build a course around it, then '
  + 'teach it a little at a time, in conversation: I ask, you think out loud, and I build on what you say. '
  + 'I review ideas just as you’re about to forget them, and I use what you care about in the examples. Tap Start.';
export const BOT_SHORT_DESCRIPTION = 'A tutor that teaches by conversation: short lessons, good questions, reviews timed to stick.';

/**
 * The card's text and buttons, from what the student has. `open` is a lesson in progress
 * (`{ title, step, totalSteps }`), `next` the course's next lesson (`{ topic, title, completed,
 * total }`), `due` how many ideas are ready to review. A scoped chat gets only the buttons its
 * commands allow (#295).
 */
export function introCard({ open, next, due = 0, streak = 0, scoped = false, restarted = false }) {
  const lines = [];
  if (restarted) lines.push('<i>Back online.</i>');
  lines.push('👋 <b>OpenTutor here.</b> I teach one idea at a time, in conversation: I ask, you think out loud, '
    + 'and I build on what you say. What you’re into finds its way into the examples.');
  const status = [];
  if (open) {
    status.push(`You’re partway through <i>${escape(open.title)}</i>${open.topic ? ` in <b>${escape(open.topic)}</b>` : ''}: step ${open.step + 1} of ${open.totalSteps}.`);
  } else if (next?.title) {
    status.push(`Next in <b>${escape(next.topic)}</b> (${next.completed}/${next.total} done): <i>${escape(next.title)}</i>${/[.?!…]$/.test(next.title) ? '' : '.'}`);
  } else if (next) {
    status.push(`You’ve finished every lesson in <b>${escape(next.topic)}</b>.`);
  }
  if (streak >= 2) status.push(`🔥 ${streak}-day streak.`);
  if (due > 0 && !scoped) status.push(`🧠 ${plural(due, 'idea')} ready for a quick review.`);
  if (status.length) lines.push(status.join('\n'));
  lines.push(scoped
    ? 'Tap below to carry on.'
    : 'Or just talk to me: ask a question, say “quiz me”, or tell me what’s confusing.');

  const buttons = [];
  if (open) buttons.push([{ text: `▶️ Resume at step ${open.step + 1}`, callback_data: 'go:resume' }]);
  else if (next?.title) buttons.push([{ text: '▶️ Next lesson', callback_data: 'go:next' }]);
  const row = [];
  if (due > 0 && !scoped) row.push({ text: `🔄 Review (${due})`, callback_data: 'go:review' });
  if (next || open) row.push({ text: '📊 Progress', callback_data: 'go:progress' });
  if (scoped) row.push({ text: '📚 Topics', callback_data: 'go:topics' });
  if (row.length) buttons.push(row);
  if (!scoped) buttons.push([{ text: '➕ New topic', callback_data: 'go:add' }, { text: '❓ Commands', callback_data: 'go:help' }]);
  return { text: lines.join('\n\n'), buttons };
}

/** The card for this chat, read from its saved state. */
export async function introFor(chatId, { restarted = false } = {}) {
  const scoped = isScopedLessonChat(chatId);
  const state = await getSharedViewState(chatId);
  const stored = state ? await state.readProgress() : {};
  const local = scoped ? {} : readProgress();
  const topics = [...new Set([...(local.active_topics || []), ...(stored.active_topics || [])])];
  const progress = { ...stored, spaced_repetition: { ...local.spaced_repetition, ...stored.spaced_repetition }, schedule: local.schedule ?? stored.schedule };

  let open = null;
  if (usesSharedLessons(chatId)) {
    const { openLesson } = await import('./shared-lesson.js');
    const found = await openLesson(chatId).catch(() => null);
    if (found) open = { title: found.view.lesson?.title || 'your lesson', step: found.view.step, totalSteps: found.view.totalSteps, topic: await topicTitle(state, found.topicSlug) };
  }
  let next = null;
  if (topics.length) {
    const p = await courseProgress(state, topics[0]);
    if (p) next = { topic: p.topic, title: p.current?.title, completed: p.completed, total: p.total };
  }
  const due = scoped ? 0 : getDueReviews(null, 99, progress).length;
  const history = [...(local.history || []), ...(stored.history || [])];
  const streak = streakDays(history, progress.schedule?.timezone);
  return introCard({ open, next, due, streak, scoped, restarted });
}

async function courseProgress(state, slug) {
  try {
    const curriculum = state ? await state.readCurriculum(slug) : readCurriculum(slug);
    return curriculum?.lessons?.length ? topicProgress(curriculum) : getTopicProgress(slug);
  } catch {
    return null;
  }
}

async function topicTitle(state, slug) {
  return (await courseProgress(state, slug))?.topic || slug;
}

/** Send the card to a chat. */
export async function sendIntro(chatId, channel, options) {
  const { text, buttons } = await introFor(chatId, options);
  return channel.sendMessage(chatId, text, { buttons });
}

/** A button on the card: the same as typing its command, so a scoped chat's limits still hold. */
export async function handleIntroButton(action, chatId, channel, skills) {
  const { handleCommand } = await import('./commands.js');
  if (action === 'resume') {
    // Re-show the open question rather than deliver: delivery would use the private store and
    // clear an open group lesson's pointer (#623).
    // With nothing open, a fresh card, not /next: a lesson that arrived meanwhile (a group's,
    // say) shows on it, and starting another stays an explicit tap (#623).
    const { resendOpenLesson } = await import('./shared-lesson.js');
    if (await resendOpenLesson(chatId, channel)) return;
    return sendIntro(chatId, channel);
  }
  if (action === 'debrief') {
    if (isScopedLessonChat(chatId)) return;
    await channel.sendMessage(
      chatId,
      '✦ <b>Tutor here.</b> How did that class feel? Ask anything that’s still fuzzy, tell me if the pace felt off, or tap Next lesson when you’re ready.',
      { buttons: [[{ text: '▶️ Next lesson', callback_data: 'go:next' }, { text: '📊 Progress', callback_data: 'go:progress' }]] },
    );
    return;
  }
  if (action === 'resume_sched') return handleCommand('/resume', chatId, channel, skills);
  if (action.startsWith('topic:')) {
    const slug = action.slice(6);
    if (!validTopicSlug(slug)) return;
    return handleCommand(`/next ${slug}`, chatId, channel, skills);
  }
  if (action.startsWith('switch:')) {
    const slug = action.slice(7);
    if (!validTopicSlug(slug)) return;
    return handleCommand(`/switch ${slug}`, chatId, channel, skills);
  }
  if (!['next', 'review', 'progress', 'topics', 'add', 'help'].includes(action)) return;
  return handleCommand(`/${action}`, chatId, channel, skills);
}

/** This build, for telling one release's restarts from another's. */
export function botVersion(root) {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    try { return JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version || 'unknown'; } catch { return 'unknown'; }
  }
}

// Its own file, never progress.json: rewriting progress to save a marker would replace an
// unreadable progress file with defaults and lose the owner's topics and history (#623).
const greetingFile = () => path.join(PATHS.workspace, 'tutor', 'intro-greeting.json');

function readGreeting() {
  try { return JSON.parse(readFileSync(greetingFile(), 'utf8')); } catch { return null; }
}

function writeGreeting(greeting) {
  const file = greetingFile();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(greeting));
  renameSync(`${file}.tmp`, file);
}

/**
 * When the bot comes back up, it says hello to the owner in their private chat. A new version
 * always does; the same version at most once every six hours, so a restart loop can't flood the
 * chat. Never in a group. A failed send is logged and the bot carries on.
 */
export async function greetOwnerOnStart(channel, chatId, {
  version, now = Date.now(), read = readGreeting, write = writeGreeting,
  paused = () => readProgress().schedule?.paused === true,
} = {}) {
  if (!Number.isSafeInteger(chatId) || chatId <= 0) return false;
  // /pause promises quiet until /resume; a restart doesn't break it (#623).
  if (paused()) return false;
  try {
    const last = read();
    if (last?.version === version && now - last.at < HOURS_6 && now >= last.at) return false;
    // Recorded before sending, so a bot that crashes while sending doesn't greet on every restart.
    write({ version, at: now });
    await sendIntro(chatId, channel, { restarted: true });
    return true;
  } catch (err) {
    log.warn({ err }, 'restart greeting not sent');
    return false;
  }
}
