/**
 * Review reminders by Web Push (#593). A student opts in from the learn page; once a day a
 * cron job sends each subscriber one notification when concepts are due for review.
 *
 * The subscription lives in the student's own store, so an account wipe removes it. The
 * unnamed store keeps only an index row, `push_sub:<id>`, which is all the daily job writes:
 * it never writes to a student's store.
 */
import { createHash } from 'node:crypto';
import { dueConcepts } from './spaced-repetition.js';
import { findStudent } from '../auth/students.js';
import { assertUserId } from '../storage/progress.js';

export const PUSH_INDEX = 'push_sub:';
const SUBSCRIPTION = 'push_subscription';
const OWNER = '@owner'; // the single-user install, which has no student id

// A subscription's endpoint is where the server will POST. Only the browsers' push services
// are accepted, so a forged subscription can't point the server at any other host.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/,
];

/** VAPID keys from the environment, or null when push isn't configured. */
export function pushConfig(env = process.env) {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env.VAPID_SUBJECT?.trim() || 'mailto:noreply@opentutor.invalid' };
}

/** The checked subscription, or null when it isn't one a browser's push service issued. */
export function validSubscription(value) {
  if (!value || typeof value !== 'object') return null;
  const { endpoint, keys } = value;
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  if (!PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  const key = (k) => typeof k === 'string' && /^[A-Za-z0-9_-]{16,128}={0,2}$/.test(k);
  if (!key(keys?.p256dh) || !key(keys?.auth)) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

function validTimeZone(value) {
  if (typeof value !== 'string' || value.length > 64) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return value; } catch { return null; }
}

const indexKey = (userId) => PUSH_INDEX + (userId == null ? OWNER : assertUserId(userId));
const parse = (raw) => {
  if (raw == null) return null;
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return null; }
};
// Which subscription an index row speaks for, without keeping the endpoint in the shared store.
const subscriptionId = (subscription) => createHash('sha256').update(subscription.endpoint).digest('base64url').slice(0, 22);

/**
 * Change an index row with compare-and-set, so a save, a turn-off and the daily job never
 * overwrite each other. `change` gets the row (or null) and returns the new one, or null to
 * leave it as it is.
 */
async function updateIndex(root, key, change) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = await root.readKV(key);
    const next = change(parse(raw));
    if (next == null) return;
    if (await root.compareAndSetKV(key, raw ?? null, JSON.stringify(next))) return;
  }
  throw new Error('The reminder index kept changing. Please try again.');
}

/**
 * Delete the index row of a student who is gone or disabled, if it still reads `raw`. A row that
 * is merely turned off is never deleted (#593). The stores have no conditional delete, and a
 * disabled account can be re-enabled and subscribe while this runs, so after the delete the
 * student is checked again: one who is active with a saved subscription gets the row back, with
 * its last day. A subscription saved after that check writes its own row.
 */
async function dropRow(root, key, raw, userId, getState) {
  if (await root.readKV(key) !== raw) return false;
  await root.deleteKV(key);
  const student = await findStudent(root, userId);
  if (!student || student.status === 'disabled') return true;
  const saved = parse(await (await getState(userId)).readKV(SUBSCRIPTION));
  if (!saved?.subscription) return true;
  const { last } = parse(raw) || {};
  await updateIndex(root, key, (row) => (row ? null : { ...(last && { last }), sub: subscriptionId(saved.subscription) }));
  return false;
}

/**
 * GET, POST and DELETE /api/user?push. `state` is the student's store and `root` the unnamed
 * one (the same store for the single-user install). A student has one reminder subscription:
 * saving one from another browser replaces it.
 *
 * The index row is `{ sub, last, gone }`: the subscription it speaks for (none once turned off),
 * the day the last reminder went out (kept through off and on, so the daily limit holds), and
 * the subscription the push service retired, if it did. The row stays until the account goes.
 */
export async function pushRequest({ state, root, userId }, { method, body, env = process.env } = {}) {
  const config = pushConfig(env);
  const key = indexKey(userId);
  if (method === 'GET') {
    const saved = parse(await state.readKV(SUBSCRIPTION));
    const row = parse(await root.readKV(key));
    const retired = !!saved?.subscription && row?.gone === subscriptionId(saved.subscription);
    return {
      status: 200,
      body: {
        configured: !!config, publicKey: config?.publicKey ?? null,
        subscribed: !!saved?.subscription && !retired, retired,
        // The browser holding it, so another browser's switch doesn't show as on.
        endpoint: saved?.subscription && !retired ? saved.subscription.endpoint : null,
      },
    };
  }
  if (method === 'DELETE') {
    await state.deleteKV(SUBSCRIPTION);
    // Only the day of the last reminder stays, so turning off and on can't send twice that day.
    await updateIndex(root, key, (row) => (row?.last ? { last: row.last } : row ? {} : null));
    return { status: 200, body: { subscribed: false } };
  }
  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };
  if (!config) return { status: 503, body: { error: 'Review reminders are not set up on this server.' } };
  const subscription = validSubscription(body?.subscription);
  if (!subscription) return { status: 400, body: { error: 'That is not a browser push subscription.' } };
  const timeZone = validTimeZone(body?.timeZone);
  await state.writeKV(SUBSCRIPTION, JSON.stringify({ subscription, ...(timeZone && { timeZone }) }));
  const sub = subscriptionId(subscription);
  await updateIndex(root, key, (row) => ({ ...(row?.last && { last: row.last }), sub }));
  return { status: 200, body: { subscribed: true } };
}

/** Today's date in a time zone, as the schedule's YYYY-MM-DD labels write it. */
function localDay(now, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function localHour(now, timeZone) {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  } catch {
    return now.getUTCHours();
  }
}

function reminderText(due) {
  const topics = [...new Set(due.map((r) => r.topic))];
  const first = due[0].concept;
  const body = due.length === 1
    ? `“${first}” is ready for a quick review.`
    : `${due.length} ideas are ready for a quick review, starting with “${first}”.`;
  return { title: 'Time for a quick review', body, url: topics.length === 1 ? `/learn.html?topic=${encodeURIComponent(topics[0])}` : '/learn.html' };
}

/**
 * Send today's reminders. With `fromHour`, a student is reminded only from that hour of their
 * own day, for a job that runs hourly; the daily Vercel cron sends whenever it runs.
 * `send(subscription, payload)` delivers one push and throws an error with `statusCode` 404 or
 * 410 when the browser has dropped the subscription.
 *
 * Up to `concurrency` students are handled at once, so a few push services that stop answering
 * hold up only their own slots. With `budgetMs`, no student is started after that much time; the
 * rest are `deferred` to the next run. The starting row moves each day, so the same slow rows
 * don't always come first.
 */
export async function sendDueReminders({ root, getState, send, now = new Date(), fromHour, concurrency = 8, budgetMs = Infinity, clock = Date.now }) {
  const result = { checked: 0, sent: 0, retired: 0, removed: 0, failed: 0, deferred: 0 };
  const rows = await root.listKV(PUSH_INDEX);
  const start = rows.length ? Math.floor(now.getTime() / 86_400_000) % rows.length : 0;
  const order = [...rows.slice(start), ...rows.slice(0, start)];
  const stopAt = clock() + budgetMs;
  let next = 0;
  const worker = async () => {
    while (next < order.length && clock() < stopAt) await remindOne(order[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), order.length) }, worker));
  result.deferred = order.length - next;
  return result;

  async function remindOne({ key, value: raw }) {
    result.checked++;
    const id = key.slice(PUSH_INDEX.length);
    try {
      const userId = id === OWNER ? null : id;
      const row = parse(raw) || {};
      if (userId != null) {
        const student = await findStudent(root, userId);
        if (!student || student.status === 'disabled') {
          if (await dropRow(root, key, raw, userId, getState)) result.removed++;
          return;
        }
      }
      const state = userId == null ? root : await getState(userId);
      const saved = parse(await state.readKV(SUBSCRIPTION));
      // Turned off: nothing to send, and the row stays (see dropRow). The student's store decides,
      // not the row: when turning off in one browser overlaps turning on in another, the row can
      // lose the new subscription's id, and the claim below writes it back.
      if (!saved?.subscription) return;
      const sub = subscriptionId(saved.subscription);
      if (row.gone === sub) return; // retired by its push service; a new subscription replaces it
      const today = localDay(now, saved.timeZone);
      if (row.last === today) return;
      // A job that runs every hour waits for the student's morning.
      if (fromHour != null && localHour(now, saved.timeZone) < fromHour) return;
      const progress = await state.readProgress();
      const due = dueConcepts(progress?.spaced_repetition ?? undefined, { limit: 20, now, timeZone: saved.timeZone });
      if (!due.length) return;
      // Claim the day before sending: of two overlapping runs, only one gets past this.
      const claimed = JSON.stringify({ ...row, sub, last: today });
      if (!await root.compareAndSetKV(key, raw, claimed)) return;
      try {
        await send(saved.subscription, JSON.stringify(reminderText(due)));
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          // Retire this subscription only; one saved meanwhile has another id and stays active.
          await root.compareAndSetKV(key, claimed, JSON.stringify({ ...row, sub, gone: sub }));
          result.retired++;
          return;
        }
        await root.compareAndSetKV(key, claimed, raw); // not sent: the next run tries again
        throw err;
      }
      result.sent++;
    } catch (err) {
      result.failed++;
      console.error(`[reminders] ${id === OWNER ? 'owner' : 'a student'}: ${err?.message}`);
    }
  }
}

/** A sender over the web-push package, or null when push isn't configured. */
export async function webPushSender(env = process.env) {
  const config = pushConfig(env);
  if (!config) return null;
  // web-push 4 is an ES module with named exports only.
  const { sendNotification } = await import('web-push');
  // A push service that stops answering must not hold up every later student (#593).
  const options = { vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey }, TTL: 12 * 60 * 60, timeout: 10_000 };
  return (subscription, payload) => sendNotification(subscription, payload, options);
}
