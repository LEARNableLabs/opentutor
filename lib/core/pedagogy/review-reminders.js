/**
 * Review reminders by Web Push (#593). A student opts in from the learn page; once a day a
 * cron job sends each subscriber one notification when concepts are due for review.
 *
 * The subscription lives in the student's own store, so an account wipe removes it. The
 * unnamed store keeps only an index row, `push_sub:<id>`, which is all the daily job writes:
 * it never writes to a student's store.
 *
 * Reminders are for accounts and the single-user install. A legacy `otst_` login has no workspace
 * generation to fence its writes, so a save in flight could land after the student was removed
 * and the id provisioned again, or after the browser turned reminders off (#625). It can't opt
 * in, and the daily job skips any legacy student's subscription saved before.
 */
import { createHash, randomUUID } from 'node:crypto';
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

/** Is this a legacy (`otst_` token) student, whose writes no workspace generation fences? */
export const legacyStudent = (userId) => userId != null && !String(userId).startsWith('acct-');
const LEGACY = 'Review reminders need an account, not an access token. Sign out and sign in with your account to turn them on.';

export const indexKey = (userId) => PUSH_INDEX + (userId == null ? OWNER : assertUserId(userId));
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
async function updateIndex(root, key, change) { // `change` may be async
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = await root.readKV(key);
    const next = await change(parse(raw));
    if (next == null) return;
    if (await root.compareAndSetKV(key, raw ?? null, JSON.stringify(next))) return;
  }
  throw new Error('The reminder index kept changing. Please try again.');
}

/**
 * Point the index row at the subscription the student's store holds now, keeping only the day of
 * the last reminder. Every save and removal ends with this, reading the store on each attempt, so
 * whichever of two overlapping changes writes the row last writes what is really saved. The
 * daily job sends only when the row names the saved subscription (#593).
 */
async function syncIndex(state, root, key) {
  await updateIndex(root, key, async (row) => {
    const saved = parse(await state.readKV(SUBSCRIPTION));
    const sub = saved?.subscription ? subscriptionId(saved.subscription) : null;
    if (!row && !sub) return null;
    // `rev` is new on every save, so saving A, then B, then A again still changes the row: a
    // compare-and-set B's sync read before A came back then fails instead of naming B.
    const rev = sub && saved.rev;
    const next = { ...(row?.last && { last: row.last }), ...(sub && { sub }), ...(rev && { rev }) };
    return row && JSON.stringify(next) === JSON.stringify(row) ? null : next;
  });
}

/**
 * GET, POST and DELETE /api/user?push. `state` is the student's store and `root` the unnamed
 * one (the same store for the single-user install). A student has one reminder subscription:
 * saving one from another browser replaces it.
 *
 * The index row is `{ sub, rev, last, gone }`: the subscription it speaks for (none once turned
 * off) and the save it came from, the day the last reminder went out (kept through off and on,
 * so the daily limit holds), and the subscription the push service retired, if it did. The row stays until the account goes.
 */
/**
 * Remove a subscription, or with `endpoint` only if it still names that endpoint; then clear the
 * index row at whatever is still saved. Answers whether one is still saved.
 */
async function removeSubscription(state, root, key, endpoint) {
  if (typeof endpoint === 'string' && endpoint) {
    for (let attempt = 0; ; attempt++) {
      if (attempt === 5) throw new Error('The reminder subscription kept changing. Please try again.');
      const raw = await state.readKV(SUBSCRIPTION);
      const saved = parse(raw);
      if (saved?.subscription?.endpoint !== endpoint) return !!saved?.subscription;
      // The stores have no conditional delete; an empty record reads as no subscription.
      if (await state.compareAndSetKV(SUBSCRIPTION, raw, '{}')) break;
    }
  } else {
    await state.deleteKV(SUBSCRIPTION);
  }
  // Only the day of the last reminder stays, so turning off and on can't send twice that day.
  await syncIndex(state, root, key);
  return false;
}

export async function pushRequest({ state, root, userId }, { method, body, endpoint, env = process.env } = {}) {
  const config = pushConfig(env);
  const key = indexKey(userId);
  const legacy = legacyStudent(userId);
  if (method === 'GET') {
    // The switch shows, turned off, with the reason; a subscription saved before is never used.
    if (legacy) return { status: 200, body: { configured: !!config, publicKey: null, subscribed: false, retired: false, endpoint: null, legacy: true, reason: LEGACY } };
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
    // With `endpoint`, only that browser's subscription goes: one another browser saved since
    // stays, and so does the index row that speaks for it.
    return { status: 200, body: { subscribed: await removeSubscription(state, root, key, endpoint) } };
  }
  if (method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } };
  // Turning off (DELETE above) still works, so a legacy student's old subscription can be removed.
  if (legacy) return { status: 403, body: { error: LEGACY } };
  if (!config) return { status: 503, body: { error: 'Review reminders are not set up on this server.' } };
  const subscription = validSubscription(body?.subscription);
  if (!subscription) return { status: 400, body: { error: 'That is not a browser push subscription.' } };
  const timeZone = validTimeZone(body?.timeZone);
  await state.writeKV(SUBSCRIPTION, JSON.stringify({ subscription, ...(timeZone && { timeZone }), rev: randomUUID() }));
  await syncIndex(state, root, key);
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
  const result = { checked: 0, sent: 0, retired: 0, failed: 0, deferred: 0 };
  const stopAt = clock() + budgetMs; // from the start, storage reads included
  const rows = await root.listKV(PUSH_INDEX);
  const start = rows.length ? Math.floor(now.getTime() / 86_400_000) % rows.length : 0;
  const order = [...rows.slice(start), ...rows.slice(0, start)];
  let next = 0;
  const worker = async () => {
    while (next < order.length && clock() < stopAt) await remindOne(order[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), order.length) }, worker));
  result.deferred += order.length - next;
  return result;

  async function remindOne({ key, value: raw }) {
    result.checked++;
    const id = key.slice(PUSH_INDEX.length);
    try {
      const userId = id === OWNER ? null : id;
      const row = parse(raw) || {};
      // A legacy student's subscription, saved before they could no longer opt in, may be one a
      // late unfenced write left behind (#625): it is never sent to, and its row stays inert.
      if (legacyStudent(userId)) return;
      if (userId != null) {
        const student = await findStudent(root, userId);
        // Nothing is deleted here: decommissioning removes the row while the account can't
        // subscribe (#593), so no delete can race a subscription or a claim.
        if (!student || student.status === 'disabled') return;
      }
      const state = userId == null ? root : await getState(userId);
      const saved = parse(await state.readKV(SUBSCRIPTION));
      // Turned off: nothing to send, and the row stays. The student's store decides,
      // not the row: when turning off in one browser overlaps turning on in another, the row can
      // lose the new subscription's id, and the claim below writes it back.
      if (!saved?.subscription) return;
      const sub = subscriptionId(saved.subscription);
      if (row.gone === sub) return; // retired by its push service; a new subscription replaces it
      // The row names the subscription that was saved and indexed together. A mismatch is a
      // change still in flight, so nothing is sent to it this run.
      if (row.sub !== sub) return;
      const today = localDay(now, saved.timeZone);
      if (row.last === today) return;
      // A job that runs every hour waits for the student's morning.
      if (fromHour != null && localHour(now, saved.timeZone) < fromHour) return;
      const progress = await state.readProgress();
      const due = dueConcepts(progress?.spaced_repetition ?? undefined, { limit: 20, now, timeZone: saved.timeZone });
      if (!due.length) return;
      // A claim made too late could be cut off before its send, using up the student's day.
      if (clock() >= stopAt) { result.deferred++; return; }
      // Claim the day before sending: of two overlapping runs, only one gets past this.
      const claimed = JSON.stringify({ ...row, sub, last: today });
      if (!await root.compareAndSetKV(key, raw, claimed)) return;
      try {
        await send(saved.subscription, JSON.stringify(reminderText(due)));
      } catch (err) {
        // The push service refused it, so nothing was delivered: give the day back, whatever was
        // saved meanwhile (a claim for today can only be this one, since every other run skips a
        // row marked today). With no answer at all (a timeout, a dropped connection) it may have
        // been delivered, so the day stays claimed: one missed nudge rather than two. A dropped
        // subscription (404/410) is retired only if the row still names it; one saved meanwhile
        // has another id and stays active.
        const dropped = err?.statusCode === 404 || err?.statusCode === 410;
        const refused = Number.isInteger(err?.statusCode) && err.statusCode > 0;
        await updateIndex(root, key, (now) => {
          if (!now) return null;
          const next = { ...now };
          if (refused && now.last === today) {
            if (row.last) next.last = row.last;
            else delete next.last;
          }
          if (dropped && now.sub === sub) next.gone = sub;
          return JSON.stringify(next) === JSON.stringify(now) ? null : next;
        });
        if (dropped) {
          result.retired++;
          return;
        }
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
