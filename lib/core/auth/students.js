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
import { randomUUID } from 'node:crypto';
import { accountKey, decodeAccount, listAccounts } from '../accounts.js';
import { revokeStudentToken } from '../student-auth.js';
import { assertUserId, workspaceDir } from '../progress.js';
import { RequestError } from '../errors.js';

const REGISTRY_KEY = 'students';
// The unnamed store's review-reminder row, PUSH_INDEX in pedagogy/review-reminders.js (#593).
const REMINDER_ROW = 'push_sub:';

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
export async function listStudents(store, options) {
  return [...await read(store), ...await listAccounts(store, options)];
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
  // #593: a reminder opt-in still in flight when this id was removed may have saved after
  // the wipe. The new student starts without it.
  await store.deleteKV(REMINDER_ROW + id);
  const theirs = store.forStudent(id);
  try {
    await theirs.deleteKV('push_subscription');
  } finally {
    theirs.close?.();
  }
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
export async function decommissionStudent(store, userId, { selfDelete = false } = {}) {
  const id = assertUserId(userId);
  const key = accountKey(id);
  const raw = id.startsWith('acct-') ? await store.readKV(key) : null;
  const record = decodeAccount(raw);
  const account = record?.id === id ? record : null;
  const students = await read(store);

  const remaining = students.filter((s) => s.id !== id);
  if (!account && remaining.length === students.length) {
    throw new RequestError(`Student ${id} not found`, 404);
  }

  if (account) {
    // Keep names out of tombstones because a name may be an email (#160).
    const tombstone = { id, status: 'disabled' };
    // A disabled record with no wipe marker predates it and may be an owner's deletion:
    // cleaning it up must not make it re-enableable.
    const legacyRemoval = account.status === 'disabled' && !account.wipe;
    if (selfDelete || account.selfDeleted || legacyRemoval) tombstone.selfDeleted = true;
    const pending = JSON.stringify({ ...tombstone, wipe: 'pending', wipeId: randomUUID() });
    const conflict = new RequestError('Account decommissioning changed. Refresh and try again.', 409);
    if (!await store.compareAndSetKV(key, raw, pending)) throw conflict;

    // A retry may replace an interrupted claim. The store checks ownership
    // under the same lock that protects the wipe and the completion marker.
    // The review-reminder row (#593) is deleted there too, so a displaced claim
    // can't delete the row of a re-enabled account that subscribed again.
    let completed;
    try {
      completed = await store.finishAccountWipe(id, pending, JSON.stringify({ ...tombstone, wipe: 'complete' }));
    } catch (err) {
      await store.compareAndSetKV(key, pending, JSON.stringify({ ...tombstone, wipe: 'failed' }));
      throw err;
    }
    if (!completed) throw conflict;
    return { id, status: 'decommissioned' };
  }

  await revokeStudentToken(store, id);
  await store.deleteKV(REMINDER_ROW + id); // signed out for good first, so nothing can resave it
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
  await write(store, remaining);
  return { id, status: 'decommissioned' };
}

export async function reenableAccount(store, userId) {
  const id = assertUserId(userId);
  if (!id.startsWith('acct-')) throw new RequestError('Only signed-up accounts can be re-enabled');
  const key = accountKey(id);
  let raw = await store.readKV(key);
  let account = decodeAccount(raw);
  if (account?.id !== id) throw new RequestError(`Account ${id} not found`, 404);
  if (account.status !== 'disabled') throw new RequestError('Account is not disabled', 409);
  if (account.selfDeleted) throw new RequestError('This account was deleted by its owner', 409);
  if (account.wipe === 'pending') throw new RequestError('Account decommissioning is in progress', 409);
  if (account.wipe === 'failed') throw new RequestError('Retry decommissioning before re-enabling this account', 409);

  // #131: A tombstone from before the wipe marker cannot be told apart: an owner's deletion
  // looked exactly like an admin's removal. Re-enabling it could undo a permanent deletion.
  if (!account.wipe) throw new RequestError('This older removal has no record of who requested it, so it cannot be re-enabled', 409);
  if (account?.id !== id || account.status !== 'disabled' || account.selfDeleted || account.wipe !== 'complete') {
    throw new RequestError('Account status changed. Refresh and try again.', 409);
  }

  // #131: A new generation invalidates in-flight writes and earlier parent consent.
  const active = {
    id, status: 'active', provisioned_at: new Date().toISOString(), workspace_generation: randomUUID(),
  };
  if (!await store.compareAndSetKV(key, raw, JSON.stringify(active))) {
    throw new RequestError('Account status changed. Refresh and try again.', 409);
  }
  console.info('[admin/students] re-enabled account', id);
  return { id, status: active.status };
}
