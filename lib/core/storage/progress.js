/**
 * Per-student lesson completion.
 *
 * `skills/tutor/domains/<slug>/curriculum.json` is git-tracked *content* — the
 * lesson sequence everyone shares. Which lessons a particular student has
 * finished is *runtime state*, and lives here instead, so delivering a lesson
 * never dirties the repo (and two students can share an instance).
 *
 * Readers still see `lesson.status` / `lesson.engagement` on the curriculum
 * object: those fields are overlaid at read time by `applyCompletions`.
 *
 * Shape on disk: { "<course key>": { "<day>": { date, engagement } } }
 *
 * #336: a lesson number means something only within one revision of a course.
 * A curriculum's optional `revision` names that revision; without one it is
 * revision "1". Completions are kept under a course key: the slug for revision
 * "1", so every completion saved before revisions existed keeps its meaning, and
 * `<slug>@<revision>` for any other. A slug never holds "@" (isTopicSlug), so
 * the two can't collide. A rebuilt course starts clean, the old revision's
 * completions stay where they are, and progress carries over only through the
 * curriculum's explicit `carryover` map.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { RequestError } from '../errors.js';

// Templates ship with the code, not with the workspace: OPENTUTOR_DATA_DIR can put
// the workspace anywhere, but the templates are always beside the package.
const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'workspace', 'templates');

const RUNTIME_FIELDS = ['delivered', 'engagement', 'carriedFrom'];

export const FIRST_REVISION = '1';
const REVISION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;

/** A curriculum's revision as a string: "1" when it names none (#336). */
export function revisionOf(value) {
  if (value == null || value === '') return FIRST_REVISION;
  const revision = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof revision !== 'string' || !REVISION.test(revision)) {
    throw new Error(`Invalid curriculum revision: ${JSON.stringify(value)} (letters, digits, '.', '_' and '-', max 32)`);
  }
  return revision;
}

export const curriculumRevision = (curriculum) => revisionOf(curriculum?.revision);

/** A key completionKey can write: a slug, or `<slug>@<revision>` for a revision other than "1". */
export function isCourseKey(key) {
  if (typeof key !== 'string') return false;
  const [slug, revision, ...rest] = key.split('@');
  if (rest.length || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(slug)) return false;
  if (revision === undefined) return true;
  try { return revisionOf(revision) === revision && revision !== FIRST_REVISION; } catch { return false; }
}

/** Where one revision of a course keeps its completions: the slug itself for revision "1". */
export function completionKey(slug, revision = FIRST_REVISION) {
  const r = revisionOf(revision);
  return r === FIRST_REVISION ? slug : `${slug}@${r}`;
}

/**
 * What counts for this curriculum out of per-revision records keyed by lesson number: its own
 * revision's, then any the curriculum's `carryover` maps from an earlier revision onto an
 * unchanged lesson. `carryover` is `{ from: "<revision>", lessons: { "<old day>": <new day> } }`;
 * nothing else carries. `lookup(revision)` returns a `{ "<day>": record }` map or nothing.
 * Completions use it (completionsFor), and so do learning.md's concept scores.
 */
export function recordsForRevision(lookup, curriculum) {
  return selectRecords(lookup, curriculum).records;
}

/**
 * recordsForRevision's choice, with where each carried record came from: `sources` maps a new
 * lesson number to the `{ revision, day }` whose record it took, so provenance is the record chosen.
 */
export function selectRecords(lookup, curriculum) {
  const own = lookup(curriculumRevision(curriculum)) || {};
  const records = { ...own };
  const sources = new Map();
  for (const { from, oldDay, day } of carriedLessons(curriculum)) {
    const earlier = lookup(from) || {};
    const record = Object.hasOwn(earlier, oldDay) ? earlier[oldDay] : null;
    if (record && !Object.hasOwn(records, day)) {
      records[day] = record;
      sources.set(day, { revision: from, day: Number(oldDay) });
    }
  }
  return { records, sources };
}

/**
 * Every lesson a curriculum's `carryover` maps, in order: `{ from, oldDay, day }`. `carryover` is
 * one `{ from, lessons }` or a list of them, earliest listed first to win. It names the revision a
 * lesson was completed in: a carryover is not followed through the revisions in between, whose
 * own curricula are gone, so a lesson kept across two rebuilds is listed from where it was done.
 */
export function carriedLessons(curriculum) {
  const own = curriculumRevision(curriculum);
  const sources = Array.isArray(curriculum?.carryover) ? curriculum.carryover : [curriculum?.carryover];
  const out = [];
  for (const carry of sources) {
    if (!carry || typeof carry !== 'object' || !carry.lessons || typeof carry.lessons !== 'object') continue;
    const from = revisionOf(carry.from);
    if (from === own) continue;
    for (const [oldDay, newDay] of Object.entries(carry.lessons)) out.push({ from, oldDay: String(oldDay), day: String(newDay) });
  }
  return out;
}

/** The completions that count for this curriculum (#336). `lookup(key)` takes a course key. */
export function completionsFor(lookup, slug, curriculum) {
  const { records, sources } = selectRecords((revision) => lookup(completionKey(slug, revision)), curriculum);
  // A completion the carryover brought says where it was earned, `{ revision, day }`: it was
  // finished before any lesson of this revision, which is how the student model orders evidence.
  // A record that was itself carried into its source keeps that source's mark.
  for (const [day, carriedFrom] of sources) {
    if (!records[day].carriedFrom) records[day] = { ...records[day], carriedFrom };
  }
  return records;
}

/**
 * Overlay a student's completions onto a curriculum, by its revision (#336).
 * `completions` is every course key's map (or a lookup function). Mutates and returns it.
 */
export function overlayProgress(curriculum, slug, completions) {
  if (!curriculum) return curriculum;
  const lookup = typeof completions === 'function' ? completions
    : (key) => (completions && Object.hasOwn(completions, key) ? completions[key] : undefined);
  return applyCompletions(curriculum, completionsFor(lookup, slug, curriculum));
}

/**
 * Domain files the tutor writes while teaching. They describe one student, not
 * the shared curriculum, so they live beside the other runtime state instead of
 * in the tracked `skills/tutor/domains/` tree.
 */
const RUNTIME_DOMAIN_FILES = new Set(['learning.md', 'practice-feedback.md']);

/**
 * A student id becomes a directory name and a database key, so it is a trust
 * boundary: a provisioning API takes it from a request. Anything outside this
 * alphabet could escape the workspace with `..` or collide across separators.
 */
/**
 * A bulk kv delete must name its rows. The pattern is `prefix%` under LIKE, so an
 * empty or short prefix, or one holding a wildcard (`%`, `_`, and `*`, which
 * PostgREST reads as `%`) or an escape (`\`), could reach every row of a
 * namespace, and the root one holds the owner's progress and the account registry.
 */
export function assertKvPrefix(prefix) {
  if (typeof prefix !== 'string' || prefix.length < 8 || /[%_*\\]/.test(prefix)) {
    throw new Error(`Refusing a broad kv delete: ${JSON.stringify(prefix)}`);
  }
  return prefix;
}

export function assertUserId(userId) {
  // Only strings and numbers. String(['alice']) is 'alice', so an array would
  // otherwise pass the character class and fail much later, at the db driver.
  // Booleans would become the students 'true' and 'false'.
  const raw = typeof userId === 'string' || typeof userId === 'number' ? String(userId) : '';

  // Lowercased, not just checked. 'Alice' and 'alice' are two rows in Postgres
  // but one directory on macOS and Windows, so the pair would share
  // completions and memory while disagreeing about the profile. Callers get
  // the canonical form back and must use *that*, never their own input.
  const id = raw.toLowerCase();

  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
    throw new RequestError(`Invalid student id: ${JSON.stringify(userId)} (letters, digits, - and _, max 64)`);
  }
  return id;
}

/**
 * Where a student's workspace lives.
 *
 * Not naming a student (null/undefined) is the original single-user layout.
 * Naming an *empty* one is a bug in the caller — a provisioning API that read a
 * blank id from a request would otherwise be handed the shared install's state
 * instead of an error — so everything else must be a valid id.
 */
export function workspaceDir(rootDir, userId) {
  return userId == null
    ? path.join(rootDir, 'workspace')
    : path.join(rootDir, 'workspace', 'students', assertUserId(userId));
}

export function domainFilePath(domainsDir, workspaceDir, slug, filename) {
  return RUNTIME_DOMAIN_FILES.has(filename)
    ? path.join(workspaceDir, 'tutor', 'domains', slug, filename)
    : path.join(domainsDir, slug, filename);
}

const today = () => new Date().toISOString().split('T')[0];
const asLabel = (engagement) => (typeof engagement === 'string' && engagement ? engagement : 'delivered');

/** Where a workspace keeps its completion state. */
/**
 * Seed a runtime file from its shipped template, once.
 *
 * USER.md and tutor/progress.json are written while the tutor runs, so they
 * cannot also be tracked files — a student's real profile would land in
 * `git status`, and in the published package. The templates ship under
 * workspace/templates/ and are copied into place the first time they're needed.
 */
export function seedFromTemplate(workspaceDir, relativePath, templateName) {
  const target = path.join(workspaceDir, relativePath);
  if (fs.existsSync(target)) return target;

  const template = path.join(TEMPLATE_DIR, templateName);
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(template, target, fs.constants.COPYFILE_EXCL);
  } catch {
    // Template missing, or another process won the race — either way the
    // caller's own "missing file" fallback handles it.
  }
  return target;
}

export function completionsFile(workspaceDir) {
  return path.join(workspaceDir, 'tutor', 'completions.json');
}

export function readCompletions(file) {
  // A valid slug like "constructor" must only match a saved topic (#320).
  const topics = Object.create(null);
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return data && typeof data === 'object' ? Object.assign(topics, data) : topics;
  } catch {
    return topics;
  }
}

function writeCompletions(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function mergeCompletions(file, imported) {
  if (!Object.keys(imported).length) return;
  let existing;
  try { existing = JSON.parse(fs.readFileSync(file, 'utf-8')); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  const merged = Object.assign(Object.create(null), existing);
  let changed = false;
  for (const [slug, lessons] of Object.entries(imported)) {
    for (const [day, completion] of Object.entries(lessons)) {
      const topic = merged[slug] ??= {};
      if (Object.hasOwn(topic, day)) continue;
      topic[day] = completion;
      changed = true;
    }
  }
  if (changed) writeCompletions(file, merged);
}

export function recordCompletion(file, slug, day, engagement, revision = FIRST_REVISION) {
  const all = readCompletions(file);
  const key = completionKey(slug, revision);
  const topic = all[key] || (all[key] = {});
  topic[String(day)] = { date: today(), engagement: asLabel(engagement) };
  writeCompletions(file, all);
}

/** Overlay completion state onto a freshly-read curriculum. Mutates and returns it. */
export function applyCompletions(curriculum, completions = {}) {
  for (const lesson of curriculum?.lessons || []) {
    const record = completions[String(lesson.day || lesson.lesson)];
    if (!record) continue;
    lesson.status = 'completed';
    lesson.delivered = record.date;
    if (record.engagement) lesson.engagement = record.engagement;
    if (record.carriedFrom) lesson.carriedFrom = record.carriedFrom; // #336
  }
  return curriculum;
}

/** How far along a curriculum with its completions overlaid is: what GET /api/topics shows for it. */
export function topicProgress(curriculum) {
  const total = curriculum.lessons.length;
  const completed = curriculum.lessons.filter((l) => l.status === 'completed').length;
  const current = curriculum.lessons.find((l) => l.status === 'pending');
  return {
    topic: curriculum.topic, total, completed,
    percent: Math.round((completed / total) * 100), current,
    level: curriculum.level ?? null, // #251
    revision: curriculumRevision(curriculum), // #336: which revision `completed` counts
    prerequisites: Array.isArray(curriculum.prerequisites) ? curriculum.prerequisites : [],
  };
}

/**
 * Older curricula carry completion baked into the content file. Lift it out so a
 * student's existing progress survives the move, then the content can be cleaned.
 * Returns null when there is nothing to migrate.
 */
export function migrateCompletionsFromContent(file, slug, curriculum) {
  const existing = readCompletions(file);
  // Content that still carries completion predates revisions, but a revised course is
  // keyed by its revision, so the lifted lessons are filed where its overlay reads them.
  const key = completionKey(slug, curriculumRevision(curriculum));
  if (existing[key]) return null;

  const lifted = {};
  for (const lesson of curriculum?.lessons || []) {
    if (lesson.status !== 'completed') continue;
    lifted[String(lesson.day || lesson.lesson)] = {
      date: lesson.delivered || today(),
      engagement: asLabel(lesson.engagement),
    };
  }
  if (!Object.keys(lifted).length) return null;

  existing[key] = lifted;
  writeCompletions(file, existing);
  return lifted;
}

/** A copy of the curriculum with runtime state removed, for writing back to content. */
export function withoutRuntimeFields(curriculum) {
  const copy = structuredClone(curriculum);
  for (const lesson of copy?.lessons || []) {
    lesson.status = 'pending';
    for (const field of RUNTIME_FIELDS) delete lesson[field];
  }
  return copy;
}

/**
 * Just the shipped curriculum content, no completion overlay.
 *
 * SupabaseStore needs the two halves separately: content comes off the
 * read-only package directory, completion comes out of Postgres (#117).
 */
export function readCurriculumContent(domainsDir, slug) {
  try {
    return JSON.parse(fs.readFileSync(path.join(domainsDir, slug, 'curriculum.json'), 'utf-8'));
  } catch {
    return null;
  }
}

/** Read content from disk, migrate any baked-in completion, and overlay. */
export function readCurriculumWithProgress(domainsDir, workspaceDir, slug, { migrate = true, ignoreContentProgress = false } = {}) {
  let curriculum = readCurriculumContent(domainsDir, slug);
  if (!curriculum) return null;
  const file = completionsFile(workspaceDir);
  // #252: chat reads legacy grades in place, leaving migration to lesson and progress routes.
  if (ignoreContentProgress) curriculum = withoutRuntimeFields(curriculum);
  else if (migrate) migrateCompletionsFromContent(file, slug, curriculum);
  return overlayProgress(curriculum, slug, readCompletions(file));
}
