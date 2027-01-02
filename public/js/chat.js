import { $, md, fitBubbles, formatSlug, submitsOnEnter, speakerPrefix, TUTOR_CHAT_DRAFT, autoResizeField, updateCharCounter } from './state.js';

export function initChat(ctx) {
// ── Chat view ───────────────────────────────────────────────

const DEBRIEF_PROMPTS = [
  'That clicked — make the next one harder',
  'Explain that idea another way',
  'Connect this to a real-world example',
];

const syncChatInput = (input = $('#chat-input')) => {
  autoResizeField(input);
  updateCharCounter(input, $('#chat-char-count'));
};

$('#btn-send').addEventListener('click', () => sendChat());
$('#chat-input').addEventListener('input', () => {
  const input = $('#chat-input');
  syncChatInput(input);
  if (input.value.trim()) ctx.companion(null, 'chat');
});
$('#chat-input').addEventListener('keydown', (e) => {
  if (submitsOnEnter(e)) {
    e.preventDefault();
    sendChat();
  }
});

// #460: the current question is carried through the existing history format. Unsent answers
// and partial streamed replies stay on the lesson page.
function chatContextLabel() {
  if (!ctx.lessonActive && ctx.lastDebrief) {
    const { topic, title, teacherName } = ctx.lastDebrief;
    const courseName = formatSlug(topic);
    const titlePart = title && !title.toLowerCase().includes(courseName.toLowerCase()) ? ` (${title})` : title ? ` — ${title}` : '';
    const teacherPart = teacherName ? ` with ${teacherName}` : '';
    return `Just finished ${courseName}${titlePart}${teacherPart} — ask questions, tell Tutor how it went, or adjust what's next.`;
  }
  const slug = (ctx.lessonActive && ctx.activeTopicSlug) || $('#active-topic').value;
  if (!slug) return 'Your overall tutor — I track your progress across courses, give feedback, and pair each subject with its own teacher.';
  const step = ctx.lessonActive && Number.isInteger(ctx.lessonAt.step)
    ? $('#lesson-progress').textContent || `Step ${ctx.lessonAt.step + 1}` : '';
  const lesson = step && $('#lesson-meta').textContent;
  return [formatSlug(slug), lesson, step].filter(Boolean).join(' · ');
}

function renderDebriefPrompts() {
  const box = $('#chat-debrief-prompts');
  if (!box?.replaceChildren) return;
  const show = Boolean(!ctx.lessonActive && ctx.lastDebrief && !ctx.debriefSent && canChat() && !chatSending);
  if (!show) {
    box.replaceChildren();
    box.classList.add('hidden');
    return;
  }
  const buttons = DEBRIEF_PROMPTS.map((text) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-debrief-chip';
    btn.textContent = text;
    btn.addEventListener('click', () => {
      if (document.activeElement === btn) $('#chat-input').focus({ preventScroll: true });
      sendChat(text);
    });
    return btn;
  });
  box.replaceChildren(...buttons);
  box.classList.remove('hidden');
}

function renderWorkstreamCards() {
  const container = $('#chat-workstream-cards');
  if (!container?.replaceChildren) return;
  const active = ctx.progressStats?.active_topics || [];
  const bySlug = new Map((ctx.progressStats?.topics || []).map((t) => [t.slug, t]));
  const cards = [];
  for (const slug of active.slice(0, 3)) {
    const info = bySlug.get(slug);
    const due = Number(info?.scheduledReviews) || 0;
    const completed = Number(info?.completed) || 0;
    const total = Number(info?.total) || 0;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-workstream-card';
    btn.dataset.slug = slug;
    const canReview = due > 0 && !ctx.unfinished.has(slug);
    const verb = canReview ? 'Review' : ctx.unfinished.has(slug) ? 'Continue' : 'Open';
    const meta = canReview ? `${due} due` : total ? `${completed}/${total}` : '';
    const label = document.createElement('span');
    label.textContent = `${verb} ${formatSlug(slug)}`;
    btn.appendChild(label);
    if (meta) {
      const badge = document.createElement('span');
      badge.className = 'chat-workstream-card-meta';
      badge.textContent = meta;
      btn.appendChild(badge);
    }
    btn.addEventListener('click', () => {
      $('#active-topic').value = slug;
      ctx.newChoice();
      ctx.closeTool({ returnToLesson: true });
      ctx.showLessonAction?.();
      ctx.startLesson?.(canReview ? { reviewTopic: slug } : {});
    });
    cards.push(btn);
  }
  if (!cards.length) {
    const explore = document.createElement('button');
    explore.type = 'button';
    explore.className = 'chat-workstream-card';
    explore.textContent = 'Explore workstreams';
    explore.addEventListener('click', () => ctx.openTool('topics', $('#btn-ask')));
    cards.push(explore);
  }
  container.replaceChildren(...cards);
}

function showChatContext() {
  $('#chat-context').textContent = chatContextLabel();
  renderWorkstreamCards();
  renderDebriefPrompts();
  restoreTutorChat();
}

// #462: keep Ask closed on reload until its status is known, and guard both typing and sending.
let chatSending = false;
const canChat = () => ctx.chatAccess && !ctx.chatAccess.reason;
const chatUnavailable = {
  chat_limit: 'Your free chat turns have run out.',
  daily_limit: 'Free chat is used up for today.',
  reconnect: 'Your provider key needs to be updated.',
  no_credits: 'Your provider key is out of credits or quota.',
  status_unavailable: 'Could not check whether chat is available.',
};

function renderChatAccess() {
  const { remaining, reason } = ctx.chatAccess || {};
  const allowed = Boolean(canChat());
  const retry = reason === 'status_unavailable';
  const status = !ctx.chatAccess ? 'Checking chat availability…'
    : reason ? chatUnavailable[reason]
    : Number.isInteger(remaining) ? `${remaining} free chat turn${remaining === 1 ? '' : 's'} left.` : '';
  const notice = $('#chat-status');
  notice.textContent = status;
  const action = $('#btn-chat-key');
  const focused = document.activeElement;
  if (!reason && !allowed && focused === action) notice.focus({ preventScroll: true });
  action.textContent = retry ? 'Retry' : reason === 'reconnect' || reason === 'no_credits' ? 'Manage key' : 'Add a provider key';
  action.classList.toggle('hidden', !reason);
  // #469: when Ask runs out, move off controls that are about to become disabled.
  if (reason && (focused === notice || focused?.parentElement === $('#chat-input-area'))) action.focus({ preventScroll: true });
  $('#chat-input').disabled = !allowed;
  $('#btn-chat-voice').disabled = !allowed;
  $('#btn-send').disabled = !allowed || chatSending;
  if (allowed && (focused === notice || focused === action)) $('#chat-input').focus({ preventScroll: true });
  if (!allowed) ctx.chatVoice.stop();
  renderDebriefPrompts();
  ctx.showCompanion('chat');
}

function setChatAccess(access) {
  ctx.chatAccess = access;
  renderChatAccess();
}

function refreshChatAccess() {
  if (!ctx.draftOwner?.startsWith('acct-')) return;
  setChatAccess(undefined);
  return ctx.loadKeyStatus();
}

// #252, Chat Step 3: keep recent successful exchanges in this tab, scoped to the active account.
let chatHistory = [];
let restoredOwner = null;

function saveTutorChat() {
  if (!ctx.draftOwner) return;
  try {
    sessionStorage.setItem(TUTOR_CHAT_DRAFT, JSON.stringify({ owner: ctx.draftOwner, history: chatHistory }));
  } catch { /* storage refused */ }
}

function restoreTutorChat() {
  if (!ctx.draftOwner || restoredOwner === ctx.draftOwner || chatHistory.length) return;
  restoredOwner = ctx.draftOwner;
  try {
    const raw = sessionStorage.getItem(TUTOR_CHAT_DRAFT);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed?.owner !== ctx.draftOwner || !Array.isArray(parsed.history)) return;
    const valid = parsed.history
      .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
      .slice(-12);
    if (!valid.length) return;
    chatHistory = valid;
    for (const msg of valid) {
      const div = appendChat(msg.role === 'user' ? 'user' : 'assistant', msg.content, false, false);
      div.classList?.remove('is-new');
    }
  } catch { /* storage refused or malformed */ }
}
async function sendChat(overrideMessage) {
  const input = $('#chat-input');
  const override = typeof overrideMessage === 'string' ? overrideMessage : null;
  const message = (override ?? input.value).trim();
  // One message at a time: Enter waits for the reply, as the disabled Send button does (#269).
  if (!message || !canChat() || chatSending) return;

  const context = chatContextLabel();
  const question = ctx.lessonActive && Number.isInteger(ctx.lessonAt.step) ? ctx.lessonQuestion : '';
  const history = context ? [...chatHistory.slice(-10), {
    role: 'user',
    content: `Current learning context: ${context}${question ? `\nCurrent question: ${question}` : ''}`.slice(0, 4000),
  }] : chatHistory;
  const debriefTarget = !ctx.lessonActive && ctx.lastDebrief && !ctx.lastDebrief.sent ? ctx.lastDebrief : null;
  if (debriefTarget) {
    debriefTarget.sent = true;
    ctx.debriefSent = true;
  }
  ctx.companion('chat-thinking', 'chat'); // first: it takes room from the messages, which then scroll past it
  ctx.chatVoice.stop(); // #25: a late result must not refill the box
  if (override === null) {
    input.value = '';
    syncChatInput(input);
  }
  if (document.activeElement === $('#btn-send')) input.focus({ preventScroll: true });
  const wasTrial = Number.isInteger(ctx.chatAccess.remaining);
  chatSending = true;
  $('#btn-send').disabled = true;
  renderDebriefPrompts();

  const userMsg = appendChat('user', message, false);
  const typing = appendChat('assistant typing', 'Thinking...', true);

  let refused = false;
  const restoreDebrief = () => {
    if (!debriefTarget) return;
    debriefTarget.sent = false;
    if (ctx.lastDebrief === debriefTarget) ctx.debriefSent = false;
  };
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history }),
    });
    const data = await res.json();
    typing.remove();
    if (!res.ok) {
      if (res.status === 402 && data.connect) {
        // Another tab or trial account can spend the last slot while a question is being written.
        // Keep the draft and show the action in Ask, without adding a failed turn to the thread.
        refused = true;
        restoreDebrief();
        userMsg.remove();
        if (override === null && !input.value) { input.value = message; syncChatInput(input); }
        const reason = Object.hasOwn(chatUnavailable, data.reason) ? data.reason : 'reconnect';
        ctx.keyStatusSeq++;
        setChatAccess({ reason });
        return;
      }
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    appendChat('assistant', data.reply, false, true);
    chatHistory = [...chatHistory, { role: 'user', content: message }, { role: 'assistant', content: data.reply.slice(0, 4000) }].slice(-12);
    saveTutorChat();
    if (data.course) offerCourse(data.course);
    if (data.lesson) offerLesson(data.lesson);
  } catch (err) {
    restoreDebrief();
    typing.remove();
    appendChat('assistant', `Error: ${err.message}`);
  } finally {
    ctx.companion(null, 'chat');
    // #469: keep the draft field focusable while ctx.refreshing. Send is still guarded by chatSending.
    if (wasTrial && !refused) await ctx.loadKeyStatus();
    chatSending = false;
    renderChatAccess();
  }
}

function chatOfferButton(label) {
  const offer = document.createElement('div');
  offer.className = 'chat-msg course-offer';
  const start = document.createElement('button');
  start.type = 'button';
  start.className = 'secondary course-start';
  start.textContent = label;
  offer.appendChild(start);
  addToChat(offer);
  return start;
}

// #193: the chat follows new messages only while the student is at its end, and a reply taller than
// the box opens at its first line. Their own message always comes into view.
function addToChat(el, own = false) {
  const box = $('#chat-messages');
  const away = box.scrollHeight - box.scrollTop - box.clientHeight >= 40;
  box.appendChild(el);
  fitBubbles([el]);
  if (away && !own) return;
  const start = el.getBoundingClientRect
    ? box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top : Infinity;
  box.scrollTop = own ? box.scrollHeight : Math.min(box.scrollHeight, start);
}

// #273: a course the chat offered starts with one tap, through the same add-topic flow as the course
// switcher. Nothing starts on its own.
function offerCourse(course) {
  const start = chatOfferButton(course.slug ? `📚 Start the course: ${course.topic}` : `📚 Build a course on ${course.topic}`);
  start.addEventListener('click', async () => {
    start.disabled = true;
    let mine = ctx.newChoice(); // from the click, so a later click wins whichever answers first
    try {
      const added = await ctx.requestTopic(course.slug || course.topic, { bySlug: Boolean(course.slug) });
      if (mine !== ctx.latestChoice) { start.disabled = false; return; }
      mine = ctx.newChoice();
      const outcome = await ctx.enterNewTopic(added, { open: mine });
      // Said once it is true. Anything else leaves the button for another try (Learn shows a failed start).
      if (outcome === 'opened') appendChat('assistant', `Added **${course.topic}** to your topics. Your first lesson is open.`);
      else if (outcome === 'building') appendChat('assistant', `Building your course on **${course.topic}**. The first lessons take about a minute: you'll see the progress on the learner screen.`);
      else if (outcome === 'complete') appendChat('assistant', `You've already finished every lesson in **${course.topic}**. 🎉`);
      else start.disabled = false;
    } catch (err) {
      start.disabled = false;
      appendChat('assistant', err.message);
    }
  });
}

// #252: refresh enrollment on click so a stale offer cannot open a removed topic.
function offerLesson({ slug, topic }) {
  const start = chatOfferButton(`Open lesson: ${topic}`);
  start.addEventListener('click', async () => {
    start.disabled = true;
    const choice = ctx.newChoice();
    try {
      const active = await ctx.loadActiveTopics({ choice });
      if (choice !== ctx.latestChoice) return;
      if (!active?.includes(slug)) throw new Error('This topic is no longer in your active topics.');
      $('#active-topic').value = slug;
      ctx.closeTool();
      await ctx.startLesson();
    } catch (err) {
      appendChat('assistant', err.message);
    } finally {
      start.disabled = false;
    }
  });
}

function appendChat(classes, text, follow = classes === 'user', reportable = false) {
  const div = document.createElement('div');
  div.className = `chat-msg ${classes}`;
  if (classes.includes('assistant') && !classes.includes('typing')) {
    div.innerHTML = speakerPrefix('Tutor') + '<span class="tutor-avatar" aria-hidden="true">✦</span><div>' + md(text, { links: true }) + '</div>';
  } else {
    div.innerHTML = (classes === 'user' ? speakerPrefix('You') : '') + md(text);
  }
  if (reportable) addReplyReport(div, text);
  // #303: a new reply's star twinkles once; see style.css.
  if (classes === 'assistant') {
    div.classList.add('is-new');
    div.addEventListener('animationend', () => div.classList.remove('is-new'), { once: true });
  }
  addToChat(div, follow);
  return div;
}

// #514: Send only the reply the student selected, even after the chat allowance runs out.
function addReplyReport(container, reply) {
  const actions = document.createElement('div');
  actions.className = 'chat-report-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary chat-report';
  button.textContent = 'Report this reply';
  const status = document.createElement('span');
  status.className = 'dim';
  status.setAttribute('role', 'status');
  button.addEventListener('click', async () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    status.textContent = 'Sending report…';
    try {
      const res = await fetch('/api/chat?action=report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reply }),
      });
      if (res.status === 429) {
        button.removeAttribute('aria-disabled');
        status.textContent = 'You’ve reached today’s report limit.';
        return;
      }
      if (!res.ok) throw new Error();
      button.textContent = 'Reported';
      status.textContent = 'Report sent privately.';
    } catch {
      button.removeAttribute('aria-disabled');
      status.textContent = 'Could not send the report. Try again.';
    }
  });
  actions.appendChild(button);
  actions.appendChild(status);
  container.appendChild(actions);
}


  ctx.canChat = canChat;
  ctx.setChatAccess = setChatAccess;
  ctx.refreshChatAccess = refreshChatAccess;
  ctx.showChatContext = showChatContext;
  ctx.restoreTutorChat = restoreTutorChat;
}
