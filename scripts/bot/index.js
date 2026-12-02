#!/usr/bin/env node
/**
 * OpenTutor Gateway — self-contained Telegram bot
 * Usage: npm run bot
 */

import path from 'node:path';
import { TELEGRAM, PATHS } from './config.js';
import { TelegramChannel } from './channels/telegram.js';
import { route } from './router.js';
import { readProgress, readCurriculum } from './state.js';
import { startGroupSchedulers, startScheduler, stopScheduler } from './scheduler.js';
import { loadSkillFiles } from './context.js';
import { pruneOldSessions } from './session.js';
import { TutorStore } from '../../lib/core/store.js';
import { enrichExistingTopic } from './curriculum.js';
import { logger } from './logger.js';
import { scopedChatAllowed, sharedGroupChatAllowed } from './shared-lesson-state.js';

logger.info('OpenTutor Gateway starting');

// ── Load skill files ────────────────────────────────────────

const skills = loadSkillFiles();
logger.info({ count: skills.size }, 'skills loaded');

// ── Initialize SQLite store ─────────────────────────────────

let store;
try {
  store = new TutorStore(PATHS.root);
  logger.info('sqlite store initialized');
} catch (err) {
  logger.warn({ err }, 'sqlite store unavailable, running without durable job queue');
}

// ── Prune old session files ────────────────────────────────

pruneOldSessions();

// ── Resume pending pipeline jobs ────────────────────────────

const progress = readProgress();
if (store) {
  const resumed = new Set();
  // The bundled preliminary course looks like a starter but has no bot build to recover (#324).
  const isShippedStub = (slug) => slug === 'behavioral-economics' && PATHS.domains === path.join(PATHS.skills, 'domains');

  function resume(id, { slug, level, topic }) {
    resumed.add(slug);
    enrichExistingTopic(slug, skills, { id, store, level, topic }).catch((err) => {
      logger.error({ err, job_id: id, slug }, 'pipeline job failed');
    });
  }

  for (const { id, type, payload } of store.getPendingJobs()) {
    if (type !== 'pipeline') continue;
    const { slug } = payload;
    // Older versions could leave both an unwanted shipped job and several rows for one build (#324).
    if (isShippedStub(slug) || resumed.has(slug)) {
      store.failJob(id, 'Superseded startup pipeline job');
    } else {
      resume(id, payload);
    }
  }

  for (const slug of new Set(progress.active_topics || [])) {
    if (isShippedStub(slug) || resumed.has(slug)) continue;
    const curriculum = readCurriculum(slug);
    if (!curriculum?.preliminary) continue;
    const level = curriculum.student_level || 'intermediate';
    const payload = { topic: curriculum.requestedTopic || curriculum.topic || slug, slug, level };
    const id = store.enqueueJob('pipeline', payload);
    resume(id, payload);
  }
}

// ── Set up Telegram channel ─────────────────────────────────

const telegram = new TelegramChannel({
  token: TELEGRAM.token,
  chatId: TELEGRAM.chatId,
  mode: TELEGRAM.mode,
  acceptPrivateChat: scopedChatAllowed,
  acceptGroupChat: sharedGroupChatAllowed,
  onUpdate: (update) => route(update, telegram, skills),
});

// Register slash commands
await telegram.registerCommands([
  { command: 'next', description: 'Get the next lesson now' },
  { command: 'quiz', description: 'Quick review quiz on recent material' },
  { command: 'review', description: 'Spaced repetition review of past concepts' },
  { command: 'progress', description: 'See your learning progress' },
  { command: 'pause', description: 'Pause daily lessons' },
  { command: 'resume', description: 'Resume daily lessons' },
  { command: 'topics', description: 'List your active topics' },
  { command: 'add', description: 'Add a new topic to learn' },
  { command: 'switch', description: 'Switch your default topic' },
  { command: 'help', description: 'Show available commands' },
]);
logger.info('commands registered');

// ── Start scheduler ─────────────────────────────────────────

if (progress.schedule && !progress.schedule.paused) {
  startScheduler(progress.schedule, telegram, skills);
}
startGroupSchedulers(telegram, skills);

// ── Start polling ───────────────────────────────────────────

await telegram.start();
logger.info('status: running');

// ── Graceful shutdown ───────────────────────────────────────

function shutdown(signal) {
  logger.info({ signal }, 'shutting down');
  telegram.stop();
  stopScheduler();
  if (store) store.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export { store };
