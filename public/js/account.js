import {
  $, storage, clearDemoDraft, clearLessonDrafts, nativeFetch, postAccountAction,
} from './state.js';
import { dropBrowserSubscription, forgetRemindersHere, signOutFailed } from './reminders.js';

export function initAccount(ctx) {
$('#btn-signout').addEventListener('click', async () => {
  // The next person on this browser must not get this student's reminders (#593). A stalled
  // cleanup doesn't hold up signing out: after 5 seconds it goes ahead.
  await Promise.race([forgetRemindersHere(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  const res=await nativeFetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})}).catch(() => null);
  if (!res?.ok) return signOutFailed(); // still signed in: reminders can be turned on again
  // Another tab may have turned reminders on meanwhile; this browser stops receiving them too.
  await Promise.race([dropBrowserSubscription(), new Promise((resolve) => setTimeout(resolve, 2000))]);
  clearDemoDraft();
  clearLessonDrafts();
  storage.remove('opentutor-password');
  window.location.assign('/');
});
ctx.exportButton = $('#btn-export-data');
ctx.exportButton.addEventListener('click', async () => {
  const status = $('#export-data-status');
  ctx.exportButton.disabled = true;
  status.textContent = 'Preparing your download…';
  try {
    const res = await postAccountAction({ action: 'export' });
    if (!res) return;
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error);
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'opentutor-data.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    status.textContent = 'Your download is ready.';
  } catch (err) {
    status.textContent = err.message || 'Your data could not be downloaded. Please try again.';
  } finally {
    ctx.exportButton.disabled = false;
  }
});
// #464: keep confirmation and errors with the Account controls on a phone.
const deleteDialog = $('#delete-account-confirmation');
const deleteInput = $('#delete-account-text');
const deleteSubmit = $('#delete-account-submit');
const deleteCancel = $('#delete-account-cancel');
const deleteStatus = $('#delete-account-status');
$('#btn-delete-account').addEventListener('click', () => {
  deleteInput.value = '';
  deleteSubmit.disabled = true;
  deleteStatus.textContent = '';
  deleteDialog.showModal();
});
deleteCancel.addEventListener('click', () => deleteDialog.close());
deleteDialog.addEventListener('cancel', (event) => {
  if (deleteInput.disabled) event.preventDefault();
});
ctx.dismissOnBackdropClick?.(deleteDialog, () => {
  if (!deleteInput.disabled) deleteDialog.close();
});
deleteInput.addEventListener('input', () => { deleteSubmit.disabled = deleteInput.value !== 'DELETE'; });
$('#delete-account-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (deleteInput.disabled || deleteInput.value !== 'DELETE') return;
  deleteInput.disabled = deleteSubmit.disabled = deleteCancel.disabled = true;
  deleteStatus.textContent = 'Deleting your account…';
  const failure = 'Your account could not be deleted. Please try again.';
  try {
    const res = await postAccountAction({ action: 'delete', confirm: 'DELETE' });
    if (!res) return;
    if (res.ok) {
      clearDemoDraft();
      clearLessonDrafts();
      return window.location.assign('/?deleted=1');
    }
    deleteStatus.textContent = (await res.json().catch(() => null))?.error || failure;
  } catch {
    deleteStatus.textContent = failure;
  } finally {
    deleteInput.disabled = deleteSubmit.disabled = deleteCancel.disabled = false;
  }
});


// ── Student keys (#132, #240) ──

let keyNoticeError = '';
let trialLessonsLeft;
let trialNoticeDismissed = false;

function showKeyNotice() {
  const nearEnd = trialLessonsLeft === 1 && !trialNoticeDismissed && !keyNoticeError;
  const text = keyNoticeError || (trialLessonsLeft === 0 ? 'Your free lessons have run out. Connect OpenRouter or add a provider key to start your next lesson.' : nearEnd ? '1 free lesson left.' : '');
  $('#key-notice-text').textContent = text;
  $('#key-notice').classList.toggle('hidden', !text);
  $('#btn-dismiss-key').classList.toggle('hidden', !nearEnd && !(keyNoticeError && trialLessonsLeft !== 0));
}

function showKeyForm(open) {
  $('#connect-banner').classList.toggle('hidden', !open);
  $('#btn-manage-key').setAttribute('aria-expanded', String(open));
}

function showConnect({ error }, { notice = true } = {}) {
  $('#connect-message').textContent = error;
  showKeyForm(true);
  if (notice) {
    keyNoticeError = error;
    showKeyNotice();
  }
}

function manageKey(trigger) {
  ctx.openTool('account', trigger);
  showKeyForm(true);
  $('#key-provider').focus();
}

$('#btn-notice-key').addEventListener('click', () => manageKey($('#btn-notice-key')));
$('#btn-chat-key').addEventListener('click', () => ctx.chatAccess?.reason === 'status_unavailable'
  ? ctx.refreshChatAccess() : manageKey($('#btn-chat-key')));
$('#btn-dismiss-key').addEventListener('click', () => {
  if (keyNoticeError) keyNoticeError = '';
  else trialNoticeDismissed = true;
  showKeyNotice();
  $('#btn-account').focus({ preventScroll: true });
});

$('#btn-connect').addEventListener('click', async () => {
  $('#btn-connect').disabled = true;
  try {
    const res = await fetch('/api/openrouter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) return window.location.assign(data.url);
    $('#connect-message').textContent = data.error || 'Could not reach OpenRouter. Please try again.';
  } catch {
    $('#connect-message').textContent = 'Could not reach OpenRouter. Please try again.';
  } finally {
    $('#btn-connect').disabled = false;
  }
});
$('#btn-manage-key').addEventListener('click', () => {
  const open = $('#connect-banner').classList.contains('hidden');
  showKeyForm(open);
  if (open) $('#key-provider').focus();
});

// #240: one change to the saved key at a time. A save still being checked would
// store the key again after a removal that overtook it.
function keyBusy(busy) {
  $('#btn-save-key').disabled = busy; // also blocks Enter in the key field
  $('#btn-disconnect').disabled = busy;
}

// #240: the server checks the selected provider before replacing the saved key.
$('#key-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const provider = $('#key-provider').value || 'openrouter';
  const key = $('#key-input').value.trim();
  if (!key) return;
  $('#key-input').value = ''; // read once: a secret must not stay in the page, whatever the answer
  keyBusy(true);
  try {
    const res = await fetch('/api/openrouter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save', provider, key }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return void ($('#connect-message').textContent = data.error || 'Could not save the key. Please try again.');
    knowKey(true);
    if (data.freeTier) showConnect({ error: 'Saved, but your OpenRouter account has no credits yet. Add some at openrouter.ai to keep learning.' });
    else {
      showKeyForm(false);
      if (ctx.openPanel === 'account') $('#btn-manage-key').focus({ preventScroll: true });
    }
    loadKeyStatus().catch(() => {});
  } catch {
    $('#connect-message').textContent = 'Could not save the key. Please try again.';
  } finally {
    keyBusy(false);
  }
});
$('#btn-connect-browse').addEventListener('click', () => {
  showKeyForm(false);
  ctx.openTool('topics', $('#btn-topics'));
});
$('#btn-disconnect').addEventListener('click', async () => {
  keyBusy(true);
  const failure = 'Could not remove the key. Please try again.';
  try {
    const res = await fetch('/api/openrouter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'disconnect' }) });
    if (!res.ok) return showConnect({ error: failure }, { notice: false });
    knowKey(false);
    showConnect({ error: 'Key removed. You can also revoke it in your provider’s settings.' }, { notice: false });
    loadKeyStatus().catch(() => {});
  } catch {
    showConnect({ error: failure }, { notice: false });
  } finally {
    keyBusy(false);
  }
});

// #460: status belongs in Account until the trial is nearly over or an action needs a key.
ctx.keyStatusSeq = 0; // only the newest status request may update the page
function knowKey(connected) {
  ctx.keyStatusSeq++;
  ctx.setChatAccess(connected ? { remaining: null } : undefined);
  if (connected) {
    trialLessonsLeft = undefined;
    keyNoticeError = '';
    showKeyNotice();
  }
}

// Only self-signup accounts get an answer; anyone else sees nothing.
async function loadKeyStatus() {
  const seq = ++ctx.keyStatusSeq;
  const s = await fetch('/api/openrouter').then((res) => res.ok ? res.json() : null).catch(() => null);
  if (seq !== ctx.keyStatusSeq) return;
  if (ctx.draftOwner?.startsWith('acct-')) ctx.setChatAccess(s?.chat || { reason: 'status_unavailable' });
  if (!s) return;
  trialLessonsLeft = s.connected ? undefined : s.trialLessonsLeft;
  showKeyNotice();
  const provider = { openrouter: 'OpenRouter', anthropic: 'Anthropic', openai: 'OpenAI' }[s.provider];
  // #515: Zero means the key has exhausted its limit. An absent limit has no balance to show.
  const remaining = s.provider === 'openrouter' && Number.isFinite(s.limitRemaining)
    ? `. ${s.limitRemaining.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })} remaining on your key’s credit limit.`
    : '';
  // #464: the server spends a slot on planning the first question.
  $('#key-status').textContent = s.connected ? `${provider ? `${provider} key saved` : 'Key saved'}${remaining}`
    : `${s.trialLessonsLeft} of ${s.trialLessons} free lessons left. Preparing a new lesson uses one free lesson before you answer.`;
  $('#key-status').classList.remove('hidden');
  $('#btn-manage-key').classList.remove('hidden');
  $('#btn-disconnect').classList.toggle('hidden', !s.connected);
}

// OpenRouter sends the student back to learn.html?code=… once they approve.
async function finishConnect() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  if (!code) return;
  params.delete('code');
  const rest = params.toString();
  window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
  keyBusy(true);
  try {
    const res = await fetch('/api/openrouter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'connect', code }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) showConnect({ error: data.error || 'Could not connect OpenRouter. Please try again.' });
    else knowKey(true);
    if (res.ok && data.freeTier) showConnect({ error: 'Connected, but your OpenRouter account has no credits yet. Add some at openrouter.ai to keep learning.' });
  } catch {
    showConnect({ error: 'Could not connect OpenRouter. Please try again.' });
  } finally {
    keyBusy(false);
  }
}


// ── Saved teaching preferences (#560) ──

// Account reads preferences when it opens and again when this section expands, so two reads can be
// in flight while the learner types (#630). A response never replaces a field edited since the
// fields were last filled from the server, and a read that a newer read or any save overtook is
// dropped, so an older answer can't undo a newer one.
const PREF_FIELDS = {
  explanationLength: '#pref-explanation-length',
  exampleTopics: '#pref-example-topics',
  notes: '#pref-notes',
  onboardingNotes: '#pref-onboarding-notes',
};
const editedPrefs = new Set();
let prefReadSeq = 0;
let prefReadShown = 0;
let prefSaveSeq = 0;
let prefSavesPending = 0;

$('#preferences-form')?.addEventListener('input', (event) => {
  const key = Object.keys(PREF_FIELDS).find((k) => event.target?.matches?.(PREF_FIELDS[k]));
  if (key) editedPrefs.add(key);
});

// keep(key) says whether the field's current text must stay; the others take the server's value.
function renderPreferences(data, keep = (key) => editedPrefs.has(key)) {
  const onboardingWrap = $('#pref-onboarding-wrap');
  if (!$(PREF_FIELDS.explanationLength) || !$(PREF_FIELDS.exampleTopics) || !$(PREF_FIELDS.notes)) return;
  for (const [key, selector] of Object.entries(PREF_FIELDS)) {
    const input = $(selector);
    if (!input || keep(key)) continue;
    input.value = data?.[key] || '';
    editedPrefs.delete(key);
  }
  if (onboardingWrap) onboardingWrap.hidden = !($(PREF_FIELDS.onboardingNotes)?.value || data?.onboardingNotes);
}

async function loadPreferences() {
  if (!$('#preferences-form')) return;
  const read = ++prefReadSeq;
  const saves = prefSaveSeq;
  const res = await fetch('/api/user?preferences=1');
  if (!res.ok) return;
  const data = await res.json();
  // A newer read already answered, or a save started since this read began: either knows more.
  if (read < prefReadShown || saves !== prefSaveSeq || prefSavesPending) return;
  prefReadShown = read;
  renderPreferences(data);
}

async function savePreferences(statusMessage = 'Teaching preferences saved.') {
  const form = $('#preferences-form');
  const status = $('#preferences-status');
  const saveBtn = $('#btn-save-preferences');
  if (!form) return;
  if (saveBtn) saveBtn.disabled = true;
  if (status) status.textContent = 'Saving…';
  const save = ++prefSaveSeq;
  prefSavesPending++;
  try {
    const payload = {
      explanationLength: $(PREF_FIELDS.explanationLength)?.value || '',
      exampleTopics: $(PREF_FIELDS.exampleTopics)?.value || '',
      notes: $(PREF_FIELDS.notes)?.value || '',
      ...($('#pref-onboarding-wrap') && !$('#pref-onboarding-wrap').hidden
        ? { onboardingNotes: $(PREF_FIELDS.onboardingNotes)?.value || '' }
        : {}),
    };
    const res = await fetch('/api/user?preferences=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (status) status.textContent = data?.error || 'Could not save teaching preferences. Please try again.';
      return;
    }
    // A field typed into while this save was on its way keeps the newer text; so does every
    // field when a later save is still to answer.
    renderPreferences(data, (key) => save !== prefSaveSeq
      || ((editedPrefs.has(key) || key in payload) && ($(PREF_FIELDS[key])?.value || '') !== (payload[key] ?? '')));
    if (status) status.textContent = statusMessage;
  } catch {
    if (status) status.textContent = 'Could not save teaching preferences. Please try again.';
  } finally {
    prefSavesPending--;
    if (saveBtn) saveBtn.disabled = false;
  }
}

$('#preferences-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  await savePreferences();
});

for (const [buttonId, fieldId] of [
  ['#btn-clear-explanation-length', '#pref-explanation-length'],
  ['#btn-clear-example-topics', '#pref-example-topics'],
  ['#btn-clear-pref-notes', '#pref-notes'],
  ['#btn-clear-onboarding-notes', '#pref-onboarding-notes'],
]) {
  $(buttonId)?.addEventListener('click', async () => {
    const field = $(fieldId);
    if (!field) return;
    field.value = '';
    editedPrefs.add(Object.keys(PREF_FIELDS).find((k) => PREF_FIELDS[k] === fieldId));
    await savePreferences('Preference cleared.');
  });
}

$('#teaching-preferences')?.addEventListener('toggle', () => {
  if ($('#teaching-preferences')?.open) loadPreferences().catch(() => {});
});

  ctx.showConnect = showConnect;
  ctx.loadKeyStatus = loadKeyStatus;
  ctx.finishConnect = finishConnect;
  ctx.loadPreferences = loadPreferences;
}
