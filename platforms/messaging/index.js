#!/usr/bin/env node
/**
 * OpenTutor Gateway — self-contained Telegram bot
 * Usage: npm run bot
 */

import path from 'node:path';
import { TELEGRAM, PATHS } from './config.js';
import { TelegramChannel } from './channels/telegram.js';
import { route } from './router.js';
import { readProgress, readCurriculum, updateProgress } from './state.js';
import { startGroupSchedulers, startScheduler, stopScheduler } from './scheduler.js';
import { loadSkillFiles } from './context.js';
import { pruneOldSessions } from './session.js';
import { TutorStore } from '../../lib/core/store.js';
import { enrichExistingTopic } from './curriculum.js';
import { logger } from './logger.js';
import { createDevMode } from './dev-mode.js';
import { runDevAgent } from './dev-agent.js';
import { scopedChatAllowed, sharedGroupChatAllowed } from './shared-lesson-state.js';
import { BOT_DESCRIPTION, BOT_SHORT_DESCRIPTION, botVersion, greetOwnerOnStart } from './intro.js';
import { createAdapterFromEnv, createPipelineAdapterFromEnv, describeAdapter } from '../../lib/adapters/index.js';

logger.info('OpenTutor Gateway starting');
logger.info({
  lesson: describeAdapter(createAdapterFromEnv()),
  pipeline: describeAdapter(createPipelineAdapterFromEnv()),
}, 'LLM backends');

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

let devMode;
const telegram = new TelegramChannel({
  token: TELEGRAM.token,
  chatId: TELEGRAM.chatId,
  mode: TELEGRAM.mode,
  acceptPrivateChat: scopedChatAllowed,
  acceptGroupChat: sharedGroupChatAllowed,
  onUpdate: (update) => route(update, telegram, skills, devMode),
});

if (process.env.BOT_DEV_MODE === '1' && TELEGRAM?.chatId > 0) {
  const repo = path.resolve(process.env.BOT_DEV_REPO || PATHS.root);
  const worktrees = path.resolve(process.env.BOT_DEV_WORKTREES || path.join(repo, '../opentutor-dev-runs'));
  const engine = process.env.BOT_DEV_ENGINE || 'claude';
  const timeoutMinutes = Number(process.env.BOT_DEV_TIMEOUT_MINUTES);
  const timeoutMs = Number.isFinite(timeoutMinutes) && timeoutMinutes > 0 && timeoutMinutes <= 24 * 60
    ? Math.ceil(timeoutMinutes * 60_000) : undefined;
  devMode = createDevMode({
    owner: TELEGRAM.chatId,
    channel: telegram,
    agentName: engine === 'codex' ? 'Codex' : 'Claude Code',
    read: () => readProgress().dev_mode,
    write: (mode) => updateProgress((state) => {
      if (mode) state.dev_mode = mode;
      else delete state.dev_mode;
    }),
    run: (options) => runDevAgent({
      ...options, repo, worktrees, engine, timeoutMs,
      modelKey: engine === 'codex' ? process.env.BOT_DEV_OPENAI_API_KEY : process.env.BOT_DEV_ANTHROPIC_API_KEY,
      githubToken: process.env.BOT_DEV_GITHUB_TOKEN,
      githubFork: process.env.BOT_DEV_GITHUB_FORK,
      githubPushToken: process.env.BOT_DEV_GITHUB_PUSH_TOKEN,
      secrets: [TELEGRAM.token, ...Object.entries(process.env)
        .filter(([name]) => /TOKEN|SECRET|PASSWORD|KEY|DATABASE_URL/.test(name)).map(([, value]) => value)],
    }),
  });
}

// Register slash commands
await telegram.registerCommands([
  { command: 'start', description: 'Show your home card and shortcuts' },
  { command: 'next', description: 'Get the next lesson now' },
  { command: 'quiz', description: 'Quick review quiz on recent material' },
  { command: 'review', description: 'Spaced repetition review of past concepts' },
  { command: 'progress', description: 'See your learning progress' },
  { command: 'pause', description: 'Pause daily lessons' },
  { command: 'resume', description: 'Resume daily lessons' },
  { command: 'topics', description: 'List your active topics' },
  { command: 'add', description: 'Add a new topic to learn' },
  { command: 'switch', description: 'Switch your default topic' },
  { command: 'interests', description: 'View or edit your saved interests' },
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
// After polling starts, so replies to messages sent while the bot was down aren't held behind it (#623).
greetOwnerOnStart(telegram, TELEGRAM.chatId, { version: botVersion(PATHS.root) });
// Not awaited: a slow or rate-limited answer must not hold up polling or the schedulers (#623).
telegram.setDescriptions({ description: BOT_DESCRIPTION, shortDescription: BOT_SHORT_DESCRIPTION })
  .catch((err) => logger.warn({ err }, 'bot description not set'));

// ── Graceful shutdown ───────────────────────────────────────

function shutdown(signal) {
  logger.info({ signal }, 'shutting down');
  devMode?.close();
  telegram.stop();
  stopScheduler();
  if (store) store.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export { store };
