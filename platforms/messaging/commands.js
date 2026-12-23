/**
 * Slash command handlers.
 */

import { readProgress, updateProgress, getTopicProgress, readDomainFile, readCurriculum } from './state.js';
import { deliverNextLesson } from './lesson.js';
import { generateQuiz } from './quiz.js';
import { startScheduler, stopOwnerScheduler } from './scheduler.js';
import { generateAndRegisterTopic } from './curriculum.js';
import { getDueReviews, getRepetitionSummary } from './spaced-repetition.js';
import { buildStudentModel } from '../../lib/core/student-model.js';
import { streakDays } from '../../lib/core/progress-stats.js';
import { log } from './logger.js';
import { SCHEDULE } from './config.js';
import { sendStructuredMessage, existingCourseMessage } from './message.js';
import { topicProgress } from '../../lib/core/progress.js';
import { getSharedLessonState, getSharedReviewState, getSharedViewState, isScopedLessonChat, validTopicSlug } from './shared-lesson-state.js';
import { changeLearnerRecord, readLearnerRecord } from '../../lib/core/learner-record.js';
import { cleanStatements, CONTEXT_MAX } from '../../lib/core/learner-context.js';

const NOT_FOUND = 'I can\'t find that topic among yours. /topics shows the list.';

export function isCommand(text) {
  return text.startsWith('/');
}

const handlers = {
  '/next': cmdNext,
  '/quiz': cmdQuiz,
  '/review': cmdReview,
  '/progress': cmdProgress,
  '/pause': cmdPause,
  '/resume': cmdResume,
  '/topics': cmdTopics,
  '/add': cmdAdd,
  '/switch': cmdSwitch,
  '/interests': cmdInterests,
  '/help': cmdHelp,
  '/start': cmdStart,
};

export async function handleCommand(text, chatId, channel, skills) {
  const [cmd, ...args] = text.split(' ');
  const command = cmd.toLowerCase();
  log.info({ command, user_id: chatId }, 'command received');
  if (isScopedLessonChat(chatId) && !['/next', '/progress', '/topics', '/start'].includes(command)) {
    return channel.sendMessage(chatId, 'Use /next followed by a topic slug to start. Use /topics or /progress to check your lessons.');
  }
  const handler = handlers[command];
  if (handler) {
    return handler(chatId, channel, skills, args.join(' '));
  }
  // Unknown command — treat as chat
  await channel.sendMessage(chatId, "I don't know that one. /help lists what I can do, or just tell me in your own words.");
}

async function cmdNext(chatId, channel, skills, args) {
  const state = await getSharedLessonState(chatId);
  const { active_topics } = await lessonProgress(chatId, state);
  const slug = args.trim().toLowerCase();
  const topic = resolveTopic(slug, active_topics) || (validTopicSlug(slug) ? slug : null);
  if (!topic) {
    return channel.sendMessage(chatId, !slug && !active_topics?.length
      ? noTopicsMessage(chatId)
      : isScopedLessonChat(chatId)
        ? 'Type /next followed by a topic slug to start a lesson.'
        : NOT_FOUND);
  }
  return deliverNextLesson(topic, chatId, channel, skills);
}

async function cmdQuiz(chatId, channel, skills, args) {
  const state = await getSharedReviewState(chatId);
  const progress = state ? await lessonProgress(chatId, state) : readProgress();
  if (!progress.active_topics?.length) {
    await channel.sendMessage(chatId, "Nothing to quiz you on yet. Pick a topic with /add and we'll get going.");
    return;
  }
  const topic = resolveTopic(args, progress.active_topics);
  if (!topic) {
    await channel.sendMessage(chatId, NOT_FOUND);
    return;
  }
  await generateQuiz(topic, chatId, channel, skills, undefined, state);
}

async function cmdReview(chatId, channel, skills, args) {
  const state = await getSharedReviewState(chatId);
  const progress = state ? await state.readProgress() : readProgress();
  const topic = args ? resolveTopic(args, progress.active_topics || []) : null;
  if (args && !topic) {
    await channel.sendMessage(chatId, NOT_FOUND);
    return;
  }
  const due = getDueReviews(topic, 3, progress);
  if (!due.length) {
    await channel.sendMessage(chatId, "Nothing due for review right now: your memory is ahead of schedule. /next keeps the momentum.", {
      buttons: [[{ text: '▶️ Next lesson', callback_data: 'go:next' }]],
    });
    return;
  }

  await channel.sendTyping(chatId);
  await channel.sendMessage(chatId, `🔄 <b>Spaced review</b> — ${due.length} concept${due.length > 1 ? 's' : ''} due\n`);

  // Generate a quick quiz on the due concepts
  await generateQuiz(due[0].topic, chatId, channel, skills, due, state);
}

async function cmdProgress(chatId, channel) {
  const state = await getSharedViewState(chatId);
  const progress = state ? await lessonProgress(chatId, state) : readProgress();
  const activeTopics = progress.active_topics || [];
  if (!activeTopics.length) {
    await channel.sendMessage(chatId, noTopicsMessage(chatId));
    return;
  }

  // The streak the web shows (#292), in the days of the zone the daily lessons are scheduled in (#310).
  const streak = streakDays(progress.history, Date.now(), progress.schedule?.timezone || SCHEDULE.timezone);
  let text = `📊 <b>Your Progress</b>\n\n🔥 <b>Streak: ${streak} day${streak !== 1 ? 's' : ''}</b>\n`;

  for (const slug of activeTopics) {
    const curriculum = state ? await state.readCurriculum(slug) : readCurriculum(slug);
    const p = state ? curriculum && topicProgress(curriculum) : getTopicProgress(slug);
    if (!p) continue;

    const bar = progressBar(p.percent);
    const learningMd = (state ? await state.readDomainFile(slug, 'learning.md') : readDomainFile(slug, 'learning.md')) || '';
    const model = buildStudentModel(learningMd, curriculum, '');
    const sr = getRepetitionSummary(slug, progress);
    const accuracy = Math.round(model.recentAccuracy * 100);

    text += `\n<b>${p.topic}</b> — Day ${p.completed}/${p.total}\n`;
    text += `${bar} ${p.percent}%\n`;
    text += `📈 Accuracy: ${accuracy}% (last 5)\n`;

    if (sr.total > 0) {
      text += `🧠 ${sr.mastered} mastered`;
      if (sr.due > 0) text += ` · ⚠️ ${sr.due} review due`;
      text += '\n';
    }

    if (p.current) {
      const nextTitle = p.current.title?.slice(0, 50) || 'next lesson';
      text += `Next: <i>${nextTitle}</i>\n`;
    }
  }

  const scoped = isScopedLessonChat(chatId);
  const due = scoped ? 0 : (getDueReviews(null, 99, progress) || []).length;
  const row = [{ text: '▶️ Next lesson', callback_data: 'go:next' }];
  if (due > 0) row.push({ text: `🔄 Review (${due})`, callback_data: 'go:review' });
  await channel.sendMessage(chatId, text, { buttons: [row] });
}

async function cmdPause(chatId, channel, _skills) {
  updateProgress((p) => {
    p.schedule = p.schedule || {};
    p.schedule.paused = true;
  });
  stopOwnerScheduler();
  await channel.sendMessage(chatId, '⏸ Paused. I\'ll stay quiet until you send /resume.', {
    buttons: [[{ text: '▶️ Resume', callback_data: 'go:resume_sched' }]],
  });
}

async function cmdResume(chatId, channel, skills) {
  const progress = updateProgress((p) => {
    p.schedule = p.schedule || {};
    p.schedule.paused = false;
  });
  startScheduler(progress.schedule, channel, skills);
  await channel.sendMessage(chatId, '▶️ Lessons resumed! See you at the next scheduled time, or now with /next.', {
    buttons: [[{ text: '▶️ Next lesson', callback_data: 'go:next' }]],
  });
}

async function cmdTopics(chatId, channel) {
  // The student's own topics, as /help says; every curriculum on disk is all 293 shipped ones,
  // far past Telegram's 4,096-character message limit.
  const state = await getSharedViewState(chatId);
  const topics = (state ? await lessonProgress(chatId, state) : readProgress()).active_topics || [];
  if (!topics.length) {
    await channel.sendMessage(chatId, noTopicsMessage(chatId));
    return;
  }

  let text = '📚 <b>Your Topics</b>\n';
  const buttons = [];
  for (const slug of topics) {
    const curriculum = state && await state.readCurriculum(slug);
    const p = state ? curriculum && topicProgress(curriculum) : getTopicProgress(slug);
    if (!p) continue;
    text += `\n• <b>${p.topic}</b> — ${p.percent}% (${p.completed}/${p.total} lessons)`;
    if (buttons.length < 8 && validTopicSlug(slug)) {
      buttons.push({ text: `📖 ${p.topic.slice(0, 28)}`, callback_data: `go:topic:${slug}` });
    }
  }
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  if (!isScopedLessonChat(chatId)) rows.push([{ text: '➕ New topic', callback_data: 'go:add' }]);
  // Telegram refuses a message over 4,096 characters; a long list goes in several.
  if (text.length <= 4000 && rows.length) {
    await channel.sendMessage(chatId, text, { buttons: rows });
  } else {
    await sendStructuredMessage(channel, chatId, text);
  }
}

function noTopicsMessage(chatId) {
  return isScopedLessonChat(chatId)
    ? 'No topics yet. Type /next followed by a topic slug to start a lesson.'
    : 'No topics yet. Tell me what you\'re curious about, or type /add.';
}

async function lessonProgress(chatId, state) {
  const stored = await state.readProgress();
  if (isScopedLessonChat(chatId)) return { ...stored, active_topics: stored.active_topics || [] };
  const local = readProgress();
  return {
    ...stored,
    schedule: local.schedule,
    active_topics: [...new Set([...(local.active_topics || []), ...(stored.active_topics || [])])],
    spaced_repetition: { ...local.spaced_repetition, ...stored.spaced_repetition },
  };
}

async function cmdAdd(chatId, channel, skills, topic) {
  if (!topic) {
    await channel.sendMessage(chatId, 'What would you like to learn? Send /add and the topic, for example: /add how volcanoes work');
    return;
  }

  await channel.sendTyping(chatId);

  try {
    const { slug, intro } = await generateAndRegisterTopic(topic, skills, chatId, channel);

    // Send the mini-wiki intro
    if (intro) {
      await channel.sendMessage(chatId, intro, { markdown: true }); // #290
      await channel.sendMessage(chatId, '🔬 Now I\'m researching and building the full course. I\'ll message you when it\'s ready.');
    } else if (intro === null) {
      await channel.sendMessage(chatId, existingCourseMessage(getTopicProgress(slug)));
    }
  } catch (err) {
    log.error({ err, topic, command: '/add' }, 'curriculum generation error');
    await channel.sendMessage(chatId, "That didn't work on my end. Try again, or pick a different topic.");
  }
}

async function cmdSwitch(chatId, channel, _skills, args) {
  const sharedState = await getSharedViewState(chatId);
  const progress = sharedState ? await lessonProgress(chatId, sharedState) : readProgress();
  if (!progress.active_topics?.length) {
    await channel.sendMessage(chatId, "No topics to switch between yet. /add starts one.");
    return;
  }
  if (!args.trim() && progress.active_topics.length > 1) {
    const rows = [];
    const btns = progress.active_topics.slice(0, 8).filter(validTopicSlug).map((slug) => ({
      text: `📖 ${slug.replace(/-/g, ' ').slice(0, 28)}`,
      callback_data: `go:switch:${slug}`,
    }));
    for (let i = 0; i < btns.length; i += 2) rows.push(btns.slice(i, i + 2));
    await channel.sendMessage(chatId, 'Which topic would you like to make your default?', { buttons: rows });
    return;
  }
  const topic = resolveTopic(args, progress.active_topics);
  if (!topic) {
    await channel.sendMessage(chatId, NOT_FOUND);
    return;
  }
  const moveFirst = (p) => {
    if (!Array.isArray(p.active_topics)) p.active_topics = [];
    const idx = p.active_topics.indexOf(topic);
    if (idx > 0) {
      p.active_topics.splice(idx, 1);
      p.active_topics.unshift(topic);
    } else if (idx === -1) {
      p.active_topics.unshift(topic);
    }
  };
  if (sharedState) await sharedState.updateProgress(moveFirst);
  if (!isScopedLessonChat(chatId)) updateProgress(moveFirst);
  await channel.sendMessage(chatId, `Switched to ${topic} as your default topic.`, {
    buttons: [[{ text: '▶️ Next lesson', callback_data: 'go:next' }]],
  });
}

async function cmdHelp(chatId, channel) {
  await channel.sendMessage(chatId, [
    '📖 <b>Commands</b>\n',
    '/start — Home card and shortcuts',
    '/next — Get the next lesson now',
    '/quiz — Quick review quiz',
    '/review — Spaced repetition review',
    '/progress — See your progress',
    '/topics — List your active topics',
    '/add — Start a new topic',
    '/switch — Switch your default topic',
    '/interests — View or edit your saved interests',
    '/pause — Pause daily lessons',
    '/resume — Resume daily lessons',
    '/help — This message',
    '\nTap a button, use the / menu, or just talk to me: "next lesson", "quiz me" and "I\'m stuck on X" all work.',
  ].join('\n'), {
    buttons: [
      [{ text: '▶️ Next lesson', callback_data: 'go:next' }, { text: '📊 Progress', callback_data: 'go:progress' }],
      [{ text: '📚 Topics', callback_data: 'go:topics' }, { text: '➕ New topic', callback_data: 'go:add' }],
    ],
  });
}

async function cmdStart(chatId, channel, skills) {
  // Check if onboarding needed
  const sharedState = await getSharedViewState(chatId);
  const progress = sharedState ? await lessonProgress(chatId, sharedState) : readProgress();
  if (!progress.active_topics?.length && !isScopedLessonChat(chatId)) {
    // Import dynamically to avoid circular dependency
    const { startOnboarding } = await import('./onboarding.js');
    return startOnboarding(chatId, channel, skills);
  }
  // A returning student gets the intro card: who the tutor is, where they are, what's next (#623).
  const { sendIntro } = await import('./intro.js');
  await sendIntro(chatId, channel);
}

async function cmdInterests(chatId, channel, _skills, args) {
  // Never expose or edit private interests in group chats (#623).
  if (typeof chatId === 'number' && chatId < 0) {
    await channel.sendMessage(chatId, 'Private interests are only available in a direct chat with me.');
    return;
  }
  const state = await getSharedLessonState(chatId);
  const trimmed = String(args || '').trim();
  const [sub, ...rest] = trimmed ? trimmed.split(/\s+/) : [];
  const action = sub?.toLowerCase();
  const value = rest.join(' ').trim();

  if (!action) {
    const record = await readLearnerRecord(state);
    const items = record?.context || [];
    if (!items.length) {
      await channel.sendMessage(chatId, [
        '✨ <b>Your interests</b>',
        '',
        'None saved yet. Tell me what you work on or care about so I can ground examples in your world.',
        '',
        'Add one with: <code>/interests add Building a robot arm</code>',
      ].join('\n'));
      return;
    }
    const list = items.map((item, i) => `${i + 1}. ${escapeHtml(item.text)}`).join('\n');
    await channel.sendMessage(chatId, [
      '✨ <b>Your interests</b>',
      '',
      list,
      '',
      'Use <code>/interests add &lt;text&gt;</code>, <code>/interests remove &lt;number&gt;</code>, or <code>/interests clear</code>.',
    ].join('\n'));
    return;
  }

  if (action === 'add') {
    if (!value) {
      await channel.sendMessage(chatId, 'Tell me what to add, e.g. <code>/interests add Sourdough baking</code>.');
      return;
    }
    const [cleaned] = cleanStatements([value]);
    if (!cleaned) {
      await channel.sendMessage(chatId, 'Keep it short (4–140 chars) and stick to goals, work, or hobbies — no links or private details.');
      return;
    }
    let duplicate = false;
    await changeLearnerRecord(state, (record) => {
      const existing = record.context || [];
      if (existing.some((c) => c.text.toLowerCase() === cleaned.toLowerCase())) {
        duplicate = true;
        return record;
      }
      return {
        ...record,
        context: [...existing, { text: cleaned, at: new Date().toISOString() }].slice(-CONTEXT_MAX),
      };
    });
    await channel.sendMessage(chatId, duplicate
      ? `Already on your list: ${escapeHtml(cleaned)}`
      : `Saved to your interests: ${escapeHtml(cleaned)}`);
    return;
  }

  if (action === 'remove' || action === 'del' || action === 'delete') {
    const idx = Number.parseInt(value, 10) - 1;
    let removed = null;
    await changeLearnerRecord(state, (record) => {
      const existing = record.context || [];
      if (!Number.isInteger(idx) || idx < 0 || idx >= existing.length) return record;
      removed = existing[idx].text;
      return { ...record, context: existing.filter((_, i) => i !== idx) };
    });
    await channel.sendMessage(chatId, removed
      ? `Removed: ${escapeHtml(removed)}`
      : 'Give me a number from /interests to remove, e.g. <code>/interests remove 1</code>.');
    return;
  }

  if (action === 'clear') {
    await changeLearnerRecord(state, (record) => ({ ...record, context: [] }));
    await channel.sendMessage(chatId, 'Cleared your saved interests.');
    return;
  }

  await channel.sendMessage(chatId, 'Use <code>/interests</code>, <code>/interests add &lt;text&gt;</code>, <code>/interests remove &lt;number&gt;</code>, or <code>/interests clear</code>.');
}

// ── Helpers ─────────────────────────────────────────────────

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function resolveTopic(args, activeTopics) {
  if (!args) return activeTopics[0];
  const lower = args.toLowerCase();
  const exact = activeTopics.find(t => t === lower);
  if (exact) return exact;
  const partial = activeTopics.find(t => t.startsWith(lower));
  if (partial) return partial;
  return null;
}

function progressBar(percent, width = 20) {
  const filled = Math.round((percent / 100) * width);
  return '▓'.repeat(filled) + '░'.repeat(width - filled);
}
