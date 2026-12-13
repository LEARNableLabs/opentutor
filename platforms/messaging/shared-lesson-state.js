import fs from 'node:fs/promises';
import path from 'node:path';
import { createStateGetter } from '../../api/_lib/init.js';
import { hasProfileContent } from '../../lib/core/onboarding-profile.js';
import { completionsFile } from '../../lib/core/progress.js';
import { conceptKey } from '../../lib/core/spaced-repetition.js';
import { findStudent } from '../../lib/core/students.js';
import { PATHS, TELEGRAM } from './config.js';

let getState;
const MIGRATION = 'bot_lesson_files_v1';
const SCHEDULE_MIGRATION = 'bot_lesson_schedule_v1';
const DAY_MS = 86_400_000;
export const validTopicSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(slug);

export const sharedLessonsEnabled = () => !['0', 'false'].includes(process.env.BOT_SHARED_LESSONS);
export const usesSharedGroup = (chatId) => sharedLessonsEnabled() && Number.isSafeInteger(chatId) && chatId < 0;
export const usesSharedLessons = (chatId) => sharedLessonsEnabled()
  && Number.isSafeInteger(chatId) && chatId > 0;
export const isScopedLessonChat = (chatId) => usesSharedLessons(chatId)
  && TELEGRAM?.chatId != null && chatId !== TELEGRAM.chatId;

export async function getSharedReviewState(chatId) {
  if (isScopedLessonChat(chatId)) return null;
  const state = await getSharedViewState(chatId);
  if (state) await migrateOwnerReviewCards(state, chatId);
  return state;
}

// Null sends the caller to the filesystem: shared lessons are off, or the owner's import is waiting.
export async function getSharedViewState(chatId) {
  if (!usesSharedLessons(chatId)) return null;
  const state = await getSharedLessonState(chatId);
  if (isScopedLessonChat(chatId) || !await legacyLessonInFlight(chatId)) return state;
  const imported = await state.readKV(MIGRATION) != null && await state.readKV(SCHEDULE_MIGRATION) != null;
  return imported ? state : null;
}

// A lesson started before the upgrade saves its results to the filesystem only. Imported on
// demand: lesson.js imports this module.
async function legacyLessonInFlight(chatId) {
  const { getActiveLesson } = await import('./lesson.js');
  return !!getActiveLesson(chatId);
}

// A configured owner chat keeps strangers off the install's model quota (#25). Other private chats
// get in only when the operator lists them: TELEGRAM_SCOPED_CHAT_IDS=111,222 (#295).
export const scopedChatAllowed = (chatId) => isScopedLessonChat(chatId)
  && String(process.env.TELEGRAM_SCOPED_CHAT_IDS || '').split(',').map((id) => Number(id.trim())).includes(chatId);

export const sharedPrivateChatAllowed = (chatId) => usesSharedLessons(chatId)
  && (chatId === TELEGRAM.chatId || scopedChatAllowed(chatId));

export const sharedGroupChatAllowed = (chatId, sender) => usesSharedGroup(chatId)
  && sharedPrivateChatAllowed(sender?.id) && !sender.is_bot;

async function optionalRead(read) {
  try { return await read(); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

function readText(filename) {
  return optionalRead(() => fs.readFile(filename, 'utf8'));
}

export class LegacyLessonStateError extends Error {
  constructor(workspace, filename, errorClass) {
    const file = path.relative(workspace, filename);
    super(`Invalid legacy lesson state in ${file} (${errorClass})`);
    this.file = file;
    this.errorClass = errorClass;
  }
}

async function readObject(workspace, filename) {
  let raw;
  try { raw = await readText(filename); }
  catch { throw new LegacyLessonStateError(workspace, filename, 'Error'); }
  if (raw == null) return null;
  let value;
  try { value = JSON.parse(raw); }
  catch { throw new LegacyLessonStateError(workspace, filename, 'SyntaxError'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new LegacyLessonStateError(workspace, filename, 'TypeError');
  }
  return value;
}

export async function migrateBotLessonFiles(state, workspace, canImport) {
  if (await state.readKV(MIGRATION) != null) return;
  if (canImport && !await canImport()) return;

  // #295: Read the sources strictly. A missing file is fine, but an unreadable one
  // must leave the migration retryable. Keep the original files in place.
  const tutor = path.join(workspace, 'tutor');
  const completionFile = completionsFile(workspace);
  const [profile, progress, legacyGroupProgress, completions, dirs] = await Promise.all([
    readText(path.join(workspace, 'USER.md')),
    readObject(workspace, path.join(tutor, 'progress.json')),
    readObject(workspace, path.join(workspace, 'progress.json')),
    readObject(workspace, completionFile),
    optionalRead(() => fs.readdir(path.join(tutor, 'domains'), { withFileTypes: true })),
  ]);
  const files = [];
  for (const dir of dirs || []) {
    if (!dir.isDirectory() || !validTopicSlug(dir.name)) continue;
    for (const filename of ['learning.md', 'practice-feedback.md']) {
      const content = await readText(path.join(tutor, 'domains', dir.name, filename));
      if (content != null) files.push({ slug: dir.name, filename, content });
    }
  }
  for (const [slug, lessons] of Object.entries(completions || {})) {
    if (!validTopicSlug(slug) || !lessons || typeof lessons !== 'object' || Array.isArray(lessons)
      || Object.entries(lessons).some(([day, record]) => !/^\d+$/.test(day) || typeof record?.date !== 'string')) {
      throw new LegacyLessonStateError(workspace, completionFile, 'TypeError');
    }
  }

  // Provisioning can take place while the files are being read.
  if (canImport && !await canImport()) return;
  await state.importBotLessonState(MIGRATION, {
    profile, progress: progress ?? legacyGroupProgress, completions: completions ?? {}, files,
  });
}

function hasNewerSchedule(legacy, shared) {
  // A fresh registration should never erase a graded review. SM-2 stores the
  // next due date and interval, which together recover the day of the last update.
  if (!shared) return true;
  if (!legacy.reps || !shared.reps) return legacy.reps > shared.reps;
  const legacyDay = Date.parse(legacy.next_review) - legacy.interval * DAY_MS;
  const sharedDay = Date.parse(shared.next_review) - shared.interval * DAY_MS;
  return legacyDay > sharedDay || (legacyDay === sharedDay && legacy.reps > shared.reps);
}

async function migrateOwnerSchedule(state, workspace) {
  if (await state.readKV(SCHEDULE_MIGRATION) != null) return;
  const filename = path.join(workspace, 'tutor', 'progress.json');
  const legacy = (await readObject(workspace, filename))?.spaced_repetition;
  if (legacy != null) {
    const entries = Object.entries(legacy);
    if (typeof legacy !== 'object' || Array.isArray(legacy)
      || entries.some(([key, record]) => typeof record?.topic !== 'string' || typeof record.concept !== 'string'
        || key !== conceptKey(record.topic, record.concept) || !Number.isInteger(record.reps)
        || !Number.isFinite(record.interval) || !Number.isFinite(Date.parse(record.next_review)))) {
      throw new LegacyLessonStateError(workspace, filename, 'TypeError');
    }
    await state.updateProgress((progress) => {
      const records = (progress.spaced_repetition ??= {});
      for (const [key, record] of entries) {
        const shared = records[key];
        // Keep the shared attempt IDs used to deduplicate lesson retries.
        if (hasNewerSchedule(record, shared)) records[key] = { ...shared, ...record };
      }
    });
  }
  // A retry after a failed marker write can replay the merge without changing
  // a matching or newer shared schedule.
  await state.insertKV(SCHEDULE_MIGRATION, '1');
}

async function mergeOwnerProgress(state, workspace) {
  if ((await state.readProgress()).bot_progress_merged) return;
  const legacy = await readObject(workspace, path.join(workspace, 'tutor', 'progress.json'));
  if (!legacy) return;
  const historyKey = ({ topic, lesson, date }) => JSON.stringify([topic, lesson, date]);
  await state.updateProgress((progress) => {
    // #295: The first importer preserved an existing SQLite row wholesale. Merge
    // legacy completions into its history once, including on installs already imported.
    if (progress.bot_progress_merged) return;
    progress.active_topics = [...new Set([...(legacy.active_topics ?? []), ...(progress.active_topics ?? [])])];
    const entries = new Map();
    for (const entry of [...(legacy.history ?? []), ...(progress.history ?? [])]) {
      if (entry) entries.set(historyKey(entry), entry);
    }
    progress.history = [...entries.values()].sort((a, b) =>
      String(a.at ?? a.date).localeCompare(String(b.at ?? b.date)));
    if (legacy.schedule) progress.schedule = { ...legacy.schedule, ...progress.schedule };
    progress.bot_progress_merged = true;
  });
}

async function migrateOwnerReviewCards(state, chatId) {
  if ((await state.readProgress()).bot_review_cards_imported) return;
  const legacy = (await readObject(PATHS.workspace, PATHS.progress))?.review_cards;
  const ownerCards = (Array.isArray(legacy) ? legacy : []).filter((card) => card?.chatId === chatId);
  await state.updateProgress((progress) => {
    // Store the marker with the cards so a retry cannot reintroduce an answered card.
    if (progress.bot_review_cards_imported) return;
    const shared = progress.shared_review_cards ?? [];
    const ids = new Set(shared.map(({ id }) => id));
    progress.shared_review_cards = [...ownerCards.filter(({ id }) => !ids.has(id)), ...shared];
    progress.bot_review_cards_imported = true;
  });
}

export function sharedRoot() {
  // #295: Older shared content can carry the installation owner's completion fields.
  getState ??= createStateGetter({ root: PATHS.root, domains: PATHS.domains, sharedDomains: true });
  return getState();
}

export async function getTelegramStudentState(chatId) {
  if (!sharedPrivateChatAllowed(chatId)) return null;
  return telegramStudentState(chatId);
}

async function telegramStudentState(chatId) {
  const userId = `telegram-${chatId}`;
  const root = await sharedRoot();
  // #295: A deployment may have provisioned this id before it was reserved.
  return await findStudent(root, userId) ? null : root.forStudent(userId);
}

export async function getSharedLessonState(chatId, { group = false } = {}) {
  if (!usesSharedLessons(chatId)) throw new Error('Shared lessons require a private Telegram user');
  const scoped = group || isScopedLessonChat(chatId);
  const state = group ? await getTelegramStudentState(chatId)
    : scoped ? await telegramStudentState(chatId) : await sharedRoot();
  if (!state) throw new Error('Telegram student is unavailable');
  // #295: Only the configured private chat can claim the legacy unnamed profile.
  const workspace = scoped ? path.join(PATHS.workspace, 'students', String(chatId)) : PATHS.workspace;
  // The imports run once, so the owner's wait for that lesson's results.
  if (!scoped && await legacyLessonInFlight(chatId)) return state;
  const root = await sharedRoot();
  // A registered numeric id belongs to the web student, even with a free Telegram id.
  await migrateBotLessonFiles(state, workspace, scoped ? async () => !await findStudent(root, String(chatId)) : undefined);
  if (!scoped) {
    await mergeOwnerProgress(state, workspace);
    await migrateOwnerSchedule(state, workspace);
    // Owner onboarding still saves USER.md. Recover an earlier import of the blank
    // template without replacing a profile that the web has already filled in.
    const stored = await state.readKV('user_profile');
    if (!hasProfileContent(stored)) {
      const profile = await readText(path.join(workspace, 'USER.md'));
      if (hasProfileContent(profile)) {
        if (stored == null) await state.insertKV('user_profile', profile);
        else await state.writeUser(profile, { ifCurrent: stored });
      }
    }
  }
  return state;
}
