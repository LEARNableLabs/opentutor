/**
 * Review reminders by Web Push (#593). A student opts in from the learn page; once a day a
 * cron job sends each subscriber one notification when concepts are due for review.
 *
 * The subscription lives in the student's own store, so an account wipe removes it. The
 * unnamed store keeps only an index row, `push_sub:<id>`, holding the day the last reminder
 * went out, which is all the daily job writes: it never writes to a student's store.
 */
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

/**
 * GET, POST and DELETE /api/user?push. `state` is the student's store and `root` the unnamed
 * one (the same store for the single-user install).
 */
export async function pushRequest({ state, root, userId }, { method, body, env = process.env } = {}) {
  const config = pushConfig(env);
  if (method === 'GET') {
    const saved = parse(await state.readKV(SUBSCRIPTION));
    return { status: 200, body: { configured: !!config, publicKey: config?.publicKey ?? null, subscribed: !!saved?.subscription } };
  }
  if (method === 'DELETE') {
    await state.deleteKV(SUBSCRIPTION);
    await root.deleteKV(indexKey(userId));
    return { status: 200, body: { subscribed: false } };
  }
  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };
  if (!config) return { status: 503, body: { error: 'Review reminders are not set up on this server.' } };
  const subscription = validSubscription(body?.subscription);
  if (!subscription) return { status: 400, body: { error: 'That is not a browser push subscription.' } };
  const timeZone = validTimeZone(body?.timeZone);
  await state.writeKV(SUBSCRIPTION, JSON.stringify({ subscription, ...(timeZone && { timeZone }) }));
  // The index row is created once; a later save keeps the day the last reminder went out.
  const index = indexKey(userId);
  if (await root.readKV(index) == null) await root.writeKV(index, JSON.stringify({}));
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
 * own day, for a job that runs hourly; the daily Vercel cron sends whenever it runs. `send(subscription, payload)` delivers one push and throws an error
 * with `statusCode` 404 or 410 when the browser has dropped the subscription.
 */
export async function sendDueReminders({ root, getState, send, now = new Date(), fromHour }) {
  const result = { checked: 0, sent: 0, removed: 0, failed: 0 };
  const rows = await root.listKV(PUSH_INDEX);
  for (const { key, value } of rows) {
    result.checked++;
    const id = key.slice(PUSH_INDEX.length);
    try {
      const userId = id === OWNER ? null : id;
      if (userId != null) {
        const student = await findStudent(root, userId);
        if (!student || student.status === 'disabled') { await root.deleteKV(key); result.removed++; continue; }
      }
      const state = userId == null ? root : await getState(userId);
      const saved = parse(await state.readKV(SUBSCRIPTION));
      if (!saved?.subscription) { await root.deleteKV(key); result.removed++; continue; }
      const today = localDay(now, saved.timeZone);
      const index = parse(value) || {};
      if (index.last === today) continue;
      // A job that runs every hour waits for the student's morning.
      if (fromHour != null && localHour(now, saved.timeZone) < fromHour) continue;
      const progress = await state.readProgress();
      const due = dueConcepts(progress?.spaced_repetition ?? undefined, { limit: 20, now, timeZone: saved.timeZone });
      if (!due.length) continue;
      try {
        await send(saved.subscription, JSON.stringify(reminderText(due)));
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await root.deleteKV(key);
          result.removed++;
          continue;
        }
        throw err;
      }
      await root.writeKV(key, JSON.stringify({ ...index, last: today }));
      result.sent++;
    } catch (err) {
      result.failed++;
      console.error(`[reminders] ${id === OWNER ? 'owner' : 'a student'}: ${err?.message}`);
    }
  }
  return result;
}

/** A sender over the web-push package, or null when push isn't configured. */
export async function webPushSender(env = process.env) {
  const config = pushConfig(env);
  if (!config) return null;
  // web-push 4 is an ES module with named exports only.
  const { sendNotification } = await import('web-push');
  const options = { vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey }, TTL: 12 * 60 * 60 };
  return (subscription, payload) => sendNotification(subscription, payload, options);
}
