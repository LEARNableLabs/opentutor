/**
 * The registry of students on this instance (#80).
 *
 * Kept as a single kv entry on the *unnamed* store rather than in a table,
 * because kv is the one durable thing all three backends share. The filesystem
 * is not: on Vercel it is ephemeral, so a registry under workspace/ would be
 * gone by the next request. A `students` table exists in Postgres and SQLite,
 * but adding a third implementation of list/create/delete to satisfy an
 * interface only the admin routes use is more code than this is worth.
 *
 * ponytail: read-modify-write on one row, so two admins provisioning at the
 * same instant can lose one entry. Move to the `students` table if provisioning
 * ever stops being one person clicking a button.
 */

import fs from 'fs';
import { accountKey, decodeAccount, listAccounts } from './accounts.js';
import { revokeStudentToken } from './student-auth.js';
import { assertUserId, workspaceDir } from './progress.js';
import { RequestError } from './errors.js';

const REGISTRY_KEY = 'students';

async function read(store) {
  const raw = await store.readKV(REGISTRY_KEY);
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function write(store, students) {
  // SupabaseStore stores jsonb and hands back objects; the others round-trip
  // strings. Writing a string is read back correctly by all three.
  await store.writeKV(REGISTRY_KEY, JSON.stringify(students));
}

/** Everyone provisioned on this instance, oldest first. */
export async function listStudents(store) {
  return [...await read(store), ...await listAccounts(store)];
}

/** One student, or null. */
export async function findStudent(store, userId) {
  const id = assertUserId(userId);
  if (id.startsWith('obs-')) return null; // #300: observers never enter the student registry.
  if (id.startsWith('acct-')) {
    const account = decodeAccount(await store.readKV(accountKey(id)));
    return account?.id === id ? account : null;
  }
  return (await read(store)).find((s) => s.id === id) || null;
}

/**
 * Register a new student. Their state is created lazily on first use — this
 * only records that they exist, and refuses to overwrite someone who already
 * does, so a repeated POST cannot silently wipe an active learner.
 */
export async function provisionStudent(store, userId, meta = {}) {
  const id = assertUserId(userId);
  if(id.startsWith('acct-')) throw new RequestError('Invalid student id: acct- is reserved for accounts');
  if (id.startsWith('obs-')) throw new RequestError('Invalid student id: obs- is reserved for observers');
  if (id.startsWith('telegram-')) throw new RequestError('Invalid student id: telegram- is reserved for Telegram (#295)');
  const students = await read(store);

  if (students.some((s) => s.id === id)) {
    throw new RequestError(`Student ${id} already exists`, 409);
  }

  const student = {
    id,
    name: meta.name || id,
    status: 'active',
    provisioned_at: new Date().toISOString(),
  };
  students.push(student);
  // #299: The operator can provision a previously removed legacy id again.
  await store.deleteKV(`learning_events_disabled:${id}`);
  await write(store, students);
  return student;
}

/**
 * Remove a student and everything they wrote.
 *
 * Their rows are keyed by id and their workspace is a directory named after it,
 * so both go. The id is validated first: it is about to be handed to a recursive
 * delete, which is the last place to discover it contains `..`.
 */
export async function decommissionStudent(store, userId) {
  const id = assertUserId(userId);
  const account = id.startsWith('acct-') ? await findStudent(store, id) : null;
  const students = await read(store);

  const remaining = students.filter((s) => s.id !== id);
  if (!account && remaining.length === students.length) {
    throw new RequestError(`Student ${id} not found`, 404);
  }

  // Revoke first. A failed cleanup must never leave the old credential usable.
  // The tombstone keeps the account out, not who it was: its name may be their email (#160).
  if (account) await store.writeKV(accountKey(id), JSON.stringify({ id, status: 'disabled' }));
  await revokeStudentToken(store, id);
  const theirs = store.forStudent(id);
  try {
    if (theirs.deleteAllStudentState) await theirs.deleteAllStudentState();
  } finally {
    theirs.close?.();
  }
  // File backends keep completions, logs and file KV in this directory.
  if (!store.supabase) {
    const dir = workspaceDir(store.dataDir || store.root, id);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if(!account)await write(store, remaining);

  return { id, status: 'decommissioned' };
}
