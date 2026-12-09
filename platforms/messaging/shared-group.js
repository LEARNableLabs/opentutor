import cron from 'node-cron';
import { readCurriculumContent } from '../../lib/core/progress.js';
import { PATHS, SCHEDULE } from './config.js';
import { getActiveLesson } from './lesson.js';
import { log } from './logger.js';
import { deliverSharedLesson } from './shared-lesson.js';
import { getTelegramStudentState, sharedLessonsEnabled, sharedPrivateChatAllowed, sharedRoot, usesSharedGroup, validTopicSlug } from './shared-lesson-state.js';
import { listGroupIds, readGroupConfig, writeGroupConfig } from './state.js';

const groupJobs = new Map();
const deliveries = new Set();

function memberIds(config) {
  return [...new Set((config.members || []).map(({ userId }) => userId).filter(sharedPrivateChatAllowed))];
}

async function deliverGroup(chatId, config, channel, skills) {
  if (deliveries.has(chatId)) return;
  deliveries.add(chatId);
  try {
    for (const member of memberIds(config)) {
      // #295: Keep a lesson already underway on the legacy engine answerable during rollout.
      if (getActiveLesson(member)) continue;
      try {
        await deliverSharedLesson(config.topic, member, channel, skills, chatId);
      } catch {
        // A blocked DM must not interrupt delivery or disclose that member's state to the group.
        log.warn({ chat_id: chatId }, 'group lesson DM could not be delivered');
      }
    }
  } finally {
    deliveries.delete(chatId);
  }
}

async function groupProgress(chatId, config, channel) {
  const root = await sharedRoot();
  const key = `bot_group_progress:${chatId}:${config.topic}`;
  const previous = await root.readKV(key);
  let published = JSON.parse(previous);
  const seen = { ...published?.seen };
  let newContributors = 0;
  let contributors = 0;
  let total = published?.total ?? 0;
  let score = published?.score ?? 0;
  for (const member of memberIds(config)) {
    const state = await getTelegramStudentState(member);
    const events = state ? await state.readLearningEvents(undefined, { includeId: true }) : [];
    const grades = events.filter(({ event, data }) => event === 'step_answered'
      && data?.telegram_group_id === chatId && data.topic === config.topic
      && Number.isFinite(data.grade) && data.grade >= 0 && data.grade <= 1);
    if (grades.length) contributors++;
    const publishedIds = new Set(seen[member]);
    const newGrades = grades.filter(({ id }) => !publishedIds.has(id));
    if (!newGrades.length) continue;
    newContributors++;
    total += newGrades.length;
    score += newGrades.reduce((sum, { data }) => sum + data.grade, 0);
    seen[member] = [...publishedIds, ...newGrades.map(({ id }) => id)];
  }

  // #295: Only add grades in batches from at least three distinct members.
  // Keep published totals stable when events or members disappear so subtraction cannot expose their grades.
  if (newContributors >= 3) {
    const next = { seen, total, score };
    published = await root.compareAndSetKV(key, previous, JSON.stringify(next))
      ? next
      : JSON.parse(await root.readKV(key));
  }
  const summary = contributors < 3 || !published
    ? 'Group progress is available after at least 3 members have graded answers.'
    : `Group progress for ${config.topic}: ${published.total} graded answers · ${Math.round(published.score / published.total * 100)}% correct on average.`;
  await channel.sendMessage(chatId, summary);
}

export async function handleSharedGroupCommand(text, chatId, config, channel, skills) {
  const [addressedCommand, ...args] = text.toLowerCase().split(/\s+/);
  const [command, recipient] = addressedCommand.split('@');
  // A command addressed to another bot, or to a bot we can't identify, has no effect.
  if (recipient !== undefined && recipient !== await channel.botUsername?.()) return;
  const topic = args.join(' ');
  const hasTopic = validTopicSlug(config.topic);

  switch (command) {
    case '/next':
      if (hasTopic) return deliverGroup(chatId, config, channel, skills);
      return channel.sendMessage(chatId, 'Choose a group topic with /switch followed by a topic slug.');
    case '/switch':
      if (!validTopicSlug(topic) || !readCurriculumContent(PATHS.domains, topic)?.lessons?.length) {
        return channel.sendMessage(chatId, 'Use /switch followed by an existing topic slug.');
      }
      config.topic = topic;
      writeGroupConfig(chatId, config);
      startGroupScheduler(chatId, channel, skills);
      return channel.sendMessage(chatId, `Group topic set to ${topic}.`);
    case '/topics':
      return channel.sendMessage(chatId, hasTopic ? `Group topic: ${config.topic}` : 'No group topic yet.');
    case '/progress':
      if (hasTopic) return groupProgress(chatId, config, channel);
      return channel.sendMessage(chatId, 'No group topic yet.');
    case '/pause':
    case '/resume': {
      const paused = command === '/pause';
      config.schedule = { ...config.schedule, paused };
      writeGroupConfig(chatId, config);
      startGroupScheduler(chatId, channel, skills);
      return channel.sendMessage(chatId, paused ? 'Group lessons paused.' : 'Group lessons resumed.');
    }
    case '/start':
    case '/help':
      return channel.sendMessage(chatId, 'Use /switch <code>topic-slug</code> to choose a group topic, /next for a lesson by DM, /progress for group stats, and /pause or /resume for scheduled lessons.');
  }
}

function startGroupScheduler(chatId, channel, skills) {
  stopGroupScheduler(chatId);
  const config = readGroupConfig(chatId);
  if (!usesSharedGroup(chatId) || !validTopicSlug(config?.topic) || config.schedule?.paused) return;
  const times = Array.isArray(config.schedule?.times) ? config.schedule.times : SCHEDULE.times;
  const timezone = config.schedule?.timezone || SCHEDULE.timezone;
  const jobs = [];
  groupJobs.set(chatId, jobs);

  for (const time of new Set(times)) {
    if (typeof time !== 'string' || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) continue;
    const [hour, minute] = time.split(':');
    try {
      jobs.push(cron.schedule(`${minute} ${hour} * * *`, async () => {
        const current = readGroupConfig(chatId);
        if (groupJobs.get(chatId) !== jobs || !usesSharedGroup(chatId)
          || !validTopicSlug(current?.topic) || current.schedule?.paused) return;
        await deliverGroup(chatId, current, channel, skills);
      }, { timezone }));
    } catch {
      log.warn({ chat_id: chatId }, 'could not schedule group lesson');
    }
  }
}

export function startGroupSchedulers(channel, skills) {
  if (!sharedLessonsEnabled()) return;
  for (const chatId of listGroupIds()) startGroupScheduler(chatId, channel, skills);
}

function stopGroupScheduler(chatId) {
  for (const job of groupJobs.get(chatId) || []) job.stop();
  groupJobs.delete(chatId);
}

export function stopGroupSchedulers() {
  for (const chatId of groupJobs.keys()) stopGroupScheduler(chatId);
}
