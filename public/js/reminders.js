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

async function localSubscription() {
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  return reg?.pushManager.getSubscription() ?? null;
}

async function load() {
  const box = $('#review-reminders');
  const toggle = $('#reminders-toggle');
  if (!box || !toggle || !supported()) return;
  const res = await fetch('/api/user?push=1');
  if (!res.ok) return;
  const data = await res.json();
  if (!data.configured) return;
  box.hidden = false;
  box.dataset.publicKey = data.publicKey;
  // On only in the browser that holds the saved subscription: reminders go to one browser.
  const local = await localSubscription().catch(() => null);
  toggle.checked = !!data.subscribed && Notification.permission === 'granted' && local?.endpoint === data.endpoint;
  if (data.retired) show('Reminders stopped reaching this browser. Turn them on again to renew them.');
  else if (data.subscribed && !toggle.checked) show('Reminders are on in another browser. Turning them on here moves them to this one.');
  if (Notification.permission === 'denied') {
    toggle.disabled = true;
    show('Notifications are blocked for this site. Allow them in your browser settings to get reminders.');
  }
}

async function turnOn(toggle) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    toggle.checked = false;
    show('Reminders need notification permission.');
    return;
  }
  const reg = await registration();
  // A subscription the push service retired, or one made for other keys, is replaced.
  const status = await fetch('/api/user?push=1').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  let subscription = await reg.pushManager.getSubscription();
  const wanted = keyBytes($('#review-reminders').dataset.publicKey);
  const held = subscription?.options?.applicationServerKey;
  const sameKey = !!held && held.byteLength === wanted.length && new Uint8Array(held).every((b, i) => b === wanted[i]);
  if (subscription && (status.retired || !sameKey)) {
    await subscription.unsubscribe().catch(() => {});
    subscription = null;
  }
  subscription ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  const res = await fetch('/api/user?push=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: subscription.toJSON(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  });
  if (!res.ok) {
    toggle.checked = false;
    const data = await res.json().catch(() => null);
    show(data?.error || 'Could not turn on reminders. Please try again.');
    return;
  }
  show('On. You’ll get one reminder on days when something is ready to review.');
}

async function turnOff(toggle) {
  const subscription = await localSubscription();
  const res = await fetch('/api/user?push=1', { method: 'DELETE' });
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
  toggle.disabled = true;
  try {
    await (toggle.checked ? turnOn(toggle) : turnOff(toggle));
  } catch {
    toggle.checked = !toggle.checked;
    show('Something went wrong. Please try again.');
  } finally {
    toggle.disabled = Notification.permission === 'denied';
  }
});

export function loadReminders() {
  return load().catch(() => {});
}

/**
 * On sign-out: reminders are for whoever is signed in on this browser, so the next person here
 * must not get them. Turns them off if this browser holds them, and drops its push subscription.
 * Never throws: signing out must not depend on it.
 */
export async function forgetRemindersHere() {
  try {
    if (!supported()) return;
    const local = await localSubscription();
    if (!local) return;
    const res = await fetch('/api/user?push=1');
    const data = res.ok ? await res.json() : {};
    if (data.endpoint && data.endpoint === local.endpoint) await fetch('/api/user?push=1', { method: 'DELETE' });
    await local.unsubscribe();
  } catch {
    // Signing out goes ahead.
  }
}
