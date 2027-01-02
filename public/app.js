import {
  $, ctx, storage, DEMO_DRAFT, workspaceId, setDraftOwner, lessonDrafts,
  nativeFetch, observeBubbleColumns,
} from './js/state.js';
import { initAccount } from './js/account.js';
import { loadReminders } from './js/reminders.js';
import { initLesson } from './js/lesson.js';
import { initCourses } from './js/courses.js';
import { initChat } from './js/chat.js';
import { initOnboarding } from './js/onboarding.js';

// ── Navigation ──────────────────────────────────────────────

ctx.allTopics = [];
ctx.openPanel = '';
let panelTrigger;
const panelButtons = { topics: '#btn-topics', chat: '#btn-ask', account: '#btn-account' };
ctx.panelTitles = { topics: '#courses-title', chat: '#chat-title', account: '#account-title' };
const wideChat = window.matchMedia?.('(min-width: 1150px)');

function panelFromLocation() {
  // #460: old history entries still resolve, and the hash makes a panel link shareable.
  const panel = window.location.hash?.slice(1) || window.history?.state?.view;
  return Object.hasOwn(panelButtons, panel) ? panel : '';
}

function showPanel(name, trigger) {
  if (name === ctx.openPanel) return;
  const previous = ctx.openPanel;
  const previousTrigger = panelTrigger;
  if (previous) {
    $(`#view-${previous}`).close();
    $(panelButtons[previous]).setAttribute('aria-expanded', 'false');
  }
  ctx.openPanel = name;
  panelTrigger = name ? trigger || $(panelButtons[name]) : null;
  if (previous === 'chat' || name) ctx.stopVoice(); // #25: end dictation when focus leaves its tool
  if (!name) {
    const focusTarget = previousTrigger && previousTrigger.isConnected !== false && !previousTrigger.closest?.('dialog:not([open])')
      ? previousTrigger
      : $(panelButtons[previous]);
    focusTarget?.focus({ preventScroll: true });
    return;
  }
  const dialog = $(`#view-${name}`);
  if (name === 'chat' && wideChat?.matches) dialog.show();
  else {
    ctx.lessonActivity?.pause(); // #363: pause narration while the lesson is behind a modal
    dialog.showModal();
  }
  $(panelButtons[name]).setAttribute('aria-expanded', 'true');
  $(ctx.panelTitles[name]).focus({ preventScroll: true });
  if (name === 'topics') {
    ctx.loadActiveTopics().catch(() => {});
    ctx.loadTopics().catch(() => { $('#topic-error').textContent = 'Could not load courses. Please try again.'; });
    if ($('#learner').open) ctx.learnerCall();
  }
  if (name === 'account') loadReminders(); // #593: the reminder switch shows only where push works
  if (name === 'chat') {
    ctx.showChatContext();
    if (!ctx.companionFor.chat && !$('#chat-input').value.trim()) ctx.companionFor.chat = 'chat-idle';
    ctx.showCompanion('chat');
  }
  if (name === 'account') {
    ctx.loadKeyStatus().catch(() => {});
    ctx.loadPreferences?.().catch(() => {});
  }
}

function openTool(name, trigger) {
  if (ctx.openPanel !== name) {
    window.history?.pushState?.({ learnerPanel: name, previousPanel: ctx.openPanel }, '', `#${name}`);
    showPanel(name, trigger);
    if (name === 'chat') return ctx.refreshChatAccess();
  }
}

function closeTool({ returnToLesson = false } = {}) {
  if (!ctx.openPanel) return;
  const state = window.history?.state;
  // A completed course choice must leave the learner screen interactive, even if Courses was opened from another panel.
  const goBack = state?.learnerPanel === ctx.openPanel && !(returnToLesson && state.previousPanel);
  showPanel('');
  if (goBack) window.history.back();
  else if (panelFromLocation()) window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

function isOutsideDialog(dialog, event) {
  if (typeof dialog?.getBoundingClientRect !== 'function') return event.target === dialog;
  const rect = dialog.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return false;
  return event.clientX < rect.left || event.clientX > rect.right
    || event.clientY < rect.top || event.clientY > rect.bottom;
}

// #701: Close modal panels when a primary click starts and ends on the backdrop
// so selecting text inside and dragging outside never dismisses the menu.
function dismissOnBackdropClick(dialog, onClose) {
  if (!dialog?.addEventListener) return;
  let startedOutside = false;
  dialog.addEventListener('pointerdown', (event) => {
    startedOutside = event.button === 0 && event.target === dialog && isOutsideDialog(dialog, event);
  });
  dialog.addEventListener('click', (event) => {
    const wasOutside = startedOutside;
    startedOutside = false;
    if (!wasOutside || !dialog.open || event.target !== dialog || !isOutsideDialog(dialog, event)) return;
    onClose();
  });
}

ctx.dismissOnBackdropClick = dismissOnBackdropClick;

for (const [name, selector] of Object.entries(panelButtons)) {
  const dialog = $(`#view-${name}`);
  $(selector).addEventListener('click', () => openTool(name, $(selector)));
  $(`#close-${name}`).addEventListener('click', closeTool);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeTool();
  });
  dismissOnBackdropClick(dialog, closeTool);
}

// #701: On wide viewports #view-chat opens side-by-side via show() (non-modal),
// so clicking empty page background outside #view-chat closes it while clicking
// interactive lesson controls keeps side-by-side help open.
const INTERACTIVE_OUTSIDE = 'button, a, input, textarea, select, summary, label, [role="button"], [contenteditable="true"]';
let nonModalOutsideDown = false;
document.addEventListener?.('pointerdown', (event) => {
  if (ctx.openPanel !== 'chat' || !wideChat?.matches || event.button !== 0) {
    nonModalOutsideDown = false;
    return;
  }
  const chatDialog = $('#view-chat');
  if (!chatDialog?.open || chatDialog.matches?.(':modal') || chatDialog.contains?.(event.target)) {
    nonModalOutsideDown = false;
    return;
  }
  nonModalOutsideDown = !event.target?.closest?.(INTERACTIVE_OUTSIDE);
});
document.addEventListener?.('click', (event) => {
  const shouldClose = nonModalOutsideDown;
  nonModalOutsideDown = false;
  if (!shouldClose || ctx.openPanel !== 'chat' || !wideChat?.matches) return;
  const chatDialog = $('#view-chat');
  if (!chatDialog?.open || chatDialog.matches?.(':modal') || chatDialog.contains?.(event.target)) return;
  if (event.target?.closest?.(INTERACTIVE_OUTSIDE)) return;
  closeTool();
});

function restorePanel() {
  const name = panelFromLocation();
  if (name === ctx.openPanel) return;
  showPanel(name);
  if (name === 'chat') ctx.refreshChatAccess();
}
window.addEventListener?.('popstate', restorePanel);
window.addEventListener?.('hashchange', restorePanel);
window.addEventListener?.('keydown', (event) => {
  if (event.key === 'Escape' && ctx.openPanel === 'chat' && wideChat?.matches && !event.defaultPrevented) closeTool();
});
wideChat?.addEventListener('change', () => {
  if (ctx.openPanel !== 'chat') return;
  const dialog = $('#view-chat');
  const focused = document.activeElement;
  dialog.close();
  if (wideChat.matches) dialog.show();
  else {
    ctx.lessonVoice.stop();
    ctx.lessonActivity?.pause();
    dialog.showModal();
  }
  if (dialog.contains(focused)) focused.focus({ preventScroll: true });
});


ctx.openTool = openTool;
ctx.closeTool = closeTool;
ctx.showPanel = showPanel;
ctx.panelFromLocation = panelFromLocation;

$('#btn-sidebar-toggle')?.addEventListener('click', () => {
  const appEl = $('#app');
  if (!appEl) return;
  const collapsed = appEl.classList.toggle('sidebar-collapsed');
  $('#btn-sidebar-toggle')?.setAttribute('aria-expanded', String(!collapsed));
});

$('#btn-thread-tutor')?.addEventListener('click', () => {
  openTool('chat', $('#btn-thread-tutor'));
});

function closeThreadsDrawer({ restoreFocus = false } = {}) {
  const drawer = $('#view-threads');
  if (drawer?.open) drawer.close();
  $('#btn-mobile-threads')?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) $('#btn-mobile-threads')?.focus?.();
}

ctx.closeThreadsDrawer = closeThreadsDrawer;

$('#btn-mobile-threads')?.addEventListener('click', () => {
  const drawer = $('#view-threads');
  if (!drawer) return;
  if (drawer.open) return closeThreadsDrawer({ restoreFocus: true });
  $('#btn-mobile-threads').setAttribute('aria-expanded', 'true');
  drawer.showModal?.();
  $('#threads-title')?.focus?.({ preventScroll: true });
});

$('#close-threads')?.addEventListener('click', () => closeThreadsDrawer({ restoreFocus: true }));
$('#view-threads')?.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeThreadsDrawer({ restoreFocus: true });
});
dismissOnBackdropClick($('#view-threads'), () => closeThreadsDrawer({ restoreFocus: true }));
$('#btn-drawer-tutor')?.addEventListener('click', () => {
  closeThreadsDrawer();
  openTool('chat', $('#btn-mobile-threads'));
});

document.addEventListener?.('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
  if (ctx.openPanel) return;
  event.preventDefault();
  openTool('topics', $('#btn-topics'));
  $('#search-topics')?.focus?.();
});

initAccount(ctx);
initLesson(ctx);
initCourses(ctx);
initChat(ctx);
initOnboarding(ctx);
observeBubbleColumns();

// ── Init ────────────────────────────────────────────────────

let demoRecapSlug = 'game-theory';
let demoRecapLabel = 'Game Theory';

function showDemoRecap() {
  let exchange;
  try {
    // #355: consume the draft before displaying it so a reload cannot show it again.
    const draft = sessionStorage.getItem(DEMO_DRAFT);
    if (!draft) return false;
    sessionStorage.removeItem(DEMO_DRAFT);
    exchange = JSON.parse(draft);
  } catch { return false; }
  if (typeof exchange?.answer !== 'string' || !exchange.answer || typeof exchange.reply !== 'string' || !exchange.reply) return false;
  demoRecapSlug = typeof exchange.catalogSlug === 'string' && exchange.catalogSlug ? exchange.catalogSlug : 'game-theory';
  demoRecapLabel = typeof exchange.courseLabel === 'string' && exchange.courseLabel ? exchange.courseLabel : 'Game Theory';
  $('#demo-recap-title').textContent = `Your ${demoRecapLabel} demo`;
  $('#btn-demo-continue').textContent = `Continue with ${demoRecapLabel}`;
  $('#demo-recap-answer').textContent = exchange.answer;
  $('#demo-recap-reply').textContent = exchange.reply;
  const hasFollowUp = typeof exchange.followUpAnswer === 'string' && exchange.followUpAnswer
    && typeof exchange.followUpReply === 'string' && exchange.followUpReply;
  if ($('#demo-recap-followup')) {
    $('#demo-recap-followup').hidden = !hasFollowUp;
    $('#demo-recap-followup-answer').textContent = hasFollowUp ? exchange.followUpAnswer : '';
    $('#demo-recap-followup-reply').textContent = hasFollowUp ? exchange.followUpReply : '';
    const extra = $('#demo-recap-extra');
    if (extra?.replaceChildren) {
      const moreTurns = Array.isArray(exchange.turns) ? exchange.turns.slice(2) : [];
      const nodes = [];
      for (const turn of moreTurns) {
        if (typeof turn?.answer !== 'string' || typeof turn?.reply !== 'string') continue;
        const studentP = document.createElement('p');
        studentP.className = 'lesson-msg student';
        studentP.textContent = turn.answer;
        const tutorDiv = document.createElement('div');
        tutorDiv.className = 'lesson-msg tutor';
        const avatar = document.createElement('span');
        avatar.className = 'tutor-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = '✦';
        const body = document.createElement('div');
        body.textContent = turn.reply;
        tutorDiv.append(avatar, body);
        nodes.push(studentP, tutorDiv);
      }
      extra.replaceChildren(...nodes);
    }
  }
  $('#demo-recap').hidden = false;
  $('#demo-recap-title').focus();
  return true;
}

$('#btn-demo-continue').addEventListener('click', async () => {
  const button = $('#btn-demo-continue');
  button.disabled = true;
  $('#demo-continue-status').textContent = '';
  if (await ctx.selectTopic(demoRecapSlug)) await ctx.startLesson();
  else $('#demo-continue-status').textContent = `Could not open ${demoRecapLabel}. Please try again.`;
  button.disabled = false;
});

async function restoreTopicBuild() {
  const active = await ctx.loadActiveTopics();
  if (!active) return; // a newer choice owns the picker and its build recovery
  try {
    const res = await fetch('/api/topic-build');
    if (!res.ok) return;
    const builds = await res.json();
    const pending = builds.find((b) => b.status !== 'ready' || !active.includes(b.slug));
    if (pending && !ctx.watchedBuild) ctx.watchTopicBuild(pending.slug, !active.includes(pending.slug));
  } catch { /* Topics remains available if status cannot be fetched. */ }
}
async function initializeLearning() {
  // #562: show a neutral loading label before saved progress and welcome state resolve.
  const loadingTitle = $('#empty-title');
  if (loadingTitle) {
    loadingTitle.textContent = 'Loading your progress…';
    $('#empty-hint').classList.add('hidden');
  }
  // A 5xx is an outage, not a sign-out: stay here and say so (the catch below) instead of going to login.
  const current = await nativeFetch('/api/account');
  if (current.status >= 500) throw new Error('Sign-in is unavailable');
  const session = await current.json();
  let user = session.user;
  if(!user&&!session.local) {
    const refreshed=await nativeFetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'refresh'})});
    if (refreshed.status >= 500) throw new Error('Sign-in is unavailable');
    if(!refreshed.ok){window.location.replace('/login.html'+window.location.search);return;}
    user = (await refreshed.json().catch(() => ({}))).user; // a returning student arrives here
  }
  setDraftOwner(workspaceId({ user }));
  ctx.restoreTutorChat?.();
  const account = user?.id?.startsWith('acct-');
  if (account) $('#btn-delete-account').classList.remove('hidden');
  else ctx.setChatAccess({ remaining: null });
  if (user?.id) ctx.exportButton.classList.remove('hidden');
  if (user?.id) $('#parent-sharing-link').classList.remove('hidden');
  await ctx.finishConnect();
  const params = new URLSearchParams(window.location.search);
  const topic = params.get('topic');
  const demoRecap = user?.id && params.get('demo') === '1' && showDemoRecap();
  // #355: onboarding and lesson recovery can start other flows. Give the demo handoff the first view.
  if (!demoRecap) {
    await restoreTopicBuild();
    const picker = $('#active-topic');
    const drafts = lessonDrafts();
    const pendingTopic = Array.from(picker.options || []).map((option) => option.value).find((slug) => Object.hasOwn(drafts, slug));
    if (!topic && !ctx.latestChoice && pendingTopic) {
      if (!Object.hasOwn(drafts, picker.value)) picker.value = pendingTopic;
      await ctx.startLesson();
    }
    // A link may only pre-select a ready-made topic or one of the student's own (a review
    // reminder, #593); building a custom one must be the student's own click.
    if (topic && /^[a-z0-9-]{1,80}$/.test(topic)) {
      const catalog = await fetch('/api/catalog').then((r) => (r.ok ? r.json() : [])).catch(() => []);
      if (Array.isArray(catalog) && catalog.some((t) => t.slug === topic)) await ctx.selectTopic(topic);
      else if (Array.from(picker.options || []).some((option) => option.value === topic)) {
        picker.value = topic;
        ctx.activeTopicChanged();
      }
    }
  }
  // A topic link is a one-time choice. Reloads should restore the latest lesson's topic (#323).
  if (params.has('topic') || params.has('demo')) {
    params.delete('topic');
    params.delete('demo');
    const rest = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
  }
  storage.remove('opentutor-pending-topic');
  const keyStatus = ctx.loadKeyStatus();
  if (!ctx.openPanel && ctx.panelFromLocation() === 'chat') await keyStatus;
  if (!ctx.openPanel) {
    const panel = ctx.panelFromLocation();
    if (panel === 'chat' && !ctx.canChat()) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    else ctx.showPanel(panel);
  }
  if (!demoRecap) ctx.checkOnboarding();
  else {
    ctx.savedStateStatus = 'ready';
    ctx.showLessonAction();
  }
}
initializeLearning().catch(()=>{ $('#empty-state').textContent='Could not load your workspace. Please refresh to try again.'; });

