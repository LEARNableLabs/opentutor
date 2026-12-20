// ── Review reminders by Web Push (#593) ──
// The switch appears only where the browser can receive push and the server has VAPID keys.
// Turning it on asks for notification permission, subscribes this browser and saves the
// subscription with the student's time zone, so "due today" is counted on their own day.
import { $ } from './state.js';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(base64url) {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function show(text) {
  const status = $('#reminders-status');
  if (status) status.textContent = text;
}

// The push manager needs an active worker; on a first opt-in the new one may still be installing.
async function registration() {
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

// Removes this browser's subscription only: one another browser saved since stays.
const removeHere = (endpoint) => fetch(`/api/user?push=1&endpoint=${encodeURIComponent(endpoint)}`, { method: 'DELETE' });

// Sign-out stops a pending opt-in from saving this browser for the student who is leaving.
let signingOut = false;
let pending = null;
// Each sign-out attempt, and each switch change, outdates the work started before it: a cleanup
// from a sign-out that failed, or a load that started before the student flipped the switch,
// must not act on what came after.
let signOutAttempt = 0;
let loadGeneration = 0;

async function localSubscription() {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  return reg?.pushManager.getSubscription() ?? null;
}

async function load() {
  const box = $('#review-reminders');
  const toggle = $('#reminders-toggle');
  if (!box || !toggle || !supported()) return;
  const generation = ++loadGeneration;
  const res = await fetch('/api/user?push=1');
  if (!res.ok) return;
  const data = await res.json();
  if (!data.configured) return;
  box.hidden = false;
  // A legacy access-token login can't opt in (#625): the switch stays off, with the reason.
  if (data.legacy) {
    if (generation !== loadGeneration) return;
    toggle.checked = false;
    toggle.disabled = true;
    show(data.reason || 'Review reminders need an account.');
    return;
  }
  box.dataset.publicKey = data.publicKey;
  // On only in the browser that holds the saved subscription: reminders go to one browser.
  const local = await localSubscription().catch(() => null);
  if (generation !== loadGeneration) return; // the switch changed since: this answer is old
  toggle.checked = !!data.subscribed && Notification.permission === 'granted' && local?.endpoint === data.endpoint;
  if (data.retired) show('Reminders stopped reaching this browser. Turn them on again to renew them.');
  else if (data.subscribed && !toggle.checked) show('Reminders are on in another browser. Turning them on here moves them to this one.');
  else if (!toggle.checked) show(''); // an earlier "On." no longer holds
  if (Notification.permission === 'denied') {
    toggle.disabled = true;
    show('Notifications are blocked for this site. Allow them in your browser settings to get reminders.');
  }
}

async function turnOn(toggle) {
  // A sign-out started since, even one that has failed, cancels this opt-in where it stands.
  const attempt = signOutAttempt;
  const cancelled = () => signingOut || attempt !== signOutAttempt;
  // While the sign-out is still going, this opt-in is undone. Once it has failed, a retry may
  // own the switch and the browser's subscription, so they are left as they are.
  const stop = () => { if (signingOut) toggle.checked = false; };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    toggle.checked = false;
    show('Reminders need notification permission.');
    return;
  }
  const reg = await registration();
  if (cancelled()) return stop();
  // A subscription the push service retired, one made for other keys, or one this student's
  // server record doesn't name (left by someone whose session ended here without signing out)
  // is replaced: a browser's subscription must not reach two students.
  const status = await fetch('/api/user?push=1').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  let subscription = await reg.pushManager.getSubscription();
  // Checked again before touching the browser's subscription: a retry made after a failed
  // sign-out may own it by now.
  if (cancelled()) return stop();
  const wanted = keyBytes($('#review-reminders').dataset.publicKey);
  const held = subscription?.options?.applicationServerKey;
  const sameKey = !!held && held.byteLength === wanted.length && new Uint8Array(held).every((b, i) => b === wanted[i]);
  if (subscription && (status.retired || !sameKey || status.endpoint !== subscription.endpoint)) {
    await subscription.unsubscribe().catch(() => {});
    subscription = null;
  }
  subscription ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  if (cancelled()) {
    if (signingOut) await subscription.unsubscribe().catch(() => {});
    return stop();
  }
  let res;
  try {
    res = await fetch('/api/user?push=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: subscription.toJSON(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
  } catch (err) {
    // The save may have landed with its answer lost: unsubscribed, it reaches no one either way.
    await subscription.unsubscribe().catch(() => {});
    throw err;
  }
  if (!res.ok) {
    toggle.checked = false;
    await subscription.unsubscribe().catch(() => {}); // saved nowhere, so it reaches no one
    const data = await res.json().catch(() => null);
    show(data?.error || 'Could not turn on reminders. Please try again.');
    return;
  }
  // A sign-out that started while this was saving unsubscribed this browser: what was saved
  // then reaches no one. The sign-out's own cleanup removes it; if that sign-out has since
  // failed, its cleanup stopped, so this takes it back.
  const still = await localSubscription().catch(() => null);
  if (still?.endpoint !== subscription.endpoint) {
    toggle.checked = false;
    if (!signingOut) await removeHere(subscription.endpoint).catch(() => {});
    show('Reminders were not turned on. Please try again.');
    return;
  }
  show('On. You’ll get one reminder on days when something is ready to review.');
}

async function turnOff(toggle) {
  const subscription = await localSubscription();
  const res = await (subscription ? removeHere(subscription.endpoint) : fetch('/api/user?push=1', { method: 'DELETE' }));
  if (!res.ok) {
    toggle.checked = true;
    show('Could not turn off reminders. Please try again.');
    return;
  }
  await subscription?.unsubscribe().catch(() => {});
  show('Off.');
}

$('#reminders-toggle')?.addEventListener('change', async (event) => {
  const toggle = event.currentTarget;
  loadGeneration++;
  const attempt = signOutAttempt;
  toggle.disabled = true;
  const mine = toggle.checked ? turnOn(toggle) : turnOff(toggle);
  pending = mine;
  try {
    await mine;
  } catch {
    // A change outdated by a sign-out since leaves the switch to what came after.
    if (attempt === signOutAttempt) {
      toggle.checked = !toggle.checked;
      show('Something went wrong. Please try again.');
    }
  } finally {
    if (pending === mine) pending = null;
    toggle.disabled = Notification.permission === 'denied';
  }
});

export function loadReminders() {
  return load().catch(() => {});
}

/** Logout failed and the student is still here: opt-ins work again, and the switch shows the truth. */
export function signOutFailed() {
  signOutAttempt++; // the failed attempt's cleanup, and any opt-in it caught, stop where they are
  signingOut = false;
  const toggle = $('#reminders-toggle');
  if (toggle && supported()) toggle.disabled = Notification.permission === 'denied'; // the student can try again
  return loadReminders();
}

/**
 * On sign-out: reminders are for whoever is signed in on this browser, so the next person here
 * must not get them. Turns them off if this browser holds them, and drops its push subscription.
 * Never throws: signing out must not depend on it.
 */

export async function forgetRemindersHere() {
  try {
    if (!supported()) return;
    const attempt = ++signOutAttempt;
    signingOut = true;
    // This browser stops receiving first, before waiting on anything, so a failed or stalled
    // request can't leave it subscribed. An opt-in that subscribes after this sees the flag
    // and unsubscribes itself.
    const local = await localSubscription().catch(() => null);
    if (attempt !== signOutAttempt) return;
    await local?.unsubscribe().catch(() => {});
    // An opt-in already saving finishes first, so the removal below finds what it saved.
    await pending?.catch(() => {});
    if (local && attempt === signOutAttempt) await removeHere(local.endpoint);
  } catch {
    // Signing out goes ahead.
  }
}

/**
 * After logout: drop the push subscription this browser now holds, unless whoever is signed in
 * now (on another tab) has saved it. The flags above guard
 * only this tab, and the subscription is shared by every tab, so one another tab made while this
 * one was signing out is dropped here. Its saved record then reaches no browser (#593).
 */
export async function dropBrowserSubscription() {
  try {
    if (!supported()) return;
    const local = await localSubscription();
    if (local) {
      // Someone who signed in on another tab since may already have saved this one: theirs
      // stays, and so do the reminders it shows. The lookup gets one second, well inside the
      // sign-out's budget; without an answer, it goes.
      const lookup = fetch('/api/user?push=1').then((res) => (res.ok ? res.json() : null)).catch(() => null);
      const status = await Promise.race([lookup, new Promise((resolve) => setTimeout(() => resolve(null), 1000))]);
      if (status?.endpoint && status.endpoint === local.endpoint) return;
      await local.unsubscribe();
    }
    // Then a reminder still on screen, which names the departing student's concept. It comes
    // after the unsubscribe, so a slow lookup here can't hold that up.
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const shown = await reg?.getNotifications?.({ tag: 'review-reminder' }).catch(() => []) ?? [];
    for (const notification of shown) notification.close();
  } catch {
    // Signing out goes ahead.
  }
}
