import fs from 'node:fs/promises';
import path from 'node:path';
import { createStateGetter } from '../../api/_lib/init.js';
import { hasProfileContent } from '../../lib/core/onboarding-profile.js';
import { completionsFile } from '../../lib/core/progress.js';
import { findStudent } from '../../lib/core/students.js';
import { PATHS, TELEGRAM } from './config.js';

let getState;
const MIGRATION = 'bot_lesson_files_v1';
export const validTopicSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(slug);

export const usesSharedLessons = (chatId) => ['1', 'true'].includes(process.env.BOT_SHARED_LESSONS)
  && Number.isSafeInteger(chatId) && chatId > 0;
export const isScopedLessonChat = (chatId) => usesSharedLessons(chatId) && chatId !== TELEGRAM?.chatId;

async function optionalRead(read) {
  try { return await read(); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

function readText(filename) {
  return optionalRead(() => fs.readFile(filename, 'utf8'));
}

async function readObject(filename) {
  const raw = await readText(filename);
  if (raw == null) return null;
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid legacy lesson state');
  return value;
}

export async function migrateBotLessonFiles(state, workspace, canImport) {
  if (await state.readKV(MIGRATION) != null) return;
  if (canImport && !await canImport()) return;

  // #295: Read the sources strictly. A missing file is fine, but an unreadable one
  // must leave the migration retryable. Keep the original files in place.
  const tutor = path.join(workspace, 'tutor');
  const [profile, progress, legacyGroupProgress, completions, dirs] = await Promise.all([
    readText(path.join(workspace, 'USER.md')),
    readObject(path.join(tutor, 'progress.json')),
    readObject(path.join(workspace, 'progress.json')),
    readObject(completionsFile(workspace)),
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
      throw new Error('Invalid legacy completion state');
    }
  }

  // Provisioning can take place while the files are being read.
  if (canImport && !await canImport()) return;
  await state.importBotLessonState(MIGRATION, {
    profile, progress: progress ?? legacyGroupProgress, completions: completions ?? {}, files,
  });
}

export async function getSharedLessonState(chatId) {
  if (!usesSharedLessons(chatId)) throw new Error('Shared lessons require a private Telegram user');
  // #295: Older shared content can carry the installation owner's completion fields.
  getState ??= createStateGetter({ root: PATHS.root, domains: PATHS.domains, sharedDomains: true });
  const scoped = isScopedLessonChat(chatId);
  const userId = scoped ? `telegram-${chatId}` : null;
  const root = await getState();
  if (scoped && await findStudent(root, userId)) {
    // #295: A deployment may have already provisioned this id before it was reserved.
    throw new Error('Telegram student id is already provisioned');
  }
  const state = scoped ? root.forStudent(userId) : root;
  // #295: Only the configured private chat can claim the legacy unnamed profile.
  const workspace = scoped ? path.join(PATHS.workspace, 'students', String(chatId)) : PATHS.workspace;
  // A registered numeric id belongs to the web student, even with a free Telegram id.
  await migrateBotLessonFiles(state, workspace, scoped ? async () => !await findStudent(root, String(chatId)) : undefined);
  if (!scoped) {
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
