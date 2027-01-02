import {
  $, storage, LESSON_DRAFTS, storedLessonDrafts, lessonDrafts, rememberLessonDraft,
  streamLesson, appendToBubble, md, bindGlossary, fitBubbles, formatSlug, escapeHTML,
  submitsOnEnter, counted, plural, TURN_LIMIT, tooLong, speakerPrefix, autoResizeField, updateCharCounter,
} from './state.js';
import { attachVoiceInput } from '../voice-input.js';
import { attachPreview } from '../resource-preview.js';

export function initLesson(ctx) {
// ── Learn view (Socratic multi-turn) ────────────────────────

ctx.activeTopicSlug = null;
ctx.lessonActive = false;
// Which lesson and step the student is answering (#228): the server refuses an answer for another.
ctx.lessonAt = {};
ctx.lessonQuestion = '';
let topicPicked = false;
let recoveryDraft;
let recoveryUnavailable = false;
let answerRequest;
let answerPicker = null;

const syncLessonInput = (el = $('#lesson-input')) => {
  autoResizeField(el);
  updateCharCounter(el, $('#lesson-char-count'));
};

function updateLessonHistorySummary() {
  const summary = $('#lesson-history-summary');
  if (!summary) return;
  const count = $('#lesson-conversation')?.children?.length || 0;
  summary.textContent = count > 0 ? `Earlier turns (${count})` : 'Earlier turns';
}

$('#btn-next').addEventListener('click', () => startLesson());
$('#btn-review').addEventListener('click', () => {
  const topic = dueReviewTopics().find(({ slug }) => !ctx.unfinished.has(slug));
  if (topic) return startLesson({ reviewTopic: topic.slug });
});
const closeLessonMore = () => {
  const more = $('#lesson-more');
  if (more) more.open = false;
};
$('#btn-lesson-answer').addEventListener('click', () => sendLessonAnswer());
$('#btn-lesson-hint').addEventListener('click', requestLessonHint);
$('#btn-lesson-visual').addEventListener('click', () => { closeLessonMore(); return requestLessonVisual(); });
$('#btn-lesson-skip').addEventListener('click', () => { closeLessonMore(); return sendLessonAnswer('skip'); });
$('#btn-lesson-deeper').addEventListener('click', () => { closeLessonMore(); return sendLessonAnswer('go deeper'); });
$('#lesson-more')?.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !$('#lesson-more')?.open) return;
  event.preventDefault();
  event.stopPropagation();
  closeLessonMore();
  $('#lesson-more-summary')?.focus?.();
});
$('#btn-lesson-recover').addEventListener('click', () => {
  if (recoveryUnavailable) {
    rememberLessonDraft(ctx.activeTopicSlug, null, recoveryDraft);
    $('#active-topic').value = ctx.activeTopicSlug;
    return startLesson();
  }
  return checkInterruptedAnswer();
});
window.addEventListener?.('offline', () => answerRequest?.abort());
window.addEventListener?.('online', checkInterruptedAnswer);
window.addEventListener?.('pageshow', (event) => {
  if (event.persisted) window.location.reload(); // Reverify the account before restoring a cached draft.
});
window.addEventListener?.('storage', (event) => {
  if (event.key === LESSON_DRAFTS && ctx.draftOwner && storedLessonDrafts()?.owner !== ctx.draftOwner) {
    window.location.reload();
  }
});
document.addEventListener?.('visibilitychange', () => {
  if (document.visibilityState === 'hidden') stopVoice(); // #25
  if (document.visibilityState !== 'visible') return;
  // A suspended page can return with a stalled response. Ask the server where it stands.
  if (answerRequest) answerRequest.abort('resume lesson');
  else checkInterruptedAnswer();
});

// ── Companion (#263, #268) ────────────────────────────────────
// The book with a face, at a few moments: in a lesson, when it starts, while an answer is read, at a right
// answer and at a second miss in a row; in the chat, when it opens and while a reply is written. It steps
// back while the student types, and a tap hides it everywhere for the session.
const COMPANION_MOMENTS = {
  idle: ['idle', 'Ready when you are.'],
  thinking: ['thinking', 'Reading your answer.'],
  deeper: ['thinking', 'Going a little deeper.'],
  right: ['right', "That's it. Now it's yours."],
  stuck: ['stuck', 'Try the smallest version of the problem first.'],
  'chat-idle': ['idle', "What's on your mind?"],
  'chat-thinking': ['thinking', 'Thinking it over.'],
};
// #270: what a tap on it says, for what is on screen: only what the page really offers there.
const COMPANION_TIPS = {
  options: 'Tap a suggested answer, or answer in your own words.',
  lesson: 'Answer in your own words. A sentence or two is enough.',
  chat: 'Ask me anything: a question, an example, or a quick explanation.',
};
let companionAway = false;
try { companionAway = sessionStorage.getItem('ot_companion') === 'hidden'; } catch { /* storage may be off */ }
// #460: opening Ask leaves the lesson's companion in place so it can't move the question.
const companionFor = { learn: null, chat: null };
const companionIds = { learn: '#companion', chat: '#chat-companion' };
ctx.studentName = null; // what the welcome calls them (#278)
function companion(moment, view = 'learn') {
  companionFor[view] = COMPANION_MOMENTS[moment] ? moment : null;
  if (view === 'learn') $('#lesson-stage')?.classList.toggle('is-thinking', COMPANION_MOMENTS[moment]?.[0] === 'thinking');
  showCompanion(view);
}
function showCompanion(view, tip) {
  const el = $(companionIds[view]);
  const known = tip ? ['idle', tip] : COMPANION_MOMENTS[companionFor[view]];
  if (companionAway || !known || (view === 'chat' && !ctx.canChat())) return void el.classList.add('hidden');
  el.dataset.state = '';
  void el.offsetWidth; // replay a one-shot reaction
  el.dataset.state = known[0];
  const greeting = view === 'chat' && companionFor.chat === 'chat-idle' && ctx.studentName;
  $(`${companionIds[view]}-says`).textContent = !tip && greeting ? `What's on your mind, ${ctx.studentName}?` : known[1];
  el.classList.remove('hidden');
}
const companionArt = $('#companion-tip').querySelector?.('svg');
if (companionArt) $('#chat-companion-tip').appendChild(companionArt.cloneNode(true));
for (const [view, id] of Object.entries(companionIds)) {
  $(`${id}-tip`).addEventListener('click', () => {
    const options = !$('#answer-options').classList.contains('hidden') && $('#answer-options').children.length > 0;
    showCompanion(view, COMPANION_TIPS[view === 'chat' ? 'chat' : options ? 'options' : 'lesson']);
  });
  $(`${id}-hide`).addEventListener('click', () => {
    companionAway = true;
    for (const selector of Object.values(companionIds)) $(selector).classList.add('hidden');
    try { sessionStorage.setItem('ot_companion', 'hidden'); } catch { /* the choice lasts this page */ }
  });
}

// An IME can use Enter to commit text. Some browsers report only keyCode 229 (#323).

const lessonInput = $('#lesson-input');
if (lessonInput) {
  lessonInput.addEventListener('input', () => {
    syncLessonInput(lessonInput);
    if (lessonInput.value.trim()) companion(null);
    saveLessonInput();
  });
  lessonInput.addEventListener('keydown', (e) => {
    if (submitsOnEnter(e)) {
      e.preventDefault();
      sendLessonAnswer();
    }
  });
}

// #25: dictated text counts as typed: the companion steps back and the lesson draft is kept.
ctx.lessonVoice = attachVoiceInput({
  view: window, field: $('#lesson-input'), button: $('#btn-lesson-voice'), status: $('#lesson-voice-status'),
  onText: () => { syncLessonInput(); companion(null); saveLessonInput(); },
});
ctx.chatVoice = attachVoiceInput({
  view: window, field: $('#chat-input'), button: $('#btn-chat-voice'), status: $('#chat-voice-status'),
  onText: () => { autoResizeField($('#chat-input')); updateCharCounter($('#chat-input'), $('#chat-char-count')); companion(null, 'chat'); },
});
function stopVoice() {
  ctx.lessonVoice.stop();
  ctx.chatVoice.stop();
}

let activeRefresh;
function loadActiveTopics({ choice = ctx.latestChoice } = {}) {
  // Refreshes for the same choice share their result, so every caller waits until
  // the picker is populated. A later choice gets its own request and owns the UI.
  if (activeRefresh?.choice === choice) return activeRefresh.promise;
  const refresh = { choice };
  refresh.promise = readActiveTopics(choice).finally(() => {
    if (activeRefresh === refresh) activeRefresh = null;
  });
  activeRefresh = refresh;
  return refresh.promise;
}

async function readActiveTopics(choice) {
  const asked = ++progressAsked;
  const res = await fetchProgress();
  if (!res.ok) throw new Error('Could not load your topics.'); // keep the list it has
  const data = await res.json();
  showProgress(data, asked); // the numbers go by when they were asked for, not by which choice asked
  // A stale snapshot must not rewrite the picker after a newer course was chosen.
  if (choice !== ctx.latestChoice) return null;
  const select = $('#active-topic');
  const prev = select.value;
  select.innerHTML = '<option value="">Select a course…</option>';
  for (const slug of data.active_topics || []) {
    const opt = document.createElement('option');
    opt.value = slug;
    opt.textContent = formatSlug(slug);
    select.appendChild(opt);
  }
  if (prev && data.active_topics?.includes(prev)) select.value = prev;
  // #203: a returning student lands on the topic of their latest lesson, not on "Select a topic".
  // Once per page view: an empty picker after that is the student's own choice.
  else if ((prev || !topicPicked) && data.active_topics?.length) {
    const latest = [...(data.history || [])].reverse().find((h) => data.active_topics.includes(h.topic))?.topic;
    select.value = latest || data.active_topics[0];
  }
  topicPicked = true;
  showLessonAction();
  return data.active_topics || [];
}

// ── Progress (#292) ─────────────────────────────────────────
// The streak and this week's lessons, in the header beside the brand. No lesson yet, or a broken streak, leaves its
// part out: nothing is shown as lost, and never as 0.
ctx.progressStats = {}; // the latest GET /api/progress: the course switcher reads each topic's accuracy here
// Each request is numbered. An answer to an older request than the one on screen, say one asked
// before a lesson was counted and answered after, changes nothing.
let progressAsked = 0;
let progressShown = 0;
const streakText = (days) => (counted(days) ? `🔥 ${plural(days, 'day')}` : '');
// #310: the streak and the week are counted in the student's days, so the server is told their time zone.
const fetchProgress = () => fetch('/api/progress', { headers: { 'X-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone } });

function showProgress(data, asked) {
  if (asked < progressShown) return;
  progressShown = asked;
  ctx.progressStats = data || {};
  const week = counted(data?.lessonsThisWeek) ? `${plural(data.lessonsThisWeek, 'lesson')} this week` : '';
  const line = [streakText(data?.streak), week].filter(Boolean).join(' · ');
  $('#stats-line').textContent = line;
  $('#stats-line').classList.toggle('hidden', !line);
  renderSidebarCourses();
  showReviewAction();
  if (ctx.openPanel === 'topics' && ctx.allTopics.length) refreshTopics();
}

function updateThreadHeader() {
  const header = $('#thread-header');
  if (!header) return;
  const slug = (ctx.lessonActive && ctx.activeTopicSlug) || $('#active-topic')?.value || '';
  if (!slug) {
    header.classList.add('hidden');
    return;
  }
  const bySlug = new Map((ctx.progressStats?.topics || []).map((t) => [t.slug, t]));
  const info = bySlug.get(slug);
  const titleEl = $('#thread-title');
  const subEl = $('#thread-subtitle');
  if (titleEl) titleEl.textContent = formatSlug(slug);
  if (subEl) {
    const completed = info?.completed || 0;
    const total = info?.total || 0;
    const teacher = ctx.activeTeacher?.slug === slug && ctx.activeTeacher?.name ? ctx.activeTeacher : null;
    const teacherPart = teacher ? `with ${teacher.fullName || teacher.name}` : '';
    const progressPart = total
      ? `${completed}/${total} lessons${ctx.unfinished.has(slug) ? ' · in progress' : ''}`
      : (ctx.unfinished.has(slug) ? 'in progress' : '');
    subEl.textContent = [teacherPart, progressPart].filter(Boolean).join(' · ');
    subEl.title = teacher?.style ? `${teacher.fullName || teacher.name} — ${teacher.style}` : '';
  }
  header.classList.remove('hidden');
}

function renderWorkstreamList(container, { onSelect, newButtonId, newButtonTrigger } = {}) {
  if (!container?.replaceChildren) return;
  const active = ctx.progressStats?.active_topics || [];
  const bySlug = new Map((ctx.progressStats?.topics || []).map((t) => [t.slug, t]));
  const picked = $('#active-topic')?.value || ctx.activeTopicSlug || '';
  const label = document.createElement('p');
  label.className = 'sidebar-courses-label';
  label.textContent = 'Workstreams';
  const items = active.slice(0, 8).map((slug) => {
    const info = bySlug.get(slug);
    const completed = info?.completed || 0;
    const total = info?.total || 0;
    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
    const inProgress = ctx.unfinished.has(slug);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sidebar-course-btn${slug === picked ? ' is-active' : ''}`;
    btn.dataset.slug = slug;
    if (slug === picked) btn.setAttribute('aria-current', 'page');
    btn.innerHTML = `<span class="sidebar-course-meta"><span>${inProgress ? '<span class="sidebar-course-dot" aria-hidden="true"></span>' : ''}${escapeHTML(formatSlug(slug))}</span>${total ? `<span class="sidebar-course-count">${completed}/${total}</span>` : ''}</span><span class="sidebar-course-bar" aria-hidden="true"><span class="sidebar-course-fill"></span></span>`;
    const fill = btn.querySelector?.('.sidebar-course-fill');
    if (fill?.style) fill.style.width = `${pct}%`;
    btn.addEventListener('click', () => {
      onSelect?.();
      if (ctx.openPanel === 'chat') ctx.closeTool({ returnToLesson: true });
      $('#active-topic').value = slug;
      ctx.newChoice();
      showLessonAction();
      ctx.startLesson?.();
    });
    return btn;
  });
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  if (newButtonId) addBtn.id = newButtonId;
  addBtn.className = 'sidebar-new-workstream';
  addBtn.textContent = '+ New workstream';
  addBtn.addEventListener('click', () => {
    onSelect?.();
    ctx.openTool('topics', newButtonTrigger || addBtn);
  });
  container.replaceChildren(label, ...items, addBtn);
}

function renderSidebarCourses() {
  renderWorkstreamList($('#sidebar-courses'), { newButtonId: 'btn-new-workstream' });
  renderWorkstreamList($('#drawer-courses'), {
    newButtonId: 'btn-drawer-new-workstream',
    newButtonTrigger: $('#btn-mobile-threads'),
    onSelect: () => ctx.closeThreadsDrawer?.(),
  });
  updateThreadHeader();
}

// A topic card never shows fewer lessons than the student has been shown for it. The most lessons seen
// per topic, from any topic list or progress answer, is kept, and every list is brought up to it: the
// numbers may arrive after the list, a slow list after them, or an older list after a newer one.
const reached = new Map();
function takeProgress() {
  const seen = (stat) => {
    if (Number.isInteger(stat?.completed) && stat.completed > (reached.get(stat.slug)?.completed ?? -1)) {
      reached.set(stat.slug, { completed: stat.completed, total: stat.total, percent: stat.percent });
    }
  };
  (Array.isArray(ctx.progressStats.topics) ? ctx.progressStats.topics : []).forEach(seen);
  ctx.allTopics.forEach(seen);
  for (const topic of ctx.allTopics) {
    const most = reached.get(topic.slug);
    if (most && most.completed > topic.completed) Object.assign(topic, most);
  }
}

function refreshTopics() {
  takeProgress();
  ctx.filterTopics();
}

/** The numbers now: this answer, or a newer one already on screen. Null if this request failed. */
async function loadProgress() {
  const asked = ++progressAsked;
  const res = await fetchProgress();
  if (!res.ok) return null;
  showProgress(await res.json(), asked);
  return ctx.progressStats;
}

// Review of #273: two starts can overlap (two course offers, a welcome button and Next lesson).
// The newest one wins: an older one answering late changes nothing on screen.
let lessonStart = 0;
// And the latest thing the student chose, a lesson or a course offered in the chat, is the one that
// opens: a course still being added or built never takes the screen from a later choice.
ctx.latestChoice = 0;
let cancelPendingStart;
function newChoice() {
  cancelPendingStart?.();
  return ++ctx.latestChoice;
}

// #193: courses with a question waiting, as the server's welcome or an opened lesson showed them.
ctx.unfinished = new Set();
// #562: stay in a neutral loading state until /api/user resolves so returning learners never see
// first-lesson copy flash before saved progress and in-flight lessons arrive.
ctx.savedStateStatus = 'pending'; // 'pending' | 'ready' | 'failed'
const homeStatePending = () => ctx.savedStateStatus === 'pending' && !ctx.lessonActive && !ctx.latestChoice;

function dueReviewTopics() {
  return (ctx.progressStats.topics || []).filter(({ scheduledReviews }) => counted(scheduledReviews));
}

function renderMemoryDeck() {
  const container = $('#memory-deck');
  if (!container?.replaceChildren) return;
  const deck = ctx.progressStats?.memoryDeck;
  if (homeStatePending() || !deck || !counted(deck.total)) {
    container.classList.add('hidden');
    container.replaceChildren();
    return;
  }
  const dueCount = counted(deck.due) ? deck.due : 0;
  const masteredCount = counted(deck.mastered) ? deck.mastered : 0;
  const head = document.createElement('div');
  head.className = 'memory-deck-head';
  const title = document.createElement('p');
  title.className = 'memory-deck-title';
  title.textContent = 'Memory deck';
  const summary = document.createElement('p');
  summary.className = 'memory-deck-summary';
  const parts = dueCount
    ? [`${plural(dueCount, 'card')} due`, ...(masteredCount ? [`${masteredCount} mastered`] : []), `${deck.total} total`]
    : ['All caught up', `${plural(deck.total, 'concept')}`, ...(masteredCount ? [`${masteredCount} mastered`] : [])];
  summary.textContent = parts.join(' · ');
  head.appendChild(title);
  head.appendChild(summary);

  const dueCards = Array.isArray(deck.dueCards) ? deck.dueCards : [];
  if (!dueCards.length) {
    container.replaceChildren(head);
    container.classList.remove('hidden');
    return;
  }
  const list = document.createElement('ul');
  list.className = 'memory-deck-list';
  for (const card of dueCards) {
    if (!card?.topicSlug || !card?.concept) continue;
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'memory-deck-card';
    btn.dataset.topicSlug = card.topicSlug;
    btn.dataset.concept = card.concept;
    const blocked = ctx.unfinished.has(card.topicSlug);
    btn.disabled = blocked || Boolean(cancelPendingStart);
    if (blocked) btn.title = 'Continue your unfinished lesson first.';

    const conceptEl = document.createElement('span');
    conceptEl.className = 'memory-deck-concept';
    conceptEl.textContent = card.concept;

    const metaEl = document.createElement('span');
    metaEl.className = 'memory-deck-meta';
    const topicLabel = card.topic || formatSlug(card.topicSlug);
    metaEl.textContent = blocked ? `${topicLabel} · Finish lesson first` : `${topicLabel} · Quick review →`;

    btn.appendChild(conceptEl);
    btn.appendChild(metaEl);
    btn.addEventListener('click', () => {
      startLesson({ reviewTopic: card.topicSlug, reviewConcept: card.concept });
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  container.replaceChildren(head, list);
  container.classList.remove('hidden');
}

function showReviewAction() {
  const button = $('#btn-review');
  const topics = dueReviewTopics();
  const count = topics.reduce((total, { scheduledReviews }) => total + scheduledReviews, 0);
  button.classList.toggle('hidden', homeStatePending() || !count);
  button.textContent = count ? `Review ${plural(count, 'concept')}` : '';
  // #357, #589: keep the same-topic question available for Continue while other courses can be reviewed,
  // and surface the reason inline for touch devices.
  const available = topics.some(({ slug }) => !ctx.unfinished.has(slug));
  button.disabled = !available || Boolean(cancelPendingStart);
  const blockedHint = count && !available ? 'Continue your lesson to get back to review.' : '';
  button.title = blockedHint;
  const hint = $('#review-hint');
  if (hint) {
    hint.textContent = blockedHint;
    hint.classList.toggle('hidden', homeStatePending() || !blockedHint);
  }
  renderMemoryDeck();
}

function setZenFocus(on) {
  const appEl = $('#app');
  const btn = $('#btn-lesson-focus');
  if (!appEl) return;
  const next = Boolean(on && appEl.classList.contains('lesson-focus'));
  appEl.classList.toggle('focus-zen', next);
  if (btn) {
    btn.setAttribute('aria-pressed', String(next));
    btn.textContent = next ? 'Exit focus' : 'Focus';
  }
}

function syncLessonFocus() {
  const appEl = $('#app');
  const inLessonView = Boolean(
    ($('#lesson-area') && !$('#lesson-area').classList.contains('hidden'))
    || ($('#lesson-loading') && !$('#lesson-loading').classList.contains('hidden')),
  );
  appEl?.classList.toggle('lesson-focus', inLessonView);
  if (!inLessonView) setZenFocus(false);
  $('#btn-lesson-home')?.classList.toggle('hidden', !inLessonView);
  $('#btn-lesson-focus')?.classList.toggle('hidden', !inLessonView);
}

function exitLessonToHome() {
  if (cancelPendingStart) cancelPendingStart();
  // #713: Invalidate any in-flight answer, hint, visual, or recovery callbacks
  // so a late response never re-opens the lesson over Home, while keeping the saved draft intact.
  lessonStart++;
  answerRequest?.abort('exit home');
  const slug = ctx.activeTopicSlug;
  const wasActive = ctx.lessonActive;
  ctx.lessonVoice?.stop?.();
  ctx.lessonActivity?.pause?.();
  ctx.lessonActive = false;
  if (wasActive && slug) ctx.unfinished.add(slug);
  setLessonRequestPending(false);
  clearLessonPreview();
  showAnswerRecovery(null);
  $('#lesson-loading')?.classList.add('hidden');
  $('#lesson-area')?.classList.add('hidden');
  $('#empty-state')?.classList.remove('hidden');
  setZenFocus(false);
  if (wasActive && slug) {
    const items = $('#welcome-courses')?.children;
    if (items) {
      for (const li of items) {
        if (li.dataset?.slug === slug) {
          const cardBtn = li.querySelector?.('button');
          if (cardBtn) cardBtn.textContent = '▶ Continue';
          break;
        }
      }
    }
  }
  showLessonAction();
  const focusTarget = (!$('#welcome')?.classList.contains('hidden') && $('#welcome-courses .primary'))
    || (!$('#btn-next')?.classList.contains('hidden') && $('#btn-next'))
    || $('#btn-topics');
  focusTarget?.focus?.({ preventScroll: true });
}

$('#btn-lesson-home')?.addEventListener('click', exitLessonToHome);
$('#btn-lesson-focus')?.addEventListener('click', () => {
  const appEl = $('#app');
  if (!appEl?.classList.contains('lesson-focus')) return;
  setZenFocus(!appEl.classList.contains('focus-zen'));
});
document.addEventListener?.('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const appEl = $('#app');
  if (!appEl?.classList.contains('focus-zen')) return;
  if (ctx.openPanel || $('#view-threads')?.open || $('#lesson-more')?.open) return;
  if ($('#onboarding-overlay') && !$('#onboarding-overlay').classList.contains('hidden')) return;
  event.preventDefault();
  setZenFocus(false);
  if (document.activeElement !== $('#lesson-input')) $('#btn-lesson-focus')?.focus?.({ preventScroll: true });
});

// #460: the switcher picks the course, and the home shows the next action for that choice.
function showLessonAction() {
  const picked = $('#active-topic').value;
  const loadingHome = homeStatePending();
  $('#btn-next').textContent = ctx.unfinished.has(picked) ? 'Continue lesson' : 'Next lesson';
  const showNext = Boolean(picked && !loadingHome && !(ctx.lessonActive && picked === ctx.activeTopicSlug));
  $('#btn-next').classList.toggle('hidden', !showNext);
  $('#selected-course').classList.toggle('hidden', !showNext);
  $('#selected-course').textContent = picked ? formatSlug(picked) : '';
  const title = $('#empty-title'); // absent once an error message has replaced the empty state
  if (title && $('#welcome').classList.contains('hidden')) {
    if (loadingHome) {
      title.textContent = 'Loading your progress…';
      $('#empty-hint').classList.add('hidden');
    } else {
      const started = ctx.progressStats.history?.some(({ topic }) => topic === picked);
      title.textContent = !picked ? 'What are you curious about today?'
        : ctx.unfinished.has(picked) ? 'Pick up where you left off.'
          : started ? 'Ready for your next lesson?'
            : ctx.savedStateStatus === 'failed' ? 'Ready to learn?'
              : 'Ready for your first lesson?';
      $('#empty-hint').classList.toggle('hidden', Boolean(picked));
    }
  }
  ctx.showChatContext();
  renderSidebarCourses();
  showReviewAction();
  syncLessonFocus();
}

/** Opens a lesson or due review: 'opened' with its question on screen, 'complete' when done, else null. */
async function startLesson({ reviewTopic, reviewConcept } = {}) {
  const slug = reviewTopic || $('#active-topic').value;
  if (!slug) return null;

  const choice = newChoice();
  const mine = ++lessonStart;
  const current = () => mine === lessonStart && choice === ctx.latestChoice;
  const loading = $('#lesson-loading');
  let loadingTimer;
  cancelPendingStart = () => {
    if (mine !== lessonStart) return;
    lessonStart++;
    cancelPendingStart = null;
    clearTimeout(loadingTimer);
    $('#btn-next').disabled = false;
    loading.classList.add('hidden');
    $('#lesson-area').classList.add('hidden');
    $('#empty-state').classList.remove('hidden');
    showReviewAction();
    syncLessonFocus();
  };
  ctx.activeTopicSlug = slug;
  ctx.lessonActive = false;
  ctx.lastDebrief = null;
  ctx.debriefSent = false;
  showAnswerRecovery(null);
  $('#btn-lesson-recover').disabled = false;
  $('#lesson-input').readOnly = false;
  ctx.lessonAt = {};
  ctx.lessonQuestion = '';
  showLessonAction();
  companion(null);
  showOptions(null);
  $('#lesson-input-area').classList.add('hidden');
  $('#lesson-input').value = '';
  syncLessonInput();
  setLessonRequestPending(false);
  $('#lesson-meta').textContent = '';
  $('#lesson-progress').textContent = '';
  setLessonNote('');
  $('#lesson-prompt').replaceChildren();
  $('#lesson-generated-visual').replaceChildren();
  showLessonActivity(null);
  $('#lesson-status').textContent = '';
  clearLessonPreview();
  $('#lesson-conversation').replaceChildren();
  $('#lesson-history').open = false;
  $('#lesson-history').classList.add('hidden');
  updateLessonHistorySummary();
  $('#lesson-loading-detail').textContent = 'The tutor is planning your questions. This can take a few seconds.';
  // #469: move off the starting control before it is disabled or hidden.
  loading.classList.remove('hidden');
  if (!ctx.openPanel) loading.focus();
  $('#btn-next').disabled = true;
  // #464: acknowledge the wait without claiming progress the planner hasn't reported.
  loadingTimer = setTimeout(() => {
    if (current()) $('#lesson-loading-detail').textContent = 'Still planning your questions. The first one will appear here when it’s ready.';
  }, 5000);
  $('#lesson-area').classList.add('hidden');
  $('#empty-state').classList.add('hidden');
  const demoRecap = $('#demo-recap');
  if (demoRecap) demoRecap.hidden = true;
  syncLessonFocus();

  try {
    const drafts = lessonDrafts();
    const draft = Object.hasOwn(drafts, slug) && drafts[slug];
    if (draft) {
      // Check the saved question before restoring input or opening anything new.
      ctx.lessonActive = true;
      showLessonAction();
      $('#lesson-area').classList.remove('hidden');
      $('#lesson-input-area').classList.remove('hidden');
      $('#lesson-input').value = isControlCommand(draft.text) ? '' : draft.text;
      syncLessonInput();
      showAnswerRecovery(draft);
      await checkInterruptedAnswer();
      return current() ? 'opened' : null;
    }

    const data = await streamLesson({
      topicSlug: slug,
      ...(reviewTopic && { review: true }),
      ...(reviewTopic && reviewConcept && { reviewConcept }),
    }, (chunk) => {
      if (!current()) return;
      $('#lesson-area').classList.remove('hidden');
      appendToBubble($('#lesson-preview'), chunk);
    });
    if (!current()) return null;

    if (data.done) {
      ctx.unfinished.delete(slug);
      $('#lesson-meta').textContent = 'Complete';
      showLessonPrompt(data.message);
      showCourseSuggestions(data.nextTopics);
      loadProgress().catch(() => {});
    } else {
      $('#lesson-meta').textContent = `${data.lesson.module ? `${data.lesson.module} — ` : ''}Day ${data.lesson.day}: ${data.lesson.title}`;
      ctx.activeTeacher = data.teacher?.name ? { slug, ...data.teacher } : null;
      updateThreadHeader();
      // #159: a reload resumes at the last tutor message; reviews and mastery gates carry context (#149, #620).
      setLessonNote([data.resumed && 'Picking up where you left off.', data.note].filter(Boolean).join(' '), data.lesson?.gate);
      restoreEarlierTurns(data);
      showLessonPrompt(data.reply, data);
      showLessonStep(data);
      companion('idle');
    }
    return data.done ? 'complete' : 'opened';
  } catch (err) {
    if (current()) {
      $('#lesson-meta').textContent = 'Error';
      showLessonPrompt(err.message);
      if (reviewTopic) loadProgress().catch(() => {});
    }
    return null;
  } finally {
    clearTimeout(loadingTimer);
    if (current()) {
      cancelPendingStart = null;
      if (!recoveryDraft) clearLessonPreview();
      $('#btn-next').disabled = false;
      if (document.activeElement === loading) {
        if (recoveryDraft) $('#btn-lesson-recover').focus();
        else focusLessonPrompt();
      }
      loading.classList.add('hidden');
      showReviewAction();
    }
    ctx.loadKeyStatus().catch(() => {});
  }
}

// #616: a resumed lesson brings back its Earlier turns, collapsed, as the server saved them.
function restoreEarlierTurns({ earlier, linkResources } = {}) {
  if (!Array.isArray(earlier) || !earlier.length) return;
  const history = $('#lesson-conversation');
  history.replaceChildren();
  for (const turn of earlier) {
    if (typeof turn?.text !== 'string') continue;
    appendLessonMsg(turn.role === 'student' ? 'student' : 'tutor', turn.text, history, { linkResources });
  }
  $('#lesson-history').open = false;
  $('#lesson-history').classList.toggle('hidden', !history.children.length);
  updateLessonHistorySummary();
}

function showLessonStep(data, confidence) {
  ctx.lessonActive = true;
  ctx.unfinished.add(ctx.activeTopicSlug);
  // #291: Go deeper can replace the question at the same displayed step.
  ctx.lessonAt = { lessonId: data.lessonId, step: data.step, ...(data.revision && { revision: data.revision }) };
  $('#btn-lesson-deeper').classList.toggle('hidden', data.canGoDeeper === false || Boolean(data.lesson?.review || data.lesson?.scene));
  const { step, totalSteps } = data;
  // #464: the lesson can shorten, expand or retry while the student is in it.
  $('#lesson-progress').textContent = Number.isInteger(step) && Number.isInteger(totalSteps) && step >= 0 && step < totalSteps
    ? `Step ${step + 1}` : '';
  showOptions(data.options);
  showLessonActivity(data.scene);
  showConfidence(data.askConfidence, confidence);
  $('#lesson-help').open = false;
  closeLessonMore();
  $('#lesson-input-area').classList.remove('hidden');
  showLessonAction();
}

ctx.lessonActivity = null;
let activityRequest = 0;

async function showLessonActivity(scene) {
  const request = ++activityRequest;
  const root = $('#lesson-activity');
  if (scene?.id !== 'moon-phases') {
    ctx.lessonActivity?.dispose();
    ctx.lessonActivity = null;
    root.replaceChildren();
    return;
  }
  if (ctx.lessonActivity) {
    ctx.lessonActivity.update(scene.stage);
    return;
  }
  try {
    // #363: only the marked lesson downloads its activity; a late import
    // must never mount over a different lesson or an earlier tutor turn.
    const { mountMoonPhases } = await import('../lessons/moon-phases.js');
    if (request === activityRequest) ctx.lessonActivity = mountMoonPhases(root, scene.stage);
  } catch {
    if (request === activityRequest) root.textContent = 'The Moon phases activity could not load. Refresh this page to try again.';
  }
}

function showLessonPrompt(text, options) {
  ctx.lessonQuestion = text || '';
  $('#lesson-generated-visual').replaceChildren();
  $('#lesson-area').classList.remove('hidden');
  syncLessonFocus();
  const prompt = $('#lesson-prompt');
  // #469: on the closing turn, announce the completion message alongside the feedback.
  prompt.setAttribute('aria-atomic', String(Boolean(options?.done)));
  prompt.replaceChildren();
  appendLessonMsg('tutor', text, prompt, options);
  if (!options?.done) appendLessonResources(prompt, options?.linkResources);
}

function appendLessonResources(container, resources) {
  if (!resources?.length) return;

  // #293: Use the server's checked lesson links so suggestions in the tutor's reply stay out of the list.
  const list = document.createElement('ul');
  for (const resource of resources) {
    let url;
    try { url = new URL(resource); } catch { continue; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    const host = url.hostname.replace(/\.$/, '');
    const video = host === 'youtu.be' || /(^|\.)youtube(-nocookie)?\.com$/.test(host);
    const link = document.createElement('a');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `${video ? 'Video' : 'Read'} · ${resource}`;
    const item = document.createElement('li');
    item.appendChild(link);
    attachPreview(item, link); // #461
    list.appendChild(item);
  }
  if (!list.children.length) return;

  const details = document.createElement('details');
  details.className = 'lesson-resources';
  const summary = document.createElement('summary');
  summary.textContent = 'Watch / Read';
  details.appendChild(summary);
  details.appendChild(list);
  container.appendChild(details);
}

function focusLessonPrompt(options) {
  // #364: focusing the answer box here would pull the question away and open a phone keyboard.
  if (!ctx.openPanel) $('#lesson-prompt').focus(options);
}

function setLessonRequestPending(pending) {
  // #25: a send, a hint or a new question ends dictation, so a late result can't refill the box.
  ctx.lessonVoice.stop();
  $('#btn-lesson-voice').disabled = pending;
  $('#lesson-input').disabled = pending;
  if (!pending) $('#lesson-input').readOnly = false;
  $('#btn-lesson-answer').disabled = pending;
  $('#btn-lesson-hint').disabled = pending;
  $('#btn-lesson-visual').disabled = pending;
  $('#btn-lesson-skip').disabled = pending;
  $('#btn-lesson-deeper').disabled = pending;
  for (const option of $('#answer-options').children) option.disabled = pending;
  for (const choice of $('#confidence-choices').children) choice.disabled = pending;
}

// #210: how sure the student is of the answer they are about to send. Optional, and a second tap
// takes it back. It stays with the draft until the reply is committed.
let lessonConfidence = null;
const CONTROL_COMMANDS = new Set(['skip', 'move on', 'go deeper', 'explain more']);
const normalizeControl = (text) => String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
const isControlCommand = (text) => CONTROL_COMMANDS.has(normalizeControl(text));

function saveLessonInput() {
  if (ctx.lessonActive && !recoveryDraft && ctx.lessonAt.lessonId) {
    rememberLessonDraft(ctx.activeTopicSlug, { ...ctx.lessonAt, text: lessonInput.value, ...lessonRating() });
  }
}

const lessonRating = () => lessonConfidence && { confidence: lessonConfidence };

function showConfidence(asked, confidence) {
  lessonConfidence = asked && Number.isInteger(confidence) && confidence >= 1 && confidence <= 5 ? confidence : null;
  const choices = asked ? [1, 2, 3, 4, 5].map((value) => {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.className = 'secondary confidence-choice';
    choice.textContent = String(value);
    choice.setAttribute('aria-pressed', String(lessonConfidence === value));
    choice.addEventListener('click', () => {
      lessonConfidence = lessonConfidence === value ? null : value;
      for (const other of $('#confidence-choices').children) {
        other.setAttribute('aria-pressed', String(other.textContent === String(lessonConfidence)));
      }
      saveLessonInput();
    });
    return choice;
  }) : [];
  $('#confidence-choices').replaceChildren(...choices);
  $('#confidence').classList.toggle('hidden', !asked);
}

async function requestLessonHint() {
  if (!ctx.lessonActive || $('#btn-lesson-hint').disabled) return;
  const started = lessonStart;
  const status = $('#lesson-status');
  setLessonRequestPending(true);
  status.textContent = 'Getting a hint…';
  try {
    const data = await streamLesson({ topicSlug: ctx.activeTopicSlug, ...ctx.lessonAt, hint: true });
    if (started === lessonStart) {
      status.textContent = `Hint: ${data.hint}`;
      showOptions(data.options);
    }
  } catch (err) {
    if (started === lessonStart) status.textContent = `Error: ${err.message}`;
  } finally {
    if (started === lessonStart) setLessonRequestPending(false);
  }
}

async function requestLessonVisual() {
  if (!ctx.lessonActive || $('#btn-lesson-visual').disabled) return;
  const started = lessonStart;
  const status = $('#lesson-status');
  setLessonRequestPending(true);
  status.textContent = 'Creating a visual…';
  try {
    const { svg, image, video, scene, dashboard, sandbox, alt } = await streamLesson({ topicSlug: ctx.activeTopicSlug, ...ctx.lessonAt, visual: true });
    if (started !== lessonStart) return;
    const container = $('#lesson-generated-visual');
    if (scene) {
      const { createLessonScene } = await import('../lesson-scene.js');
      if (started !== lessonStart) return;
      container.replaceChildren(createLessonScene(scene));
    } else if (dashboard) {
      const { createLessonDashboard } = await import('../lesson-dashboard.js');
      if (started !== lessonStart) return;
      container.replaceChildren(createLessonDashboard(dashboard));
    } else if (sandbox) {
      const { createLessonSandbox } = await import('../lesson-sandbox.js');
      if (started !== lessonStart) return;
      container.replaceChildren(createLessonSandbox(sandbox));
    } else if (video) {
      // #54: Keep a text alternative available even when the clip cannot play.
      const player = document.createElement('video');
      player.defaultMuted = player.muted = true;
      player.loop = player.playsInline = player.controls = true;
      player.preload = 'none';
      player.src = video;
      const description = document.createElement('p');
      description.id = 'lesson-generated-video-description';
      description.textContent = alt;
      player.setAttribute('aria-describedby', description.id);
      container.replaceChildren(player, description);
    } else {
      // #533: SVG from the model stays in the browser's image context.
      const img = document.createElement('img');
      img.alt = alt;
      img.src = image || 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      container.replaceChildren(img);
    }
    status.textContent = 'Visual ready.';
  } catch (err) {
    if (started === lessonStart) status.textContent = `Error: ${err.message}`;
  } finally {
    if (started === lessonStart) setLessonRequestPending(false);
    ctx.loadKeyStatus().catch(() => {});
  }
}

function clearLessonPreview() {
  const preview = $('#lesson-preview');
  preview.setAttribute('aria-hidden', 'true');
  preview.dataset.raw = '';
  preview.innerHTML = '';
  $('#lesson-preview-status').classList.add('hidden');
}

// The server refuses a longer turn (lib/core/llm-access.js). Say so here, and keep the text in its box.

function showAnswerRecovery(draft, unavailable = false) {
  recoveryDraft = draft;
  recoveryUnavailable = unavailable;
  if (!draft) answerPicker = null;
  const button = $('#btn-lesson-recover');
  button.textContent = unavailable ? 'Open current lesson' : 'Check answer';
  button.classList.toggle('hidden', !draft);
}

async function checkInterruptedAnswer() {
  const button = $('#btn-lesson-recover');
  if (!recoveryDraft || recoveryUnavailable || button.disabled) return;
  const draft = recoveryDraft;
  const topic = ctx.activeTopicSlug;
  const started = lessonStart;
  const status = $('#lesson-status');
  const checkingFromButton = document.activeElement === button;
  status.textContent = 'Checking saved lesson…';
  // #469: keep a focus target while the recovery button is disabled.
  if (checkingFromButton) status.focus({ preventScroll: true });
  button.disabled = true;
  setLessonRequestPending(true);
  try {
    const { lessonId, step, revision, text, submitted, confidence } = draft;
    const question = { lessonId, step, ...(revision && { revision }) };
    const submittedAnswer = draft.action || text;
    const pickerAtSend = answerPicker ?? $('#active-topic').value;
    // #194: check the claimed step without resending the turn. The next Send still
    // has to win the server's turn claim if another tab answers in the meantime.
    const data = await streamLesson({ topicSlug: topic, ...question, recover: true, ...(submitted && { answer: submittedAnswer }) });
    if (started !== lessonStart) return;
    if (data.lesson && (data.matched || data.recovery === 'ready' || data.recovery === 'pending')) {
      $('#lesson-meta').textContent = `${data.lesson.module ? `${data.lesson.module} — ` : ''}Day ${data.lesson.day}: ${data.lesson.title}`;
    }
    if ((data.recovery === 'ready' || data.recovery === 'pending') && !$('#lesson-prompt').children.length) {
      restoreEarlierTurns(data);
      showLessonPrompt(data.reply, data);
      showLessonStep(data, confidence);
      setLessonRequestPending(true);
    }
    if (data.recovery === 'pending') {
      $('#lesson-input').disabled = false;
      $('#lesson-input').readOnly = true;
      status.textContent = 'The tutor is still processing this question. Check again in a moment.';
      return;
    }
    if (data.recovery === 'ready') {
      clearLessonPreview();
      showAnswerRecovery(null);
      const restoredText = isControlCommand(text) ? '' : text;
      if (isControlCommand($('#lesson-input').value)) $('#lesson-input').value = '';
      syncLessonInput();
      rememberLessonDraft(topic, restoredText.trim() ? { ...question, text: restoredText, ...lessonRating() } : null, draft);
      status.textContent = submitted ? 'Your answer did not go through. You can send it again.' : 'Draft restored.';
      setLessonRequestPending(false);
      $('#lesson-input').focus();
      return;
    }
    if (data.matched && (data.recovery === 'advanced' || data.recovery === 'finished')) {
      applyLessonAnswer(topic, submittedAnswer, data, draft, pickerAtSend);
      return;
    }
    showAnswerRecovery(draft, true);
    $('#lesson-input').disabled = false;
    $('#lesson-input').readOnly = true;
    status.textContent = 'This question is no longer available. Copy your draft before opening the current lesson.';
  } catch {
    if (started === lessonStart) {
      $('#lesson-input').disabled = false;
      $('#lesson-input').readOnly = true;
      status.textContent = 'Could not check your answer. Your draft is still here. Check again when connected.';
    }
  } finally {
    if (started === lessonStart) {
      button.disabled = false;
      if (checkingFromButton && document.activeElement === status) {
        if (recoveryDraft) button.focus();
        else if (ctx.lessonActive && status.textContent) $('#lesson-input').focus();
        else focusLessonPrompt();
      }
    }
  }
}

// #193: where the student is looking as a reply replaces the question: reading it while it streams,
// at the question and answer box, or (null) somewhere the new reply should not move them from.
function readingPlace() {
  const stage = $('#lesson-stage').getBoundingClientRect?.();
  if (ctx.openPanel || !stage || stage.bottom <= 0) return null;
  const preview = $('#lesson-preview').getBoundingClientRect();
  return { preview: preview.height && preview.top < window.innerHeight / 2 ? preview.top : null };
}

// A streamed reply stays under the student's eyes. Otherwise a long one is shown from its first
// line, not wherever the old scroll position happens to fall in it.
function keepReadingPlace(place) {
  if (!place) return;
  const prompt = $('#lesson-prompt');
  const { top } = prompt.getBoundingClientRect();
  if (place.preview !== null) window.scrollBy({ top: top - place.preview, behavior: 'instant' });
  else if (top < 0) prompt.scrollIntoView({ block: 'start', behavior: 'instant' });
}

function applyLessonAnswer(topic, answer, data, draft, pickerAtSend = $('#active-topic').value) {
  const place = readingPlace();
  const history = $('#lesson-conversation');
  const previous = $('#lesson-prompt').children[0];
  // #616: after a reload nothing of the answered question is on screen; the saved turns include it and the answer.
  if (!previous && data.earlier?.length) restoreEarlierTurns(data);
  else {
    if (previous && ctx.lessonAt.lessonId === draft.lessonId && ctx.lessonAt.step === draft.step) history.appendChild(previous);
    appendLessonMsg('student', answer, history);
  }
  $('#lesson-history').classList.remove('hidden');
  updateLessonHistorySummary();
  if (draft.deeper) $('#lesson-history').open = false; // #464: only the new question belongs in view
  rememberLessonDraft(topic, null, draft);
  $('#lesson-input').value = '';
  syncLessonInput();
  $('#lesson-status').textContent = '';
  setLessonNote('');
  showAnswerRecovery(null);
  clearLessonPreview();
  // The final payload is cleaned of anything the stream let through (#224).
  showLessonPrompt(data.reply ?? data.message, data); // #284: carries explainer, visual and glossary
  companion(data.done ? null : data.mood);
  if (data.done) {
    ctx.lessonActive = false;
    ctx.unfinished.delete(topic);
    showLessonActivity(null);
    showLessonAction();
    $('#lesson-progress').textContent = '';
    $('#lesson-input-area').classList.add('hidden');
    showOptions(null);
    showConfidence(false);
    const teacher = ctx.activeTeacher?.slug === topic ? ctx.activeTeacher : null;
    const samePicker = $('#active-topic').value === pickerAtSend;
    let debrief = null;
    if (!data.skipped) {
      const completedTitle = data.lesson?.title || $('#lesson-meta').textContent || '';
      debrief = { topic, title: completedTitle, teacherName: teacher?.name || '', sent: false };
      if (samePicker) {
        ctx.lastDebrief = debrief;
        ctx.debriefSent = false;
        ctx.showChatContext?.();
      }
    }
    if (!data.skipped && (data.memoryCard || data.retention?.length)) {
      appendMemoryCard($('#lesson-prompt'), data, topic);
    }
    if (Array.isArray(data.nextTopics)) {
      showCourseSuggestions(data.nextTopics, data.reply && data.message, debrief);
      loadProgress().catch(() => {});
    } else if (data.skipped) {
      if (data.warning) $('#lesson-status').textContent = data.warning;
      loadProgress().catch(() => {});
    } else {
      showCelebration(topic, data.warning, teacher, debrief, samePicker);
    }
  } else {
    showLessonStep(data);
  }
  setLessonRequestPending(false);
  keepReadingPlace(place);
}

async function sendLessonAnswer(text, choice = null) {
  const input = $('#lesson-input');
  const answer = text ?? input.value.trim();
  if (!answer || !ctx.activeTopicSlug || !ctx.lessonActive || input.disabled || recoveryDraft) return;
  const status = $('#lesson-status');
  if (answer.length > TURN_LIMIT) {
    status.textContent = tooLong(answer);
    return;
  }

  const command = choice == null ? normalizeControl(answer) : '';
  const deeper = command === 'go deeper' || command === 'explain more';
  const skip = command === 'skip' || command === 'move on';
  const action = deeper || skip ? answer : undefined;
  companion(deeper ? 'deeper' : skip ? null : 'thinking');
  // #469: keep focus on the waiting status until the next prompt is ready to read.
  status.textContent = deeper ? 'Opening a deeper question…' : skip ? 'Skipping question…' : 'Sending answer…';
  if (!ctx.openPanel) status.focus({ preventScroll: true });
  setLessonRequestPending(true);

  // Keep the draft until the committed reply is known (#364, #194).
  // Control actions (skip / go deeper) preserve any typed draft instead of replacing it with the command.
  const topic = ctx.activeTopicSlug;
  const pickerAtSend = $('#active-topic').value;
  answerPicker = pickerAtSend;
  const rated = !deeper && !skip && lessonRating();
  const typedDraft = action ? (isControlCommand(input.value) ? '' : input.value) : answer;
  const draft = {
    ...ctx.lessonAt,
    text: typedDraft,
    ...(action && { action }),
    submitted: true,
    ...rated,
    ...(deeper && { deeper }),
  };
  rememberLessonDraft(topic, draft);
  const started = lessonStart;
  const request = new AbortController();
  answerRequest = request;
  const current = () => started === lessonStart;
  try {
    const data = await streamLesson({ topicSlug: topic, answer, choice, ...ctx.lessonAt, ...rated }, (chunk) => {
      if (!current()) return;
      if (status.textContent !== 'Tutor is replying…') status.textContent = 'Tutor is replying…';
      appendToBubble($('#lesson-preview'), chunk);
    }, request.signal);
    if (!current()) return;
    if (data.done && !data.lessonId && draft.lessonId) throw new Error('Check the saved lesson to continue.');
    if (data.safety) {
      // #514: Keep the original question available without moving the disclosure into lesson history.
      rememberLessonDraft(topic, null, draft);
      input.value = '';
      syncLessonInput(input);
      clearLessonPreview();
      companion(null);
      status.textContent = data.reply;
      setLessonRequestPending(false);
      return;
    }
    applyLessonAnswer(topic, answer, data, draft, pickerAtSend);
    if (document.activeElement === status) focusLessonPrompt({ preventScroll: true });
  } catch (err) {
    if (current()) {
      companion(null);
      if (err.discard) clearLessonPreview(); // #54: the provider rejected what had streamed
      const preview = $('#lesson-preview');
      const partial = preview.dataset.raw || preview.textContent;
      // #517, #556: expose the retained reply and "Incomplete tutor reply" label only after an actual interruption.
      if (partial) {
        preview.setAttribute('aria-hidden', 'false');
        $('#lesson-preview-status').classList.remove('hidden');
      }
      status.textContent = partial ? 'Tutor reply interrupted. The preview below is incomplete. Check your answer to continue.'
        : ['Answer interrupted.', err.message, 'Check your answer to continue.'].filter(Boolean).join(' ');
      showAnswerRecovery(draft);
      $('#lesson-input').disabled = false;
      $('#lesson-input').readOnly = true;
      if (document.activeElement === status) $('#btn-lesson-recover').focus();
    }
  } finally {
    if (answerRequest === request) answerRequest = null;
  }
  if (current() && request.signal.reason === 'resume lesson') await checkInterruptedAnswer();
}

// #255: suggested answers for a checking question. A tap sends one as the answer; typing still works.
function showOptions(options) {
  const box = $('#answer-options');
  box.replaceChildren(...(options || []).map((text, choice) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'secondary answer-option';
    option.textContent = text;
    option.addEventListener('click', () => {
      $('#lesson-input').value = text;
      syncLessonInput();
      return sendLessonAnswer(text, choice);
    });
    return option;
  }));
  box.classList.toggle('hidden', !options?.length);
  $('#lesson-tip').textContent = COMPANION_TIPS[options?.length ? 'options' : 'lesson'];
}


function appendLessonMsg(classes, text, container, { visual, glossary, explainer, resourceFirst, resourceSummary, linkResources } = {}) {
  const div = document.createElement('div');
  div.className = `lesson-msg ${classes}`;
  if (classes === 'tutor') {
    // #284: The verified Sources footer belongs at the bottom of the card when there is one.
    const sources = explainer && String(text ?? '').match(/(?:^|\n)(> 📚 Sources: [^\n]+)$/);
    const reply = sources ? text.slice(0, sources.index) : text;
    div.innerHTML = speakerPrefix('Tutor') + '<span class="tutor-avatar" aria-hidden="true">✦</span><div>' + md(reply, { links: true, glossary, linkResources }) + '</div>';
    if (glossary?.length) bindGlossary(div);
    if (explainer || visual || resourceSummary) {
      const body = div.querySelector('div') || div;
      if (explainer) appendLessonExplainer(body, explainer, visual, sources?.[1], linkResources);
      else if (resourceFirst || resourceSummary) {
        const resource = document.createElement('div');
        if (visual) appendLessonVisual(resource, visual);
        if (resourceSummary) {
          // #516: Keep the facts available without loading or operating the player.
          const details = document.createElement('details');
          const label = document.createElement('summary');
          label.textContent = 'Text version';
          const paragraph = document.createElement('p');
          paragraph.textContent = resourceSummary;
          details.appendChild(label);
          details.appendChild(paragraph);
          resource.appendChild(details);
        }
        body.prepend(resource);
      } else appendLessonVisual(body, visual);
    }
  } else {
    div.innerHTML = speakerPrefix('You') + md(text);
  }
  container.appendChild(div);
  fitBubbles([div]);
}

function createWorkedExample(workedExample) {
  const steps = Array.isArray(workedExample?.steps) ? workedExample.steps : [];
  if (!workedExample?.title || steps.length < 2) return null;

  const box = document.createElement('div');
  box.className = 'lesson-worked-example';
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', `Worked example: ${workedExample.title}`);

  const head = document.createElement('div');
  head.className = 'worked-example-head';
  const eyebrow = document.createElement('span');
  eyebrow.className = 'worked-example-eyebrow';
  eyebrow.textContent = 'Worked example';
  const counter = document.createElement('span');
  counter.className = 'worked-example-counter';
  head.append(eyebrow, counter);

  const title = document.createElement('p');
  title.className = 'worked-example-title';
  title.textContent = workedExample.title;

  const progress = document.createElement('div');
  progress.className = 'worked-example-progress';
  progress.setAttribute('aria-hidden', 'true');
  const progressFill = document.createElement('div');
  progressFill.className = 'worked-example-progress-fill';
  progress.append(progressFill);

  const list = document.createElement('ol');
  list.className = 'worked-example-steps';
  list.setAttribute('aria-live', 'polite');

  const items = steps.map((step, i) => {
    const li = document.createElement('li');
    li.className = 'worked-example-step';
    const num = document.createElement('span');
    num.className = 'worked-example-step-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = String(i + 1).padStart(2, '0');
    const content = document.createElement('div');
    content.className = 'worked-example-step-content';
    const label = document.createElement('span');
    label.className = 'worked-example-step-label';
    label.textContent = step.label;
    const body = document.createElement('p');
    body.className = 'worked-example-step-body';
    body.textContent = step.body;
    content.append(label, body);
    li.append(num, content);
    list.append(li);
    return li;
  });

  const actions = document.createElement('div');
  actions.className = 'worked-example-actions';
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'worked-example-next';
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'worked-example-toggle';
  actions.append(nextBtn, toggleBtn);

  let revealed = 1;
  const sync = () => {
    const allShown = revealed >= items.length;
    items.forEach((li, i) => {
      li.hidden = i >= revealed;
      li.className = `worked-example-step${i < revealed ? ' is-revealed' : ''}`;
    });
    counter.textContent = `${revealed} / ${items.length}`;
    progressFill.style.width = `${Math.round((revealed / items.length) * 100)}%`;
    nextBtn.hidden = allShown;
    nextBtn.textContent = `Reveal step ${revealed + 1}`;
    toggleBtn.textContent = allShown ? 'Reset' : 'Show all';
  };

  nextBtn.addEventListener('click', () => {
    if (revealed >= items.length) return;
    const wasFocused = document.activeElement === nextBtn;
    revealed++;
    sync();
    if (wasFocused && nextBtn.hidden) toggleBtn.focus();
  });
  toggleBtn.addEventListener('click', () => {
    revealed = revealed >= items.length ? 1 : items.length;
    sync();
  });

  sync();
  box.append(head, title, progress, list, actions);
  return box;
}

function appendLessonExplainer(container, { paragraph, keyPoints, watchOut, workedExample, quote }, visual, sources, linkResources) {
  const card = document.createElement('section');
  card.className = 'lesson-explainer';
  const points = Array.isArray(keyPoints) && keyPoints.length
    ? `<ul>${keyPoints.map((point) => `<li>${escapeHTML(point)}</li>`).join('')}</ul>`
    : '';
  card.innerHTML = `<div class="lesson-card-eyebrow">Concept card</div><p>${escapeHTML(paragraph)}</p>${points}`;
  if (watchOut) {
    card.innerHTML += `<p class="lesson-card-watchout"><strong>Watch out:</strong> ${escapeHTML(watchOut)}</p>`;
  }
  if (quote && /^https?:\/\//.test(quote.source.url)) {
    const { title, url } = quote.source;
    card.innerHTML += `<figure class="md-quote"><blockquote>${escapeHTML(quote.text)}</blockquote><figcaption><cite><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(title)}</a></cite></figcaption></figure>`;
  }
  const exampleEl = createWorkedExample(workedExample);
  if (exampleEl) card.appendChild(exampleEl);
  if (visual) appendLessonVisual(card, visual);
  if (sources) {
    const footer = document.createElement('footer');
    footer.innerHTML = md(sources, { links: true, linkResources });
    card.appendChild(footer);
  }
  container.appendChild(card);
}

const RETENTION_STATUSES = new Set(['new', 'learning', 'reviewing', 'mastered', 'relearning']);

function daysUntilDate(isoDate) {
  if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = isoDate.split('-').map(Number);
  const dueUtc = Date.UTC(y, m - 1, d);
  return Math.round((dueUtc - todayUtc) / 86_400_000);
}

function formatReviewInterval(entry) {
  const daysUntil = daysUntilDate(entry?.nextReview);
  if (daysUntil != null) {
    if (daysUntil <= 0) return 'Due now';
    if (entry?.status === 'mastered' && daysUntil > 1) return `Mastered · ${daysUntil}d`;
    if (entry?.status === 'relearning' && daysUntil === 1) return 'Revisit tomorrow';
    if (daysUntil === 1) return 'Review tomorrow';
    return `Next in ${daysUntil} days`;
  }
  const days = Number(entry?.interval);
  if (entry?.status === 'mastered' && Number.isFinite(days) && days > 1) return `Mastered · ${days}d`;
  if (entry?.status === 'relearning') return 'Revisit tomorrow';
  if (!Number.isFinite(days) || days <= 1) return 'Review tomorrow';
  return `Next in ${days} days`;
}

const RECALL_RATING_OPTIONS = [
  { rating: 'again', label: 'Again' },
  { rating: 'hard', label: 'Hard' },
  { rating: 'good', label: 'Good' },
  { rating: 'easy', label: 'Easy' },
];

async function submitRecallRating({ topicSlug, concept, rating, lessonId }) {
  const res = await fetch('/api/lesson', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    body: JSON.stringify({
      topicSlug,
      rateRecall: { concept, rating, ...(lessonId && { lessonId }) },
    }),
  });
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok || !body?.retention) {
    const err = new Error(body?.error || 'Could not update schedule.');
    if (body?.stale) err.stale = true;
    throw err;
  }
  return body.retention;
}

function appendMemoryCard(container, { memoryCard, retention, lessonId } = {}, topicSlug = '') {
  const items = Array.isArray(retention) ? retention.filter((entry) => typeof entry?.concept === 'string' && entry.concept.trim()) : [];
  const hasTakeaway = Boolean(memoryCard?.paragraph);
  if (!items.length && !hasTakeaway) return;

  const section = document.createElement('section');
  section.className = 'lesson-memory-card';
  section.setAttribute('aria-label', 'Memory card');

  const hasScheduleUpdate = items.some((entry) => Boolean(entry.quality));
  const badgeText = hasScheduleUpdate
    ? 'Schedule updated'
    : items.length
      ? 'Added to memory deck'
      : memoryCard?.review
        ? 'Review takeaway'
        : 'Lesson takeaway';

  const head = document.createElement('div');
  head.className = 'memory-card-head';
  const eyebrow = document.createElement('span');
  eyebrow.className = 'lesson-card-eyebrow';
  eyebrow.textContent = 'Memory card';
  const badgeEl = document.createElement('span');
  badgeEl.className = 'memory-card-badge';
  badgeEl.textContent = badgeText;
  head.appendChild(eyebrow);
  head.appendChild(badgeEl);
  section.appendChild(head);

  if (items.length) {
    const list = document.createElement('ul');
    list.className = 'memory-retention-list';
    for (const entry of items) {
      const li = document.createElement('li');
      li.className = 'memory-retention-item';

      const row = document.createElement('div');
      row.className = 'memory-retention-row';
      const nameEl = document.createElement('span');
      nameEl.className = 'memory-concept-name';
      nameEl.textContent = entry.concept;
      const status = RETENTION_STATUSES.has(entry.status) ? entry.status : 'learning';
      const dueEl = document.createElement('span');
      dueEl.className = `memory-concept-due memory-status-${status}`;
      dueEl.textContent = formatReviewInterval(entry);
      row.appendChild(nameEl);
      row.appendChild(dueEl);
      li.appendChild(row);

      if (topicSlug) {
        const group = document.createElement('div');
        group.className = 'memory-rating-group';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', `Rate recall for ${entry.concept}`);

        const labelEl = document.createElement('span');
        labelEl.className = 'memory-rating-label';
        labelEl.textContent = 'How did it feel?';
        group.appendChild(labelEl);

        const errorEl = document.createElement('p');
        errorEl.className = 'memory-rating-error hidden';
        errorEl.setAttribute('role', 'alert');

        const buttons = [];
        let pending = false;
        let stale = false;
        for (const option of RECALL_RATING_OPTIONS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'memory-rating-btn';
          btn.dataset.rating = option.rating;
          btn.setAttribute('aria-pressed', 'false');
          btn.textContent = option.label;
          btn.addEventListener('click', async () => {
            if (pending || stale) return;
            pending = true;
            errorEl.textContent = '';
            errorEl.classList.add('hidden');
            for (const b of buttons) b.disabled = true;
            try {
              const updated = await submitRecallRating({
                topicSlug,
                concept: entry.concept,
                rating: option.rating,
                lessonId,
              });
              const nextStatus = RETENTION_STATUSES.has(updated.status) ? updated.status : 'learning';
              dueEl.className = `memory-concept-due memory-status-${nextStatus}`;
              dueEl.textContent = formatReviewInterval(updated);
              for (const b of buttons) {
                b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
              }
              badgeEl.textContent = 'Schedule calibrated';
              loadProgress().catch(() => {});
            } catch (err) {
              if (err?.stale) {
                stale = true;
                loadProgress().catch(() => {});
              }
              errorEl.textContent = err?.message || 'Could not update schedule.';
              errorEl.classList.remove('hidden');
            } finally {
              pending = false;
              if (!stale) for (const b of buttons) b.disabled = false;
            }
          });
          buttons.push(btn);
          group.appendChild(btn);
        }
        li.appendChild(group);
        li.appendChild(errorEl);
      }

      list.appendChild(li);
    }
    section.appendChild(list);
  }

  if (hasTakeaway) {
    const details = document.createElement('details');
    details.className = 'memory-card-details';
    details.open = true;
    const summary = document.createElement('summary');
    summary.textContent = 'Key takeaway';
    const body = document.createElement('div');
    body.className = 'memory-card-body';
    const points = Array.isArray(memoryCard.keyPoints) && memoryCard.keyPoints.length
      ? `<ul>${memoryCard.keyPoints.map((point) => `<li>${escapeHTML(point)}</li>`).join('')}</ul>`
      : '';
    const watchOut = memoryCard.watchOut
      ? `<p class="lesson-card-watchout"><strong>Watch out:</strong> ${escapeHTML(memoryCard.watchOut)}</p>`
      : '';
    body.innerHTML = `<p>${escapeHTML(memoryCard.paragraph)}</p>${points}${watchOut}`;
    details.appendChild(summary);
    details.appendChild(body);
    section.appendChild(details);
  }

  container.appendChild(section);
}

function appendLessonVisual(container, visual) {
  if (visual.kind === 'image') appendLessonImage(container, visual);
  else if (visual.kind === 'scene') {
    // #287: Only a lesson with a diagram needs the player. A missing player
    // or a lesson replaced during loading must leave the prompt usable.
    const slot = document.createComment('lesson scene');
    container.appendChild(slot);
    import('../lesson-scene.js').then(({ createLessonScene }) => {
      if (slot.isConnected) slot.replaceWith(createLessonScene(visual.scene));
    }).catch(() => slot.remove());
  } else if (visual.kind === 'dashboard') {
    // #699: Lazy-load the multi-node interactive dashboard renderer only when present.
    const slot = document.createComment('lesson dashboard');
    container.appendChild(slot);
    import('../lesson-dashboard.js').then(({ createLessonDashboard }) => {
      if (slot.isConnected) slot.replaceWith(createLessonDashboard(visual.dashboard));
    }).catch(() => slot.remove());
  } else if (visual.kind === 'sandbox') {
    // #715: Lazy-load the inline interactive formula/simulation sandbox only when present.
    const slot = document.createComment('lesson sandbox');
    container.appendChild(slot);
    import('../lesson-sandbox.js').then(({ createLessonSandbox }) => {
      if (slot.isConnected) slot.replaceWith(createLessonSandbox(visual.sandbox));
    }).catch(() => slot.remove());
  } else appendLessonVideo(container, visual);
}

function appendLessonImage(container, { url, caption, attribution }) {
  const { artist, license, fileUrl } = attribution || {};
  if (typeof url !== 'string' || !/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//.test(url)
    || typeof fileUrl !== 'string' || !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(fileUrl) || !license) return;

  // #285: Caption and Commons credit can contain markup. Insert them as text.
  const card = document.createElement('figure');
  card.className = 'lesson-image';
  const img = document.createElement('img');
  img.loading = 'lazy';
  img.alt = ''; // #516: The visible caption describes the image without repeating it to screen readers.
  img.src = url;
  card.appendChild(img);

  const label = document.createElement('figcaption');
  label.textContent = caption || '';
  const credit = document.createElement('small');
  credit.textContent = `Image: ${[artist, license].filter(Boolean).join(', ')}, `;
  const source = document.createElement('a');
  source.href = fileUrl;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = 'via Wikimedia Commons';
  credit.appendChild(source);
  label.appendChild(credit);
  card.appendChild(label);
  container.appendChild(card);
}

function appendLessonVideo(container, { kind, id, start, caption }) {
  if (kind !== 'video' || typeof id !== 'string' || !/^[\w-]{11}$/.test(id)) return;

  // #286: A local poster keeps third-party requests out of the lesson until the student clicks.
  const card = document.createElement('figure');
  card.className = 'lesson-video';
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'lesson-video-poster';
  play.textContent = '▶ Load video';
  play.addEventListener('click', () => {
    const frame = document.createElement('iframe');
    frame.className = 'lesson-video-player';
    frame.title = caption || 'Lesson video';
    frame.allow = 'encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const time = Number.isSafeInteger(start) && start >= 0 ? `?start=${start}` : '';
    frame.src = `https://www.youtube-nocookie.com/embed/${id}${time}`;
    play.replaceWith(frame);
    frame.focus();
  }, { once: true });
  card.appendChild(play);
  if (caption) {
    const label = document.createElement('figcaption');
    label.textContent = caption;
    card.appendChild(label);
  }
  container.appendChild(card);
}

function createDebriefButton(debriefRecord) {
  // Hand back to OpenTutor's Advisor/Tutor thread to debrief how the class went or adjust what's next.
  const debriefBtn = document.createElement('button');
  debriefBtn.type = 'button';
  debriefBtn.className = 'secondary lesson-debrief-btn';
  debriefBtn.textContent = 'Check in with Tutor';
  debriefBtn.addEventListener('click', () => {
    ctx.lastDebrief = debriefRecord;
    ctx.debriefSent = Boolean(debriefRecord.sent);
    ctx.showChatContext?.();
    ctx.openTool?.('chat', debriefBtn);
  });
  return debriefBtn;
}

function showCourseSuggestions(topics = [], message, debrief = null) {
  if (!topics.length && !message && !debrief) return;
  // #213: the next courses stay beside the closing feedback in the current-question panel.
  const summary = document.createElement('div');
  summary.className = 'lesson-celebration';
  const label = document.createElement('strong');
  label.textContent = [message, topics.length && 'Continue with'].filter(Boolean).join(' ') || 'Course complete.';
  summary.appendChild(label);
  for (const { slug, topic } of topics) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = topic;
    button.addEventListener('click', () => {
      setLessonNote('');
      return ctx.selectTopic(slug, (message) => { setLessonNote(message); });
    });
    summary.appendChild(button);
  }
  if (debrief) summary.appendChild(createDebriefButton(debrief));
  $('#lesson-prompt').appendChild(summary);
}

function setLessonNote(text, gate = null) {
  const note = $('#lesson-note');
  note.textContent = text || '';
  const hasGate = Boolean(text && gate);
  note.classList.toggle('lesson-note-gate', hasGate);
  if (hasGate && gate.id) note.dataset.gateId = gate.id;
  else delete note.dataset.gateId;
}

function showCelebration(topic, warning, teacher = null, debrief = null, activateDebrief = true) {
  const debriefRecord = debrief || { topic, title: '', teacherName: teacher?.name || '', sent: false };
  if (activateDebrief && ctx.lastDebrief !== debriefRecord) {
    ctx.lastDebrief = debriefRecord;
    ctx.debriefSent = Boolean(debriefRecord.sent);
    ctx.showChatContext?.();
  }
  const summary = document.createElement('div');
  summary.className = warning ? 'lesson-finished' : 'lesson-celebration';
  const status = document.createElement('span');
  // #159: a lesson that was not recorded is finished, not celebrated as progress.
  status.innerHTML = warning ? md(`**Lesson finished.** ${warning}`) : '<strong>Lesson complete.</strong>';
  summary.appendChild(status);

  // #353, #364: the closing feedback and continuation belong together, even if the picker changed.
  const button = document.createElement('button');
  button.type = 'button';
  button.className = warning ? 'secondary' : 'primary';
  button.textContent = 'Next lesson';
  button.addEventListener('click', () => {
    $('#active-topic').value = topic;
    return startLesson();
  });
  summary.appendChild(button);

  // #595: privacy-safe share button for completed lessons & streaks (no private answers or transcripts).
  let currentStreak = '';
  if (!warning) {
    const shareBtn = document.createElement('button');
    shareBtn.type = 'button';
    shareBtn.className = 'secondary lesson-share-btn';
    shareBtn.textContent = 'Share';
    shareBtn.addEventListener('click', async () => {
      const courseName = formatSlug(topic);
      const origin = location.origin && location.origin !== 'null' ? location.origin : 'https://opentutor-gg.vercel.app';
      const url = `${origin}/?course=${encodeURIComponent(topic)}`;
      const text = `Just finished a lesson in ${courseName} on OpenTutor${currentStreak ? ` — ${currentStreak} in a row!` : '.'}\n${url}`;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          await navigator.share({ title: `OpenTutor — ${courseName}`, text, url });
          shareBtn.textContent = 'Shared!';
        } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          shareBtn.textContent = 'Copied!';
        } else {
          shareBtn.textContent = 'Copy link from address bar';
        }
      } catch (err) {
        if (err?.name !== 'AbortError') shareBtn.textContent = 'Could not share';
      }
      setTimeout(() => { shareBtn.textContent = 'Share'; }, 2500);
    });
    summary.appendChild(shareBtn);

    // #593: zero-credential daily calendar reminder (.ics) for habit retention.
    const remindBtn = document.createElement('button');
    remindBtn.type = 'button';
    remindBtn.className = 'secondary lesson-share-btn';
    remindBtn.textContent = 'Daily reminder';
    remindBtn.addEventListener('click', () => {
      const courseName = formatSlug(topic);
      const origin = location.origin && location.origin !== 'null' ? location.origin : 'https://opentutor-gg.vercel.app';
      const url = `${origin}/learn.html?topic=${encodeURIComponent(topic)}`;
      const tomorrow = new Date(Date.now() + 86_400_000);
      const pad = (n) => String(n).padStart(2, '0');
      const ymd = `${tomorrow.getFullYear()}${pad(tomorrow.getMonth() + 1)}${pad(tomorrow.getDate())}`;
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//LEARNable Labs//OpenTutor//EN',
        'BEGIN:VEVENT',
        `UID:opentutor-${topic}@opentutor-gg.vercel.app`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${ymd}T090000`,
        `DTEND:${ymd}T091000`,
        'RRULE:FREQ=DAILY',
        `SUMMARY:OpenTutor — ${courseName}`,
        `DESCRIPTION:10-minute Socratic lesson & spaced review: ${url}`,
        `URL:${url}`,
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
      try {
        const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
        const href = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = href;
        link.download = `opentutor-${topic}-reminder.ics`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
        remindBtn.textContent = 'Calendar file saved';
        setTimeout(() => { remindBtn.textContent = 'Daily reminder'; }, 2500);
      } catch {
        remindBtn.textContent = 'Unavailable';
      }
    });
    summary.appendChild(remindBtn);
  }
  summary.appendChild(createDebriefButton(debriefRecord));
  $('#lesson-prompt').appendChild(summary);

  if (warning) return;
  // #292: show the streak this lesson kept going once the server has counted it.
  loadProgress().then((data) => {
    const streak = streakText(data?.streak);
    if (streak) currentStreak = streak;
    // #497: the closing reply was announced whole; only the status text may speak now.
    if (streak) $('#lesson-prompt').setAttribute('aria-atomic', 'false');
    if (streak) status.innerHTML = `<strong>Lesson complete.</strong> ${streak} in a row.`;
  }).catch(() => {});
}

// ── Learner record (#211) ───────────────────────────────────
// Everything is set as text: the correction is the student's own words.
$('#learner').addEventListener('toggle', () => { if ($('#learner').open) learnerCall(); });
$('#learner-context-optin').addEventListener('change', (event) => {
  const on = event.target.checked;
  return learnerCall('POST', { contextOptIn: on }, on ? 'The tutor will note what you say about yourself.' : 'The tutor will stop noting it. What is already here stays until you remove it.');
});
$('#btn-learner-save').addEventListener('click', () => learnerCall('POST', { note: $('#learner-note').value }, 'Correction saved.'));
$('#btn-learner-delete').addEventListener('click', () => {
  if (!confirm('Delete what the tutor has noticed about you, your correction included? Your lessons and progress stay.')) return;
  return learnerCall('DELETE', undefined, 'Deleted. New lessons start a new record.');
});

// One request at a time, in the order asked, so an older response can never overwrite a newer choice (#467).
let learnerQueue = Promise.resolve();
function learnerCall(...args) {
  const run = learnerQueue.then(() => learnerRequest(...args));
  learnerQueue = run.catch(() => {});
  return run;
}

async function learnerRequest(method = 'GET', body, said = '') {
  const status = $('#learner-status');
  status.textContent = '';
  let answered = false; // the server's own refusal is definite; a dropped connection is not (#467)
  try {
    const res = await fetch('/api/user?learner=1', {
      method,
      headers: { 'X-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const data = await res.json();
    answered = res.status < 500; // a 5xx can follow a write that already committed
    if (!res.ok) throw new Error(data.error);
    // Opening or removing a finding keeps a correction still being typed.
    showLearner(data, method === 'DELETE' || body?.note !== undefined || !$('#learner-note').value);
    status.textContent = said;
  } catch (err) {
    status.textContent = err.message || 'Could not reach the tutor. Please try again.';
    if (typeof body?.contextOptIn === 'boolean') await reconcileConsent(body.contextOptIn, answered);
  }
}

// #467: after a failed consent write, show what is saved, not what was asked. If the write may have landed, read it back.
async function reconcileConsent(asked, answered) {
  const box = $('#learner-context-optin');
  if (answered) { box.checked = !asked; return; }
  try {
    const res = await fetch('/api/user?learner=1');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    box.checked = data.contextOptIn === true;
    $('#learner-status').textContent = `Could not confirm the change. It is saved as ${box.checked ? 'on' : 'off'}.`;
  } catch {
    $('#learner-status').textContent = 'Could not confirm whether this was saved. Reopen this section to check.';
  }
}

function showLearner({ lessons, courses, findings, note, contextOptIn }, replaceNote) {
  $('#learner-context-optin').checked = contextOptIn === true; // #467
  $('#learner-count').textContent = lessons
    ? `From ${plural(lessons, 'lesson')} in ${plural(courses, 'course')}.`
    : 'Nothing yet. Finish a lesson and it will show here.';
  $('#learner-findings').replaceChildren(...findings.map(({ key, title, lines }) => {
    const section = document.createElement('section');
    const heading = document.createElement('h4');
    heading.textContent = title;
    const list = document.createElement('ul');
    for (const line of lines) {
      const item = document.createElement('li');
      item.textContent = line;
      list.appendChild(item);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'This is wrong: remove it';
    remove.addEventListener('click', () => learnerCall('POST', { forget: key }, `Removed: ${title}.`));
    section.appendChild(heading);
    section.appendChild(list);
    section.appendChild(remove);
    return section;
  }));
  if (replaceNote) $('#learner-note').value = note;
}


  ctx.startLesson = startLesson;
  ctx.sendLessonAnswer = sendLessonAnswer;
  ctx.showProgress = showProgress;
  ctx.showLessonAction = showLessonAction;
  ctx.loadActiveTopics = loadActiveTopics;
  ctx.loadProgress = loadProgress;
  ctx.newChoice = newChoice;
  ctx.focusLessonPrompt = focusLessonPrompt;
  ctx.takeProgress = takeProgress;
  ctx.reached = reached;
  ctx.companion = companion;
  ctx.companionFor = companionFor;
  ctx.showCompanion = showCompanion;
  ctx.stopVoice = stopVoice;
  ctx.learnerCall = learnerCall;
}
