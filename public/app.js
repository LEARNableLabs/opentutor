import { isTrustedMarkdownLink } from './markdown-links.js';
import { attachPreview } from './resource-preview.js';
import { lessonMarkdown } from './lesson-markdown.js';
import { attachVoiceInput } from './voice-input.js';
import { courseBrowser } from './course-browser.js';

const $ = (s) => document.querySelector(s);

// Storage can be blocked while cookie sessions and the workspace still work (#323).
const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* the choice lasts this page */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* the session flow can continue */ } },
};
const DEMO_DRAFT = 'opentutor-demo-exchange';
const LESSON_DRAFTS = 'opentutor-lesson-drafts';
let draftOwner;
let draftAccount = null;

// #194: a renewed session for the same student can recover their drafts. A different
// student starts with an empty set, including when switching accounts in another tab.
const workspaceId = (session) => session.user?.id ?? 'local';
function storedLessonDrafts() {
  try { return JSON.parse(storage.get(LESSON_DRAFTS)); } catch { return null; }
}
function setDraftOwner(owner) {
  draftOwner = owner;
  const stored = storedLessonDrafts();
  draftAccount = stored?.owner === owner ? stored : { owner, topics: {} };
  if (stored && stored.owner !== owner) saveLessonDrafts();
}
function saveLessonDrafts() {
  storage.set(LESSON_DRAFTS, JSON.stringify(draftAccount));
}
function clearLessonDrafts() {
  draftOwner = null;
  draftAccount = null;
  storage.remove(LESSON_DRAFTS);
}
function lessonDrafts() {
  const stored = storedLessonDrafts();
  if (stored?.owner === draftOwner) draftAccount = stored;
  return draftAccount?.topics || {};
}
function rememberLessonDraft(topic, draft, expected) {
  if (!draftAccount) return;
  const stored = storedLessonDrafts();
  if (stored && stored.owner !== draftOwner) return;
  const topics = lessonDrafts();
  if (expected && JSON.stringify(topics[topic]) !== JSON.stringify(expected)) return;
  if (draft?.text.trim()) topics[topic] = draft;
  else delete topics[topic];
  saveLessonDrafts();
}
function clearDemoDraft() {
  try { sessionStorage.removeItem(DEMO_DRAFT); } catch { /* the session flow can continue */ }
}

// Sessions live in HttpOnly cookies. A single refresh request prevents rotating
// the same refresh token concurrently when multiple API calls return 401.
const nativeFetch = window.fetch.bind(window);
let refreshing;
const refreshSession = () => (refreshing ||= nativeFetch('/api/account', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'refresh'})}).finally(()=>{refreshing=null;}));
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || '';
  let res = await nativeFetch(input, init);
  if (url.startsWith('/api/') && url !== '/api/account' && res.status === 401) {
    const renewed = await refreshSession();
    // An outage is not a sign-out. A fresh response each time: concurrent callers share `renewed`.
    if (renewed.status >= 500) return new Response(JSON.stringify({ error: 'Sign-in is temporarily unavailable. Please try again.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    if (renewed.ok) {
      const owner = workspaceId(await renewed.clone().json());
      if (draftOwner && owner !== draftOwner) {
        setDraftOwner(owner);
        window.location.reload();
        return res;
      }
      res = await nativeFetch(input, init);
    }
    if(res.status===401)window.location.assign('/login.html');
  }
  // #132: a 402 means this student needs to add or fix their own key.
  if (url.startsWith('/api/') && res.status === 402) {
    const body = await res.clone().json().catch(() => null);
    if (body?.connect) showConnect(body, { notice: url !== '/api/chat' });
  }
  return res;
};

// Account POSTs bypass the fetch wrapper. Retry once for the workspace that initiated the action.
async function postAccountAction(body) {
  const send = () => nativeFetch('/api/account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const owner = draftOwner;
  const res = await send();
  if (res.status !== 401) return res;

  const renewed = await refreshSession().catch(() => null);
  if (!renewed || renewed.status >= 500) {
    return Response.json({ error: 'Sign-in is temporarily unavailable. Please try again.' }, { status: 503 });
  }
  if (!renewed.ok) {
    window.location.assign('/login.html');
    return null;
  }
  // A refreshed cookie may belong to another account after a sign-in in another tab.
  if (workspaceId(await renewed.clone().json().catch(() => ({}))) !== owner) {
    window.location.reload();
    return null;
  }
  return send();
}

$('#btn-signout').addEventListener('click', async () => {
  const res=await nativeFetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});
  if (res.ok) {
    clearDemoDraft();
    clearLessonDrafts();
    storage.remove('opentutor-password');
    window.location.assign('/');
  }
});
const exportButton = $('#btn-export-data');
exportButton.addEventListener('click', async () => {
  const status = $('#export-data-status');
  exportButton.disabled = true;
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
    exportButton.disabled = false;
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

// ── Streaming ──────────────────────────────────────────────
// POST + SSE (EventSource cannot POST). `onToken` fires per chunk; the promise
// resolves with the final payload, so callers keep the shape they already had.

async function streamLesson(body, onToken, signal) {
  const res = await fetch('/api/lesson', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`);
  if (!res.headers.get('content-type')?.includes('text/event-stream')) return res.json();

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = null;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let cut;
    while ((cut = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);

      const event = frame.match(/^event: (.+)$/m)?.[1];
      const raw = frame.match(/^data: ([\s\S]*)$/m)?.[1];
      if (!event || raw === undefined) continue;

      const data = JSON.parse(raw);
      if (event === 'token') onToken?.(data);
      else if (event === 'done') result = data;
      else if (event === 'error') {
        if (data.connect) showConnect(data);
        throw Object.assign(new Error(data.error || 'Lesson failed'), { discard: data.discard });
      }
    }
  }

  if (!result) throw new Error('Connection ended before the reply finished');
  return result;
}

// Append streamed text to a bubble, re-rendering markdown as it grows.
function appendToBubble(bubble, chunk) {
  const body = bubble.querySelector('div') || bubble;
  body.dataset.raw = (body.dataset.raw || '') + chunk;
  body.innerHTML = md(body.dataset.raw, { streaming: true });
}

// The theme toggle is theme.js's (#459): one preference for every page.

// ── Markdown rendering ─────────────────────────────────────

// #290: Model and student text enter the same parser. Only the renderer creates HTML.
const replyMarkdown = globalThis.markdownit({ html: false }).use(lessonMarkdown);
const replyRules = replyMarkdown.renderer.rules;

replyMarkdown.inline.ruler.before('escape', 'lesson_math', (state, silent) => {
  const start = state.pos;
  const opener = state.src.slice(start, start + 2);
  if (opener !== '\\(' && opener !== '\\[') return false;
  const closer = opener === '\\(' ? '\\)' : '\\]';
  const close = state.src.indexOf(closer, start + 2);
  const closed = close >= 0 && close + 2 <= state.posMax;
  state.pos = closed ? close + 2 : state.posMax;
  if (!silent) {
    const token = state.push('lesson_math', '', 0);
    token.content = state.src.slice(start, state.pos);
    token.meta = { closed, displayMode: opener === '\\[' };
  }
  return true;
});

// #288: Blank lines may be part of display TeX, so a standalone equation can
// span multiple Markdown paragraphs.
replyMarkdown.block.ruler.before('paragraph', 'display_math', (state, start, end, silent) => {
  const first = state.bMarks[start] + state.tShift[start];
  if (!state.src.startsWith('\\[', first)) return false;
  for (let line = start; line < end; line++) {
    if (!state.isEmpty(line) && state.sCount[line] < state.blkIndent) return false;
    const offset = line === start ? first + 2 : state.bMarks[line] + state.tShift[line];
    const tail = state.src.slice(offset, state.eMarks[line]);
    if (line > start && tail.startsWith('\\[')) return false;
    const close = tail.indexOf('\\]');
    if (close < 0) continue;
    if (tail.slice(close + 2).trim()) return false;
    if (!silent) {
      const token = state.push('lesson_math', '', 0);
      token.map = [start, line + 1];
      token.content = state.getLines(start, line + 1, state.blkIndent, false).trim();
      token.meta = { closed: true, displayMode: true };
      state.line = line + 1;
    }
    return true;
  }
  return false;
}, { alt: ['paragraph'] });

replyRules.lesson_math = (tokens, index) => {
  const { content, meta: { closed, displayMode } } = tokens[index];
  try {
    const rendered = closed && window.katex?.renderToString(content.slice(2, -2), {
      displayMode, throwOnError: false, trust: false,
    });
    if (rendered && !rendered.startsWith('<span class="katex-error"')) return rendered;
  } catch { /* An invalid equation stays readable (#288). */ }
  return escapeHTML(content).replace(/\n/g, '<br>');
};

replyRules.text = (tokens, index, _options, env) => {
  const text = escapeHTML(tokens[index].content);
  return env.inLink || !env.mark ? text : env.mark(text);
};
replyRules.image = (tokens, index, _options, env, renderer) =>
  escapeHTML(renderer.renderInlineAsText(tokens[index].children, replyMarkdown.options, env));
replyRules.link_open = (tokens, index, _options, env) => {
  const url = tokens[index].attrGet('href');
  env.inLink = true;
  env.liveLink = env.links && isTrustedMarkdownLink(url, env.resources);
  return env.liveLink ? `<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">` : '';
};
replyRules.link_close = (_tokens, _index, _options, env) => {
  env.inLink = false;
  return env.liveLink ? '</a>' : '';
};
replyRules.paragraph_open = () => '';
replyRules.paragraph_close = (tokens, index) =>
  tokens[index].level && tokens[index + 1]?.type === 'paragraph_open' ? '<br><br>' : '';
replyRules.softbreak = replyRules.hardbreak = () => '<br>';
replyRules.heading_open = () => '<h4 class="md-h">';
replyRules.heading_close = () => '</h4>';
replyRules.blockquote_open = () => '<blockquote class="md-quote">';
replyRules.blockquote_close = () => '</blockquote>';
replyRules.lesson_callout_open = (tokens, index) => {
  const { kind, title } = tokens[index].meta;
  return `<aside class="md-callout md-callout-${kind}"><strong class="md-callout-title">${escapeHTML(title)}</strong>`;
};
replyRules.lesson_callout_close = () => '</aside>';
replyRules.lesson_literal = (tokens, index) => escapeHTML(tokens[index].content).replace(/\n/g, '<br>');
replyRules.lesson_spoiler = (tokens, index, _options, env) => {
  const { content, markup } = tokens[index];
  // #290: A disclosure control cannot sit inside an anchor.
  if (env.inLink) return escapeHTML(markup);
  return `<details class="md-answer"><summary>Show answer</summary>${escapeHTML(content)}</details>`;
};
const renderFence = replyRules.fence;
replyRules.fence = (tokens, index, options, env, renderer) => {
  if (env.streaming) {
    const { map: [start, end], markup } = tokens[index];
    // A fence at the end of a partial reply is only provisional (#290).
    const closingFence = new RegExp(`^(?:[ \\t]*>[ \\t]?)*[ \\t]*${markup}${markup[0]}*[ \\t]*$`);
    if (end === start + 1 || !closingFence.test(env.lines[end - 1])) {
      return env.lines.slice(start, end).map(escapeHTML).join('<br>');
    }
  }
  return renderFence(tokens, index, options, env, renderer);
};

// #290: Keep the established bubble spacing. Parser tokens supply block boundaries,
// so the spacing logic never has to inspect generated HTML or code contents.
function md(text, { links = false, linkResources = [], glossary, streaming = false } = {}) {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  const env = {
    links,
    lines,
    streaming,
    resources: new Set(linkResources.map((url) => replyMarkdown.normalizeLink(url))),
    mark: glossary?.length ? glossaryMarker(glossary) : null,
  };
  const tokens = replyMarkdown.parse(raw, env);
  const renderer = replyMarkdown.renderer;
  let previous;
  let html = '';
  for (const [index, token] of tokens.entries()) {
    if (token.level === 0 && token.map && token.type !== 'inline') {
      if (previous && ![previous.type, token.type].includes('blockquote_open')) {
        let blanks = 0;
        for (let line = token.map[0] - 1; line >= previous.map[0] && !lines[line].trim(); line--) blanks++;
        html += '<br>'.repeat(Math.min(blanks + Number(previous.type === 'paragraph_open'), 2));
      }
      previous = token;
    }
    if (token.type === 'inline') html += renderer.renderInline(token.children, replyMarkdown.options, env);
    else {
      const rule = replyRules[token.type];
      html += rule ? rule(tokens, index, replyMarkdown.options, env, renderer).replace(/\n$/, '')
        : renderer.renderToken(tokens, index, replyMarkdown.options).trim();
    }
  }
  return html;
}

let glossaryId = 0;
function glossaryMarker(glossary) {
  const terms = glossary.toSorted((a, b) => b.term.length - a.term.length);
  const word = String.raw`[\p{L}\p{M}\p{N}_]`;
  const wordChar = new RegExp(word, 'u');
  const patterns = terms.map(({ term }) => {
    const escaped = escapeHTML(term).replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
    const start = wordChar.test(term[0]) ? `(?<!${word})` : '';
    const end = wordChar.test(term.at(-1)) ? `(?!${word})` : '';
    return `(${start}${escaped}${end})`;
  });
  // Consume entities as units so a term such as 'amp' cannot match inside &amp; (#328).
  const matchTerm = new RegExp(`${patterns.join('|')}|&(?:amp|lt|gt|quot|#39);`, 'giu');
  const marked = new Set();
  return (text) => text.replace(matchTerm, (match, ...groups) => {
    const index = groups.slice(0, terms.length).findIndex((group) => group !== undefined);
    if (index < 0 || marked.has(index)) return match;
    marked.add(index);
    const { plain, url } = terms[index];
    const id = `lesson-term-${++glossaryId}`;
    const link = /^https?:\/\//.test(url) ? ` <a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Source</a>` : '';
    return `<span class="lesson-term"><button type="button" aria-describedby="${id}">${match}</button><span class="term-card" id="${id}" popover>${escapeHTML(plain)}${link}</span></span>`;
  });
}

function bindGlossary(reply) {
  for (const term of reply.querySelectorAll('.lesson-term')) {
    const [button, card] = term.children;
    const open = () => {
      if (card.matches(':popover-open')) return;
      const anchor = button.getBoundingClientRect();
      card.showPopover({ source: button });
      const edge = 8;
      card.style.left = `${Math.max(edge, Math.min(anchor.left, document.documentElement.clientWidth - card.offsetWidth - edge))}px`;
      card.style.top = `${anchor.bottom + card.offsetHeight <= window.innerHeight - edge
        ? anchor.bottom : Math.max(edge, anchor.top - card.offsetHeight)}px`;
    };
    button.addEventListener('focus', open);
    button.addEventListener('click', open);
    term.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') open(); });
    term.addEventListener('pointerleave', () => { if (!term.contains(document.activeElement)) card.hidePopover(); });
    term.addEventListener('focusout', (event) => { if (!term.contains(event.relatedTarget)) card.hidePopover(); });
  }
}

// ── Navigation ──────────────────────────────────────────────

let allTopics = [];
let openPanel = '';
let panelTrigger;
const panelButtons = { topics: '#btn-topics', chat: '#btn-ask', account: '#btn-account' };
const panelTitles = { topics: '#courses-title', chat: '#chat-title', account: '#account-title' };
const wideChat = window.matchMedia?.('(min-width: 1150px)');

function panelFromLocation() {
  // #460: old history entries still resolve, and the hash makes a panel link shareable.
  const panel = window.location.hash?.slice(1) || window.history?.state?.view;
  return Object.hasOwn(panelButtons, panel) ? panel : '';
}

function showPanel(name, trigger) {
  if (name === openPanel) return;
  const previous = openPanel;
  const previousTrigger = panelTrigger;
  if (previous) {
    $(`#view-${previous}`).close();
    $(panelButtons[previous]).setAttribute('aria-expanded', 'false');
  }
  openPanel = name;
  panelTrigger = name ? trigger || $(panelButtons[name]) : null;
  if (previous === 'chat' || name) stopVoice(); // #25: end dictation when focus leaves its tool
  if (!name) {
    previousTrigger?.focus({ preventScroll: true });
    return;
  }
  const dialog = $(`#view-${name}`);
  if (name === 'chat' && wideChat?.matches) dialog.show();
  else {
    lessonActivity?.pause(); // #363: pause narration while the lesson is behind a modal
    dialog.showModal();
  }
  $(panelButtons[name]).setAttribute('aria-expanded', 'true');
  $(panelTitles[name]).focus({ preventScroll: true });
  if (name === 'topics') {
    loadActiveTopics().catch(() => {});
    loadTopics().catch(() => { $('#topic-error').textContent = 'Could not load courses. Please try again.'; });
    if ($('#learner').open) learnerCall();
  }
  if (name === 'chat') {
    showChatContext();
    if (!companionFor.chat && !$('#chat-input').value.trim()) companionFor.chat = 'chat-idle';
    showCompanion('chat');
  }
  if (name === 'account') loadKeyStatus().catch(() => {});
}

function openTool(name, trigger) {
  if (openPanel !== name) {
    window.history?.pushState?.({ learnerPanel: name, previousPanel: openPanel }, '', `#${name}`);
    showPanel(name, trigger);
    if (name === 'chat') return refreshChatAccess();
  }
}

function closeTool({ returnToLesson = false } = {}) {
  if (!openPanel) return;
  const state = window.history?.state;
  // A completed course choice must leave the learner screen interactive, even if Courses was opened from another panel.
  const goBack = state?.learnerPanel === openPanel && !(returnToLesson && state.previousPanel);
  showPanel('');
  if (goBack) window.history.back();
  else if (panelFromLocation()) window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

for (const [name, selector] of Object.entries(panelButtons)) {
  $(selector).addEventListener('click', () => openTool(name, $(selector)));
  $(`#close-${name}`).addEventListener('click', closeTool);
  $(`#view-${name}`).addEventListener('cancel', (event) => {
    event.preventDefault();
    closeTool();
  });
}
function restorePanel() {
  const name = panelFromLocation();
  if (name === openPanel) return;
  showPanel(name);
  if (name === 'chat') refreshChatAccess();
}
window.addEventListener?.('popstate', restorePanel);
window.addEventListener?.('hashchange', restorePanel);
window.addEventListener?.('keydown', (event) => {
  if (event.key === 'Escape' && openPanel === 'chat' && wideChat?.matches && !event.defaultPrevented) closeTool();
});
wideChat?.addEventListener('change', () => {
  if (openPanel !== 'chat') return;
  const dialog = $('#view-chat');
  const focused = document.activeElement;
  dialog.close();
  if (wideChat.matches) dialog.show();
  else {
    lessonVoice.stop();
    lessonActivity?.pause();
    dialog.showModal();
  }
  if (dialog.contains(focused)) focused.focus({ preventScroll: true });
});

// ── Learn view (Socratic multi-turn) ────────────────────────

let activeTopicSlug = null;
let lessonActive = false;
// Which lesson and step the student is answering (#228): the server refuses an answer for another.
let lessonAt = {};
let lessonQuestion = '';
let topicPicked = false;
let recoveryDraft;
let recoveryUnavailable = false;
let answerRequest;

$('#btn-next').addEventListener('click', () => startLesson());
$('#btn-review').addEventListener('click', () => {
  const topic = dueReviewTopics().find(({ slug }) => !unfinished.has(slug));
  if (topic) return startLesson({ reviewTopic: topic.slug });
});
$('#btn-lesson-answer').addEventListener('click', () => sendLessonAnswer());
$('#btn-lesson-hint').addEventListener('click', requestLessonHint);
$('#btn-lesson-visual').addEventListener('click', requestLessonVisual);
$('#btn-lesson-skip').addEventListener('click', () => sendLessonAnswer('skip'));
$('#btn-lesson-deeper').addEventListener('click', () => sendLessonAnswer('go deeper'));
$('#btn-lesson-recover').addEventListener('click', () => {
  if (recoveryUnavailable) {
    rememberLessonDraft(activeTopicSlug, null, recoveryDraft);
    $('#active-topic').value = activeTopicSlug;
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
  if (event.key === LESSON_DRAFTS && draftOwner && storedLessonDrafts()?.owner !== draftOwner) {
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
let studentName = null; // what the welcome calls them (#278)
function companion(moment, view = 'learn') {
  companionFor[view] = COMPANION_MOMENTS[moment] ? moment : null;
  if (view === 'learn') $('#lesson-stage')?.classList.toggle('is-thinking', COMPANION_MOMENTS[moment]?.[0] === 'thinking');
  showCompanion(view);
}
function showCompanion(view, tip) {
  const el = $(companionIds[view]);
  const known = tip ? ['idle', tip] : COMPANION_MOMENTS[companionFor[view]];
  if (companionAway || !known || (view === 'chat' && !canChat())) return void el.classList.add('hidden');
  el.dataset.state = '';
  void el.offsetWidth; // replay a one-shot reaction
  el.dataset.state = known[0];
  const greeting = view === 'chat' && companionFor.chat === 'chat-idle' && studentName;
  $(`${companionIds[view]}-says`).textContent = !tip && greeting ? `What's on your mind, ${studentName}?` : known[1];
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
const submitsOnEnter = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;

const lessonInput = $('#lesson-input');
if (lessonInput) {
  lessonInput.addEventListener('input', () => {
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
const lessonVoice = attachVoiceInput({
  view: window, field: $('#lesson-input'), button: $('#btn-lesson-voice'), status: $('#lesson-voice-status'),
  onText: () => { companion(null); saveLessonInput(); },
});
const chatVoice = attachVoiceInput({
  view: window, field: $('#chat-input'), button: $('#btn-chat-voice'), status: $('#chat-voice-status'),
  onText: () => companion(null, 'chat'),
});
function stopVoice() {
  lessonVoice.stop();
  chatVoice.stop();
}

let activeRefresh;
function loadActiveTopics({ choice = latestChoice } = {}) {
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
  if (choice !== latestChoice) return null;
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
let progressStats = {}; // the latest GET /api/progress: the course switcher reads each topic's accuracy here
// Each request is numbered. An answer to an older request than the one on screen, say one asked
// before a lesson was counted and answered after, changes nothing.
let progressAsked = 0;
let progressShown = 0;
const counted = (n) => Number.isInteger(n) && n > 0;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const streakText = (days) => (counted(days) ? `🔥 ${plural(days, 'day')}` : '');
// #310: the streak and the week are counted in the student's days, so the server is told their time zone.
const fetchProgress = () => fetch('/api/progress', { headers: { 'X-Time-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone } });

function showProgress(data, asked) {
  if (asked < progressShown) return;
  progressShown = asked;
  progressStats = data || {};
  const week = counted(data?.lessonsThisWeek) ? `${plural(data.lessonsThisWeek, 'lesson')} this week` : '';
  const line = [streakText(data?.streak), week].filter(Boolean).join(' · ');
  $('#stats-line').textContent = line;
  $('#stats-line').classList.toggle('hidden', !line);
  showReviewAction();
  if (openPanel === 'topics' && allTopics.length) refreshTopics();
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
  (Array.isArray(progressStats.topics) ? progressStats.topics : []).forEach(seen);
  allTopics.forEach(seen);
  for (const topic of allTopics) {
    const most = reached.get(topic.slug);
    if (most && most.completed > topic.completed) Object.assign(topic, most);
  }
}

function refreshTopics() {
  takeProgress();
  filterTopics();
}

/** The numbers now: this answer, or a newer one already on screen. Null if this request failed. */
async function loadProgress() {
  const asked = ++progressAsked;
  const res = await fetchProgress();
  if (!res.ok) return null;
  showProgress(await res.json(), asked);
  return progressStats;
}

// Review of #273: two starts can overlap (two course offers, a welcome button and Next lesson).
// The newest one wins: an older one answering late changes nothing on screen.
let lessonStart = 0;
// And the latest thing the student chose, a lesson or a course offered in the chat, is the one that
// opens: a course still being added or built never takes the screen from a later choice.
let latestChoice = 0;
let cancelPendingStart;
function newChoice() {
  cancelPendingStart?.();
  return ++latestChoice;
}

// #193: courses with a question waiting, as the server's welcome or an opened lesson showed them.
const unfinished = new Set();
// #562: stay in a neutral loading state until /api/user resolves so returning learners never see
// first-lesson copy flash before saved progress and in-flight lessons arrive.
let savedStateStatus = 'pending'; // 'pending' | 'ready' | 'failed'
const homeStatePending = () => savedStateStatus === 'pending' && !lessonActive && !latestChoice;

function dueReviewTopics() {
  return (progressStats.topics || []).filter(({ scheduledReviews }) => counted(scheduledReviews));
}

function showReviewAction() {
  const button = $('#btn-review');
  const topics = dueReviewTopics();
  const count = topics.reduce((total, { scheduledReviews }) => total + scheduledReviews, 0);
  button.classList.toggle('hidden', homeStatePending() || !count);
  button.textContent = count ? `Review ${plural(count, 'concept')}` : '';
  // #357: keep the same-topic question available for Continue while other courses can be reviewed.
  const available = topics.some(({ slug }) => !unfinished.has(slug));
  button.disabled = !available || Boolean(cancelPendingStart);
  button.title = count && !available ? 'Continue your lesson to get back to review.' : '';
}

// #460: the switcher picks the course, and the home shows the next action for that choice.
function showLessonAction() {
  const picked = $('#active-topic').value;
  const loadingHome = homeStatePending();
  $('#btn-next').textContent = unfinished.has(picked) ? 'Continue lesson' : 'Next lesson';
  const showNext = Boolean(picked && !loadingHome && !(lessonActive && picked === activeTopicSlug));
  $('#btn-next').classList.toggle('hidden', !showNext);
  $('#selected-course').classList.toggle('hidden', !showNext);
  $('#selected-course').textContent = picked ? formatSlug(picked) : '';
  const title = $('#empty-title'); // absent once an error message has replaced the empty state
  if (title && $('#welcome').classList.contains('hidden')) {
    if (loadingHome) {
      title.textContent = 'Loading your progress…';
      $('#empty-hint').classList.add('hidden');
    } else {
      const started = progressStats.history?.some(({ topic }) => topic === picked);
      title.textContent = !picked ? 'What are you curious about today?'
        : unfinished.has(picked) ? 'Pick up where you left off.'
          : started ? 'Ready for your next lesson?'
            : savedStateStatus === 'failed' ? 'Ready to learn?'
              : 'Ready for your first lesson?';
      $('#empty-hint').classList.toggle('hidden', Boolean(picked));
    }
  }
  showChatContext();
  showReviewAction();
}

/** Opens a lesson or due review: 'opened' with its question on screen, 'complete' when done, else null. */
async function startLesson({ reviewTopic } = {}) {
  const slug = reviewTopic || $('#active-topic').value;
  if (!slug) return null;

  const choice = newChoice();
  const mine = ++lessonStart;
  const current = () => mine === lessonStart && choice === latestChoice;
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
  };
  activeTopicSlug = slug;
  lessonActive = false;
  showAnswerRecovery(null);
  $('#btn-lesson-recover').disabled = false;
  $('#lesson-input').readOnly = false;
  lessonAt = {};
  lessonQuestion = '';
  showLessonAction();
  companion(null);
  showOptions(null);
  $('#lesson-input-area').classList.add('hidden');
  $('#lesson-input').value = '';
  setLessonRequestPending(false);
  $('#lesson-meta').textContent = '';
  $('#lesson-progress').textContent = '';
  $('#lesson-note').textContent = '';
  $('#lesson-prompt').replaceChildren();
  $('#lesson-generated-visual').replaceChildren();
  showLessonActivity(null);
  $('#lesson-status').textContent = '';
  clearLessonPreview();
  $('#lesson-conversation').replaceChildren();
  $('#lesson-history').open = false;
  $('#lesson-history').classList.add('hidden');
  $('#lesson-loading-detail').textContent = 'The tutor is planning your questions. This can take a few seconds.';
  // #469: move off the starting control before it is disabled or hidden.
  loading.classList.remove('hidden');
  if (!openPanel) loading.focus();
  $('#btn-next').disabled = true;
  // #464: acknowledge the wait without claiming progress the planner hasn't reported.
  loadingTimer = setTimeout(() => {
    if (current()) $('#lesson-loading-detail').textContent = 'Still planning your questions. The first one will appear here when it’s ready.';
  }, 5000);
  $('#lesson-area').classList.add('hidden');
  $('#empty-state').classList.add('hidden');

  try {
    const drafts = lessonDrafts();
    const draft = Object.hasOwn(drafts, slug) && drafts[slug];
    if (draft) {
      // Check the saved question before restoring input or opening anything new.
      lessonActive = true;
      showLessonAction();
      $('#lesson-area').classList.remove('hidden');
      $('#lesson-input-area').classList.remove('hidden');
      $('#lesson-input').value = draft.text;
      showAnswerRecovery(draft);
      await checkInterruptedAnswer();
      return current() ? 'opened' : null;
    }

    const data = await streamLesson({ topicSlug: slug, ...(reviewTopic && { review: true }) }, (chunk) => {
      if (!current()) return;
      $('#lesson-area').classList.remove('hidden');
      appendToBubble($('#lesson-preview'), chunk);
    });
    if (!current()) return null;

    if (data.done) {
      unfinished.delete(slug);
      $('#lesson-meta').textContent = 'Complete';
      showLessonPrompt(data.message);
      showCourseSuggestions(data.nextTopics);
      loadProgress().catch(() => {});
    } else {
      $('#lesson-meta').textContent = `${data.lesson.module} — Day ${data.lesson.day}: ${data.lesson.title}`;
      // #159: a reload resumes at the last tutor message; reviews can also carry context (#149).
      $('#lesson-note').textContent = [data.resumed && 'Picking up where you left off.', data.note].filter(Boolean).join(' ');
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
    loadKeyStatus().catch(() => {});
  }
}

function showLessonStep(data, confidence) {
  lessonActive = true;
  unfinished.add(activeTopicSlug);
  // #291: Go deeper can replace the question at the same displayed step.
  lessonAt = { lessonId: data.lessonId, step: data.step, ...(data.revision && { revision: data.revision }) };
  $('#btn-lesson-deeper').classList.toggle('hidden', data.canGoDeeper === false || Boolean(data.lesson?.review || data.lesson?.scene));
  const { step, totalSteps } = data;
  // #464: the lesson can shorten, expand or retry while the student is in it.
  $('#lesson-progress').textContent = Number.isInteger(step) && Number.isInteger(totalSteps) && step >= 0 && step < totalSteps
    ? `Step ${step + 1}` : '';
  showOptions(data.options);
  showLessonActivity(data.scene);
  showConfidence(data.askConfidence, confidence);
  $('#lesson-help').open = false;
  $('#lesson-input-area').classList.remove('hidden');
  showLessonAction();
}

let lessonActivity;
let activityRequest = 0;

async function showLessonActivity(scene) {
  const request = ++activityRequest;
  const root = $('#lesson-activity');
  if (scene?.id !== 'moon-phases') {
    lessonActivity?.dispose();
    lessonActivity = null;
    root.replaceChildren();
    return;
  }
  if (lessonActivity) {
    lessonActivity.update(scene.stage);
    return;
  }
  try {
    // #363: only the marked lesson downloads its activity; a late import
    // must never mount over a different lesson or an earlier tutor turn.
    const { mountMoonPhases } = await import('./lessons/moon-phases.js');
    if (request === activityRequest) lessonActivity = mountMoonPhases(root, scene.stage);
  } catch {
    if (request === activityRequest) root.textContent = 'The Moon phases activity could not load. Refresh this page to try again.';
  }
}

function showLessonPrompt(text, options) {
  lessonQuestion = text || '';
  $('#lesson-generated-visual').replaceChildren();
  $('#lesson-area').classList.remove('hidden');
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
  if (!openPanel) $('#lesson-prompt').focus(options);
}

function setLessonRequestPending(pending) {
  // #25: a send, a hint or a new question ends dictation, so a late result can't refill the box.
  lessonVoice.stop();
  $('#btn-lesson-voice').disabled = pending;
  $('#lesson-input').disabled = pending;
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
function saveLessonInput() {
  if (lessonActive && !recoveryDraft && lessonAt.lessonId) {
    rememberLessonDraft(activeTopicSlug, { ...lessonAt, text: lessonInput.value, ...lessonRating() });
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
  if (!lessonActive || $('#btn-lesson-hint').disabled) return;
  const started = lessonStart;
  const status = $('#lesson-status');
  setLessonRequestPending(true);
  status.textContent = 'Getting a hint…';
  try {
    const data = await streamLesson({ topicSlug: activeTopicSlug, ...lessonAt, hint: true });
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
  if (!lessonActive || $('#btn-lesson-visual').disabled) return;
  const started = lessonStart;
  const status = $('#lesson-status');
  setLessonRequestPending(true);
  status.textContent = 'Creating a visual…';
  try {
    const { svg, image, video, alt } = await streamLesson({ topicSlug: activeTopicSlug, ...lessonAt, visual: true });
    if (started !== lessonStart) return;
    const container = $('#lesson-generated-visual');
    if (video) {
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
    loadKeyStatus().catch(() => {});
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
const TURN_LIMIT = 4000;
const tooLong = (text) => `Please shorten this to 4,000 characters or fewer (it has ${text.length.toLocaleString('en-US')}). Your text is still in the box.`;

function showAnswerRecovery(draft, unavailable = false) {
  recoveryDraft = draft;
  recoveryUnavailable = unavailable;
  const button = $('#btn-lesson-recover');
  button.textContent = unavailable ? 'Open current lesson' : 'Check answer';
  button.classList.toggle('hidden', !draft);
}

async function checkInterruptedAnswer() {
  const button = $('#btn-lesson-recover');
  if (!recoveryDraft || recoveryUnavailable || button.disabled) return;
  const draft = recoveryDraft;
  const topic = activeTopicSlug;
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
    // #194: check the claimed step without resending the turn. The next Send still
    // has to win the server's turn claim if another tab answers in the meantime.
    const data = await streamLesson({ topicSlug: topic, ...question, recover: true, ...(submitted && { answer: text }) });
    if (started !== lessonStart) return;
    if (data.lesson && (data.matched || data.recovery === 'ready' || data.recovery === 'pending')) {
      $('#lesson-meta').textContent = `${data.lesson.module} — Day ${data.lesson.day}: ${data.lesson.title}`;
    }
    if ((data.recovery === 'ready' || data.recovery === 'pending') && !$('#lesson-prompt').children.length) {
      showLessonPrompt(data.reply, data);
      showLessonStep(data, confidence);
      setLessonRequestPending(true);
    }
    if (data.recovery === 'pending') {
      status.textContent = 'The tutor is still processing this question. Check again in a moment.';
      return;
    }
    if (data.recovery === 'ready') {
      clearLessonPreview();
      showAnswerRecovery(null);
      rememberLessonDraft(topic, { ...question, text, ...lessonRating() }, draft);
      status.textContent = submitted ? 'Your answer did not go through. You can send it again.' : 'Draft restored.';
      setLessonRequestPending(false);
      return;
    }
    if (data.matched && (data.recovery === 'advanced' || data.recovery === 'finished')) {
      applyLessonAnswer(topic, text, data, draft);
      return;
    }
    showAnswerRecovery(draft, true);
    $('#lesson-input').disabled = false;
    $('#lesson-input').readOnly = true;
    status.textContent = 'This question is no longer available. Copy your draft before opening the current lesson.';
  } catch {
    if (started === lessonStart) status.textContent = 'Could not check your answer. Your draft is still here. Check again when connected.';
  } finally {
    if (started === lessonStart) {
      button.disabled = false;
      if (checkingFromButton && document.activeElement === status) {
        if (recoveryDraft) button.focus();
        else if (lessonActive && status.textContent) $('#lesson-input').focus();
        else focusLessonPrompt();
      }
    }
  }
}

// #193: where the student is looking as a reply replaces the question: reading it while it streams,
// at the question and answer box, or (null) somewhere the new reply should not move them from.
function readingPlace() {
  const stage = $('#lesson-stage').getBoundingClientRect?.();
  if (openPanel || !stage || stage.bottom <= 0) return null;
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

function applyLessonAnswer(topic, answer, data, draft) {
  const place = readingPlace();
  const history = $('#lesson-conversation');
  const previous = $('#lesson-prompt').children[0];
  if (previous && lessonAt.lessonId === draft.lessonId && lessonAt.step === draft.step) history.appendChild(previous);
  appendLessonMsg('student', answer, history);
  $('#lesson-history').classList.remove('hidden');
  if (draft.deeper) $('#lesson-history').open = false; // #464: only the new question belongs in view
  rememberLessonDraft(topic, null, draft);
  $('#lesson-input').value = '';
  $('#lesson-status').textContent = '';
  $('#lesson-note').textContent = '';
  showAnswerRecovery(null);
  clearLessonPreview();
  // The final payload is cleaned of anything the stream let through (#224).
  showLessonPrompt(data.reply ?? data.message, data); // #284: carries explainer, visual and glossary
  companion(data.done ? null : data.mood);
  if (data.done) {
    lessonActive = false;
    unfinished.delete(topic);
    showLessonActivity(null);
    showLessonAction();
    $('#lesson-progress').textContent = '';
    $('#lesson-input-area').classList.add('hidden');
    showOptions(null);
    showConfidence(false);
    if (Array.isArray(data.nextTopics)) {
      showCourseSuggestions(data.nextTopics, data.reply && data.message);
      loadProgress().catch(() => {});
    } else if (data.skipped) {
      if (data.warning) $('#lesson-status').textContent = data.warning;
      loadProgress().catch(() => {});
    } else {
      showCelebration(topic, data.warning);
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
  if (!answer || !activeTopicSlug || !lessonActive || input.disabled || recoveryDraft) return;
  const status = $('#lesson-status');
  if (answer.length > TURN_LIMIT) {
    status.textContent = tooLong(answer);
    return;
  }

  const command = choice == null ? answer.trim().toLowerCase() : '';
  const deeper = command === 'go deeper' || command === 'explain more';
  const skip = command === 'skip' || command === 'move on';
  companion(deeper ? 'deeper' : skip ? null : 'thinking');
  // #469: keep focus on the waiting status until the next prompt is ready to read.
  status.textContent = deeper ? 'Opening a deeper question…' : skip ? 'Skipping question…' : 'Sending answer…';
  if (!openPanel) status.focus({ preventScroll: true });
  setLessonRequestPending(true);

  // Keep the draft until the committed reply is known (#364, #194).
  const topic = activeTopicSlug;
  const rated = !deeper && !skip && lessonRating();
  const draft = { ...lessonAt, text: answer, submitted: true, ...rated, ...(deeper && { deeper }) };
  rememberLessonDraft(topic, draft);
  const started = lessonStart;
  const request = new AbortController();
  answerRequest = request;
  const current = () => started === lessonStart;
  try {
    const data = await streamLesson({ topicSlug: topic, answer, choice, ...lessonAt, ...rated }, (chunk) => {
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
      clearLessonPreview();
      companion(null);
      status.textContent = data.reply;
      setLessonRequestPending(false);
      return;
    }
    applyLessonAnswer(topic, answer, data, draft);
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
      return sendLessonAnswer(text, choice);
    });
    return option;
  }));
  box.classList.toggle('hidden', !options?.length);
  $('#lesson-tip').textContent = COMPANION_TIPS[options?.length ? 'options' : 'lesson'];
}

function speakerPrefix(speaker) {
  // #517: the avatar and bubble alignment only identify speakers visually.
  return `<span class="visually-hidden">${speaker}: </span>`;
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

function appendLessonExplainer(container, { paragraph, keyPoints, quote }, visual, sources, linkResources) {
  const card = document.createElement('section');
  card.className = 'lesson-explainer';
  card.innerHTML = `<p>${escapeHTML(paragraph)}</p><ul>${keyPoints.map((point) => `<li>${escapeHTML(point)}</li>`).join('')}</ul>`;
  if (quote && /^https?:\/\//.test(quote.source.url)) {
    const { title, url } = quote.source;
    card.innerHTML += `<figure class="md-quote"><blockquote>${escapeHTML(quote.text)}</blockquote><figcaption><cite><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(title)}</a></cite></figcaption></figure>`;
  }
  if (visual) appendLessonVisual(card, visual);
  if (sources) {
    const footer = document.createElement('footer');
    footer.innerHTML = md(sources, { links: true, linkResources });
    card.appendChild(footer);
  }
  container.appendChild(card);
}

function appendLessonVisual(container, visual) {
  if (visual.kind === 'image') appendLessonImage(container, visual);
  else if (visual.kind === 'scene') {
    // #287: Only a lesson with a diagram needs the player. A missing player
    // or a lesson replaced during loading must leave the prompt usable.
    const slot = document.createComment('lesson scene');
    container.appendChild(slot);
    import('./lesson-scene.js').then(({ createLessonScene }) => {
      if (slot.isConnected) slot.replaceWith(createLessonScene(visual.scene));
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

function showCourseSuggestions(topics = [], message) {
  if (!topics.length && !message) return;
  // #213: the next courses stay beside the closing feedback in the current-question panel.
  const summary = document.createElement('div');
  summary.className = 'lesson-celebration';
  const label = document.createElement('strong');
  label.textContent = [message, topics.length && 'Continue with'].filter(Boolean).join(' ');
  summary.appendChild(label);
  for (const { slug, topic } of topics) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = topic;
    button.addEventListener('click', () => {
      $('#lesson-note').textContent = '';
      return selectTopic(slug, (message) => { $('#lesson-note').textContent = message; });
    });
    summary.appendChild(button);
  }
  $('#lesson-prompt').appendChild(summary);
}

function showCelebration(topic, warning) {
  const summary = document.createElement('div');
  summary.className = warning ? 'lesson-finished' : 'lesson-celebration';
  const status = document.createElement('span');
  // #159: a lesson that was not recorded is finished, not celebrated as progress.
  status.innerHTML = warning ? md(`**Lesson finished.** ${warning}`) : '<strong>Lesson complete.</strong>';
  summary.appendChild(status);

  // #353, #364: the closing feedback and continuation belong together, even if the picker changed.
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary';
  button.textContent = 'Next lesson';
  button.addEventListener('click', () => {
    $('#active-topic').value = topic;
    return startLesson();
  });
  summary.appendChild(button);
  $('#lesson-prompt').appendChild(summary);

  if (warning) return;
  // #292: show the streak this lesson kept going once the server has counted it.
  loadProgress().then((data) => {
    const streak = streakText(data?.streak);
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

// ── Topics view ─────────────────────────────────────────────

const TOPICS_PAGE_SIZE = 50;
let topicLimit = TOPICS_PAGE_SIZE;
$('#btn-add').addEventListener('click', addTopic);
$('#search-topics').addEventListener('input', resetTopicFilter);
$('#topic-category').addEventListener('change', resetTopicFilter);
$('#topic-show-more').addEventListener('click', () => {
  topicLimit += TOPICS_PAGE_SIZE;
  filterTopics();
});

async function loadTopics() {
  const res = await fetch('/api/topics');
  if (!res.ok) throw new Error('Could not load topics.');
  allTopics = await res.json();
  courseBrowser.populateCategories($('#topic-category'), allTopics);
  takeProgress();
  filterTopics();
}

function resetTopicFilter() {
  topicLimit = TOPICS_PAGE_SIZE;
  filterTopics();
}

function filterTopics() {
  const query = $('#search-topics').value;
  const category = $('#topic-category').value;
  $('#topic-category-description').textContent = courseBrowser.categoryDescription(allTopics, category);
  renderTopics(courseBrowser.matches(allTopics, query, category), !query.trim() && !category);
}

function renderTopics(topics, browsing) {
  const list = $('#topic-list');
  const focused = document.activeElement?.closest?.('.topic-card')?.dataset.slug; // a redraw keeps a keyboard student's place
  const progress = topics.filter((t) => t.completed > 0);
  const available = topics.filter((t) => t.completed === 0);
  const featured = browsing ? courseBrowser.firstCourses(available) : [];
  const rest = available.filter((t) => !featured.includes(t));

  let html = '';

  if (progress.length) {
    html += `<h3 class="topic-group">In progress (${progress.length})</h3>`;
    html += progress.map(topicCard).join('');
  }

  if (featured.length) {
    html += '<h3 class="topic-group">Good first courses</h3>';
    html += featured.map(topicCard).join('');
  }

  if (rest.length) html += `<h3 class="topic-group">Not started (${rest.length})</h3>`;
  html += rest.slice(0, topicLimit).map(topicCard).join('');

  $('#topic-show-more').hidden = topicLimit >= rest.length;
  $('#topic-results-status').textContent = topics.length
    ? browsing ? '' : plural(topics.length, 'course')
    : courseBrowser.noMatches;
  list.innerHTML = html;

  list.querySelectorAll('.topic-card').forEach((card) => {
    card.addEventListener('click', () => selectTopic(card.dataset.slug));
    if (focused && card.dataset.slug === focused) card.focus();
  });
}

const LEAN = { over: ', too sure', under: ', not sure enough' };

// Two short lines: one long one ran over the course name on a phone.
function calibrationLines(c) {
  if (!Number.isInteger(c?.match) || !counted(c.count)) return '';
  return `<span class="topic-calibration">${c.match}% confidence match</span><span class="topic-calibration">${plural(c.count, 'rating')}${LEAN[c.tendency] || ''}</span>`;
}

function topicCard(t) {
  // A button, so a keyboard reaches every topic; spans, because a button holds only phrasing content.
  // A course's length until it is started, then how far along it is.
  // #251: how hard it is, and before starting, what to know first.
  const started = t.completed > 0;
  // #292: how a started topic is going lately, once a graded lesson says.
  const accuracy = started && Array.isArray(progressStats.topics) ? progressStats.topics.find((s) => s?.slug === t.slug)?.accuracy : null;
  const level = typeof t.level === 'string' && t.level ? t.level[0].toUpperCase() + t.level.slice(1) : '';
  // #210: how well confidence matched the scores lately, once the student has rated an answer.
  const calibration = started && Array.isArray(progressStats.topics) ? calibrationLines(progressStats.topics.find((s) => s?.slug === t.slug)?.calibration) : '';
  const before = !started && Array.isArray(t.prerequisites) && t.prerequisites.length ? `Before you start: ${t.prerequisites.join(', ')}. Rusty on any of these? Ask the tutor as you go.` : ''; // it prepares, never gates (#260)
  return `<button type="button" class="topic-card" data-slug="${escapeHTML(t.slug)}">
    <span class="topic-main">
      <span class="topic-name">${escapeHTML(t.topic || formatSlug(t.slug))}</span>
      <span class="topic-audience">${escapeHTML(courseBrowser.audience(t.level))}</span>
      ${before ? `<span class="topic-before">${escapeHTML(before)}</span>` : ''}
      ${started ? `<span class="progress-bar"><span class="progress-fill" style="width:${Number(t.percent) || 0}%"></span></span>` : ''}
    </span>
    <span class="topic-progress">${started ? `${Number(t.completed)} of ${Number(t.total)} lessons` : `${Number(t.total)} lessons`}${Number.isInteger(accuracy) ? `<span class="topic-accuracy">${accuracy}% accuracy</span>` : ''}${calibration}${t.starter ? '<span class="topic-starter">Starter course</span>' : ''}${level ? `<span class="topic-level">${escapeHTML(level)}</span>` : ''}</span>
  </button>`;
}

async function requestTopic(topic, { level = 'intermediate', bySlug = false } = {}) {
  const res = await fetch('/api/add-topic', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, level, ...(bySlug && { bySlug }) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Could not add topic (${res.status}).`);
  return data;
}

async function selectTopic(slug, showError = (message) => { $('#topic-error').textContent = message; }) {
  let mine = newChoice();
  try {
    $('#topic-error').textContent = '';
    const data = await requestTopic(slug, { bySlug: true });
    if (mine !== latestChoice) return;
    mine = newChoice(); // the activation needs a snapshot taken after it completed
    if (data.status !== 'existing') watchTopicBuild(slug);
    await loadActiveTopics({ choice: mine });
    if (mine !== latestChoice) return;
    $('#active-topic').value = slug;
    $('#topic-select').classList.add('course-picked');
    $('#demo-recap').hidden = true;
    if (openPanel === 'topics') closeTool({ returnToLesson: true });
    showLessonAction();
    // The list the student chose from is now hidden: land on the next step.
    if ($('#btn-next').classList.contains('hidden')) focusLessonPrompt();
    else $('#btn-next').focus();
    return true;
  } catch (err) {
    if (mine === latestChoice) showError(err.message);
  }
}

async function addTopic() {
  const topic = $('#new-topic').value.trim();
  if (!topic) return;

  const level = $('#new-level').value;
  let mine = newChoice();
  $('#btn-add').disabled = true;

  try {
    $('#topic-error').textContent = '';
    $('#topic-error').textContent = 'Preparing your starter lessons…';
    const data = await requestTopic(topic, { level });
    if (mine !== latestChoice) return;
    mine = newChoice(); // don't reuse a Learn refresh that began before this addition
    $('#topic-error').textContent = '';
    $('#new-topic').value = '';
    await enterNewTopic(data, { choice: mine });
    loadTopics().catch(() => {});
    loadActiveTopics().catch(() => {});
  } catch (err) {
    if (mine === latestChoice) $('#topic-error').textContent = err.message;
  } finally {
    $('#btn-add').disabled = false;
  }
}

// Build progress survives a page reload: changing the active topic reads its saved job.
let buildTimer;
let watchedBuild;
$('#active-topic').addEventListener('change', () => {
  newChoice();
  showLessonAction();
  watchTopicBuild($('#active-topic').value);
  $('#topic-select').classList.add('course-picked');
  if ($('#active-topic').value && openPanel === 'topics') {
    closeTool({ returnToLesson: true });
    if ($('#btn-next').classList.contains('hidden')) focusLessonPrompt();
    else $('#btn-next').focus();
  }
});
$('#btn-retry-build').addEventListener('click', async () => {
  if (!watchedBuild) return;
  const slug = watchedBuild;
  let mine = newChoice();
  $('#btn-retry-build').disabled = true;
  try {
    const data = await requestTopic(slug, { bySlug: true });
    if (mine !== latestChoice) return;
    mine = newChoice();
    await enterNewTopic(data, { choice: mine });
  }
  catch (err) { if (mine === latestChoice) $('#topic-build-status').textContent = err.message; }
  finally { $('#btn-retry-build').disabled = false; }
});

// From the chat's course offer (#273) the student chose this course: `open` is that choice, and its
// lesson opens even over one in progress, which stays saved, unless something newer was chosen since.
// From Topics, an open lesson is left alone. Says what happened: opened, failed, building or superseded.
async function enterNewTopic(data, { open = 0, choice = open || latestChoice } = {}) {
  const superseded = () => choice !== latestChoice;
  if (superseded()) return 'superseded';
  closeTool();
  await loadActiveTopics({ choice });
  if (superseded()) return 'superseded';
  let outcome = 'building';
  if (data.lessonCount) {
    $('#active-topic').value = data.slug;
    $('#topic-select').classList.add('course-picked');
    showLessonAction();
    if (open || !lessonActive) {
      const started = startLesson();
      const startedChoice = latestChoice; // startLesson advances the choice before its first await
      outcome = (await started) || 'failed';
      if (startedChoice !== latestChoice) return 'superseded';
    }
  }
  if (data.status !== 'existing') watchTopicBuild(data.slug, !data.lessonCount, open);
  return outcome;
}

function watchTopicBuild(slug, waitingForStarter = false, open = false) {
  const since = latestChoice; // its starter lessons open only if nothing was chosen after this
  clearTimeout(buildTimer);
  watchedBuild = slug;
  $('#topic-build-status').textContent = '';
  $('#btn-retry-build').classList.add('hidden');
  if (!slug) return;
  async function poll() {
    try {
      const res = await fetch(`/api/topic-build?slug=${encodeURIComponent(slug)}`);
      if (watchedBuild !== slug) return;
      if (res.status === 404) return;
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not read curriculum progress.');
      const phases = { quick: 'Preparing starter lessons', plan: 'Planning the full course', build: 'Writing the full course', verify: 'Checking resource links', critique: 'Reviewing the full course' };
      $('#topic-build-status').textContent = data.status === 'ready'
        ? (data.approved ? 'Full curriculum ready.' : 'Full curriculum ready; some review feedback remains.')
        : data.status === 'failed' ? (data.lessonCount ? 'The full curriculum could not finish. Your available lessons are saved.' : 'Starter lessons could not be prepared. Retry to try again.')
        : `${phases[data.phase] || 'Preparing your course'}…${data.lessonCount ? ' You can keep learning.' : ''}`;
      $('#btn-retry-build').classList.toggle('hidden', data.status !== 'failed');
      if (waitingForStarter && data.lessonCount) {
        waitingForStarter = false;
        const ready = await requestTopic(slug, { bySlug: true });
        if (watchedBuild !== slug) return;
        await loadActiveTopics();
        if (watchedBuild !== slug) return; // another course took over while the topics loaded
        // Its lessons open when ready, if nothing was chosen since (a lesson still loading counts):
        // over an open lesson when the student chose this course in the chat, else only on an empty page.
        if (latestChoice === since && (open || !lessonActive)) {
          $('#active-topic').value = ready.slug;
          await startLesson();
        }
      }
      if (['ready', 'failed'].includes(data.status)) return;
    } catch (err) {
      if (watchedBuild !== slug) return;
      $('#topic-build-status').textContent = err.message;
      $('#btn-retry-build').classList.remove('hidden');
      return;
    }
    if (watchedBuild === slug) buildTimer = setTimeout(poll, 3000);
  }
  poll();
}

// ── Chat view ───────────────────────────────────────────────

$('#btn-send').addEventListener('click', sendChat);
$('#chat-input').addEventListener('input', () => { if ($('#chat-input').value.trim()) companion(null, 'chat'); });
$('#chat-input').addEventListener('keydown', (e) => {
  if (submitsOnEnter(e)) {
    e.preventDefault();
    sendChat();
  }
});

// #460: the current question is carried through the existing history format. Unsent answers
// and partial streamed replies stay on the lesson page.
function chatContextLabel() {
  const slug = (lessonActive && activeTopicSlug) || $('#active-topic').value;
  if (!slug) return '';
  const step = lessonActive && Number.isInteger(lessonAt.step)
    ? $('#lesson-progress').textContent || `Step ${lessonAt.step + 1}` : '';
  const lesson = step && $('#lesson-meta').textContent;
  return [formatSlug(slug), lesson, step].filter(Boolean).join(' · ');
}

function showChatContext() {
  $('#chat-context').textContent = chatContextLabel();
}

// #462: keep Ask closed on reload until its status is known, and guard both typing and sending.
let chatAccess;
let chatSending = false;
const canChat = () => chatAccess && !chatAccess.reason;
const chatUnavailable = {
  chat_limit: 'Your free chat turns have run out.',
  daily_limit: 'Free chat is used up for today.',
  reconnect: 'Your provider key needs to be updated.',
  no_credits: 'Your provider key is out of credits or quota.',
  status_unavailable: 'Could not check whether chat is available.',
};

function renderChatAccess() {
  const { remaining, reason } = chatAccess || {};
  const allowed = Boolean(canChat());
  const retry = reason === 'status_unavailable';
  const status = !chatAccess ? 'Checking chat availability…'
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
  if (!allowed) chatVoice.stop();
  showCompanion('chat');
}

function setChatAccess(access) {
  chatAccess = access;
  renderChatAccess();
}

function refreshChatAccess() {
  if (!draftOwner?.startsWith('acct-')) return;
  setChatAccess(undefined);
  return loadKeyStatus();
}

// #252: keep just the recent successful exchanges in this page's chat.
let chatHistory = [];
async function sendChat() {
  const input = $('#chat-input');
  const message = input.value.trim();
  // One message at a time: Enter waits for the reply, as the disabled Send button does (#269).
  if (!message || !canChat() || chatSending) return;

  const context = chatContextLabel();
  const question = lessonActive && Number.isInteger(lessonAt.step) ? lessonQuestion : '';
  const history = context ? [...chatHistory.slice(-10), {
    role: 'user',
    content: `Current learning context: ${context}${question ? `\nCurrent question: ${question}` : ''}`.slice(0, 4000),
  }] : chatHistory;
  companion('chat-thinking', 'chat'); // first: it takes room from the messages, which then scroll past it
  chatVoice.stop(); // #25: a late result must not refill the box
  input.value = '';
  if (document.activeElement === $('#btn-send')) input.focus({ preventScroll: true });
  const wasTrial = Number.isInteger(chatAccess.remaining);
  chatSending = true;
  $('#btn-send').disabled = true;

  const typing = appendChat('assistant typing', 'Thinking...', true);

  let refused = false;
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
        if (!input.value) input.value = message;
        const reason = Object.hasOwn(chatUnavailable, data.reason) ? data.reason : 'reconnect';
        keyStatusSeq++;
        setChatAccess({ reason });
        return;
      }
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    appendChat('user', message, false);
    appendChat('assistant', data.reply, false, true);
    chatHistory = [...chatHistory, { role: 'user', content: message }, { role: 'assistant', content: data.reply.slice(0, 4000) }].slice(-12);
    if (data.course) offerCourse(data.course);
    if (data.lesson) offerLesson(data.lesson);
  } catch (err) {
    typing.remove();
    appendChat('user', message, false);
    appendChat('assistant', `Error: ${err.message}`);
  } finally {
    companion(null, 'chat');
    // #469: keep the draft field focusable while refreshing. Send is still guarded by chatSending.
    if (wasTrial && !refused) await loadKeyStatus();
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
    let mine = newChoice(); // from the click, so a later click wins whichever answers first
    try {
      const added = await requestTopic(course.slug || course.topic, { bySlug: Boolean(course.slug) });
      if (mine !== latestChoice) { start.disabled = false; return; }
      mine = newChoice();
      const outcome = await enterNewTopic(added, { open: mine });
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
    const choice = newChoice();
    try {
      const active = await loadActiveTopics({ choice });
      if (choice !== latestChoice) return;
      if (!active?.includes(slug)) throw new Error('This topic is no longer in your active topics.');
      $('#active-topic').value = slug;
      closeTool();
      await startLesson();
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

// ── Helpers ─────────────────────────────────────────────────

// #305: a wrapped bubble keeps the whole width it was offered, so it runs on past its longest line.
// Narrowed to that line, a student's bubble is only ever its padding wider than the text. Widths
// are cleared, then all measured, then all set: one layout however many bubbles there are.
function fitBubbles(elements) {
  const bubbles = [...elements].filter((el) => el.matches('.chat-msg.user, .lesson-msg.student'));
  for (const el of bubbles) el.style.width = '';
  const widths = bubbles.map((el) => {
    let right = 0;
    const range = document.createRange();
    // #517: clipped speaker labels still have text rectangles but take no visible space.
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) =>
      node.nodeType === Node.ELEMENT_NODE && node.classList.contains('visually-hidden')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
    while (nodes.nextNode()) {
      const node = nodes.currentNode;
      let lines = [];
      if (node.nodeType === Node.TEXT_NODE) {
        range.selectNodeContents(node);
        lines = range.getClientRects();
      } else if (getComputedStyle(node).display === 'inline') {
        lines = node.getClientRects(); // an inline box such as code: its padding and border reach past its text
      }
      for (const line of lines) right = Math.max(right, line.right);
    }
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const gap = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth) - right;
    return right && gap >= 1 ? `${Math.ceil(box.width - gap)}px` : '';
  });
  bubbles.forEach((el, i) => { el.style.width = widths[i]; });
}

// Text re-wraps when its column changes width (a resized window, a turned phone, a view shown
// again), so the bubbles in it are fitted again. A column growing taller as messages arrive isn't.
const columnWidths = new WeakMap();
const bubbleColumns = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    if (columnWidths.get(target) === contentRect.width) continue;
    columnWidths.set(target, contentRect.width);
    fitBubbles(target.children);
  }
});
['#lesson-conversation', '#chat-messages', '#onboarding-chat'].forEach((s) => bubbleColumns.observe($(s)));

function formatSlug(slug) {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// ── Onboarding ─────────────────────────────────────────────

let onboardingHistory = [];
let tourTopic;

$('#btn-onboard-send').addEventListener('click', sendOnboard);
$('#btn-onboard-browse').addEventListener('click', () => {
  setOnboarding(false);
  openTool('topics', $('#btn-topics'));
});
$('#onboarding-input').addEventListener('keydown', (e) => {
  if (submitsOnEnter(e)) {
    e.preventDefault();
    sendOnboard();
  }
});

async function checkOnboarding() {
  try {
    const res = await fetch('/api/user');
    if (!res.ok) {
      savedStateStatus = 'failed';
      return; // unknown is not "no profile": never onboard a returning student by mistake
    }
    const data = await res.json();
    savedStateStatus = 'ready';
    // A student with topics was onboarded, whatever the profile says (#155).
    if (!data.hasProfile && !data.onboarded && !openPanel) showOnboarding(data.welcome?.name);
    else if (data.welcome) showWelcome(data.welcome, data.hasProfile);
  } catch {
    savedStateStatus = 'failed';
  } finally {
    showLessonAction();
  }
}

// #278: where each course stands, and a button for each thing the student can do next.
// Only over the empty state: a lesson already open (a link, a quick click) keeps the page.
function showWelcome({ name, courses }, hasProfile) {
  studentName = name;
  for (const { slug, inFlight } of courses) if (inFlight) unfinished.add(slug);
  // #193: unless the student chose one, the picker names the course the first card leads with, so
  // the button beside it continues the same lesson.
  if (!latestChoice && courses[0]) $('#active-topic').value = courses[0].slug;
  showLessonAction();
  const title = $('#empty-title');
  if (latestChoice || lessonActive || !title || $('#empty-state').classList.contains('hidden')) return;
  const greeting = hasProfile || courses.some(({ completed, inFlight }) => completed || inFlight) ? 'Welcome back' : 'Welcome';
  title.textContent = name ? `${greeting}, ${name}.` : `${greeting}.`;
  $('#empty-hint').classList.add('hidden');
  $('#welcome-courses').replaceChildren(...courses.map((course, i) => welcomeCourse(course, i === 0)));
  $('#welcome').classList.remove('hidden');
  showGreeting();
}

// #279: one personal line under the greeting, made once a day. The welcome never waits for it.
async function showGreeting() {
  try {
    const res = await nativeFetch('/api/user?greeting=1'); // optional: a 402 never opens the global connect banner
    const { greeting } = res.ok ? await res.json() : {};
    if (!greeting) return;
    $('#welcome-touch').textContent = greeting;
    $('#welcome-touch').classList.remove('hidden');
  } catch { /* the welcome stands without it */ }
}

function welcomeCourse({ slug, topic, completed, total, next, inFlight }, lead) {
  const item = document.createElement('li');
  const about = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = topic.split(/\s+[—–]\s+/)[0]; // "Amateur radio — propagation, …" is "Amateur radio"
  const where = document.createElement('p');
  where.className = 'dim';
  const done = `${completed} of ${total} lessons done.`;
  // The title closes the sentence: most are questions, and "…space?". reads badly.
  where.textContent = inFlight ? `${done} You're on step ${inFlight.step + 1} in lesson ${inFlight.day}, “${inFlight.title}”`
    : next ? `${done} Next: lesson ${next.day}, “${next.title}”`
    : `All ${total} lessons done. 🎉`;
  about.appendChild(name);
  about.appendChild(where);
  const go = document.createElement('button');
  go.type = 'button';
  go.className = lead ? 'primary' : 'secondary';
  go.textContent = inFlight ? '▶ Continue' : !next ? 'Open' : completed ? '▶ Next lesson' : '▶ Start';
  go.addEventListener('click', () => {
    $('#active-topic').value = slug;
    startLesson();
  });
  item.appendChild(about);
  item.appendChild(go);
  return item;
}

$('#welcome-find').addEventListener('click', () => openTool('topics', $('#welcome-find')));
$('#welcome-ask').addEventListener('click', () => openTool('chat', $('#welcome-ask')));

// #167: the dialog is modal, so the page behind it can't be focused or clicked while it is open.
function setOnboarding(open) {
  $('#onboarding-overlay').classList.toggle('hidden', !open);
  $('#app').inert = open;
  if (!open) (openPanel ? $(panelTitles[openPanel]) : $('#btn-topics')).focus();
}

function showOnboarding(name) {
  setOnboarding(true);
  if (name) {
    // #464: the verified account already supplied the name. Start with the learner's goal.
    studentName = name;
    const question = 'What brings you here?';
    const options = ['School', 'Work', 'Pure curiosity'];
    appendOnboardMsg('assistant', `Hi, ${name}! ${question}`, { plain: true }).id = 'onboarding-opening';
    onboardingHistory = [{ role: 'assistant', content: `${question}\n<OPTIONS>${options.join(' | ')}</OPTIONS>` }];
    showOnboardOptions(options);
  } else {
    appendOnboardMsg('assistant', "Hi! I'm OpenTutor 👋 What's your name?").id = 'onboarding-opening';
  }
  const input = $('#onboarding-input');
  // #469: a log revealed with its first entry may not announce that entry on open.
  input.setAttribute('aria-describedby', 'onboarding-opening');
  input.focus();
}

async function sendOnboard() {
  const input = $('#onboarding-input');
  const message = input.value.trim();
  // One answer at a time: a tap or Enter waits for the reply, as the disabled Send button does.
  if (!message || $('#btn-onboard-send').disabled) return;
  if (message.length > TURN_LIMIT) return appendOnboardMsg('assistant', tooLong(message));

  input.value = '';
  // #469: the picked option is about to disappear. The log announces the next reply.
  input.setAttribute('aria-describedby', '');
  input.focus({ preventScroll: true });
  appendOnboardMsg('user', message);
  showOnboardOptions(null);
  $('#btn-onboard-send').disabled = true;
  $('#btn-onboard-browse').disabled = true; // closing the card now would leave the reply nowhere to land

  onboardingHistory.push({ role: 'user', content: message });
  const typing = appendOnboardMsg('assistant typing', 'Thinking...');

  try {
    const res = await fetch('/api/onboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history: onboardingHistory.slice(0, -1) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    // The choices go back as the model wrote them: shown its own questions without them, it stops offering any.
    const offered = data.options?.length ? `\n<OPTIONS>${data.options.join(' | ')}</OPTIONS>` : '';
    onboardingHistory.push({ role: 'assistant', content: data.reply + offered });

    if (data.confirmedTopic) {
      const topic = await requestTopic(data.confirmedTopic, { bySlug: data.confirmedBySlug });
      typing.remove();
      // #464: the planner starts after the tour so the student can see the loading state.
      tourTopic = topic;
      showTour();
    } else {
      typing.remove();
      appendOnboardMsg('assistant', data.reply);
      showOnboardOptions(data.options);
    }
  } catch (err) {
    typing.remove();
    appendOnboardMsg('assistant', `Error: ${err.message}`);
  } finally {
    $('#btn-onboard-send').disabled = false;
    $('#btn-onboard-browse').disabled = false;
  }
}

// #272: a question's choices, as buttons. A tap answers with that text; typing still works.
function showOnboardOptions(options) {
  const box = $('#onboarding-options');
  box.replaceChildren(...(options || []).map((text) => {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.className = 'secondary answer-option';
    choice.textContent = text;
    choice.addEventListener('click', () => {
      $('#onboarding-input').value = text;
      sendOnboard();
    });
    return choice;
  }));
  box.classList.toggle('hidden', !options?.length);
  $('#onboarding-chat').scrollTop = $('#onboarding-chat').scrollHeight; // the chat got shorter: keep the question in view
}

// Once a course is chosen: a short tour of the learner tools in place of the input.
function showTour() {
  for (const id of ['#onboarding-input-area', '#onboarding-options', '#btn-onboard-browse']) $(id).classList.add('hidden');
  $('#onboarding-tour').classList.remove('hidden');
  $('#onboarding-chat').scrollTop = $('#onboarding-chat').scrollHeight;
  $('#btn-tour-start').focus();
}
$('#btn-tour-start').addEventListener('click', async () => {
  setOnboarding(false);
  const topic = tourTopic;
  tourTopic = null;
  if (topic) await enterNewTopic(topic);
  loadActiveTopics().catch(() => {});
  loadTopics().catch(() => {});
});

function appendOnboardMsg(classes, text, { plain = false } = {}) {
  const div = document.createElement('div');
  div.className = `chat-msg ${classes}`;
  if (classes.includes('assistant') && !classes.includes('typing')) {
    div.innerHTML = speakerPrefix('Tutor') + '<span class="tutor-avatar" aria-hidden="true">✦</span><div>' + (plain ? escapeHTML(text) : md(text)) + '</div>';
  } else {
    div.innerHTML = (classes === 'user' ? speakerPrefix('You') : '') + md(text);
  }
  $('#onboarding-chat').appendChild(div);
  fitBubbles([div]);
  $('#onboarding-chat').scrollTop = $('#onboarding-chat').scrollHeight;
  return div;
}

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
  openTool('account', trigger);
  showKeyForm(true);
  $('#key-provider').focus();
}

$('#btn-notice-key').addEventListener('click', () => manageKey($('#btn-notice-key')));
$('#btn-chat-key').addEventListener('click', () => chatAccess?.reason === 'status_unavailable'
  ? refreshChatAccess() : manageKey($('#btn-chat-key')));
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
      if (openPanel === 'account') $('#btn-manage-key').focus({ preventScroll: true });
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
  openTool('topics', $('#btn-topics'));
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
let keyStatusSeq = 0; // only the newest status request may update the page
function knowKey(connected) {
  keyStatusSeq++;
  setChatAccess(connected ? { remaining: null } : undefined);
  if (connected) {
    trialLessonsLeft = undefined;
    keyNoticeError = '';
    showKeyNotice();
  }
}

// Only self-signup accounts get an answer; anyone else sees nothing.
async function loadKeyStatus() {
  const seq = ++keyStatusSeq;
  const s = await fetch('/api/openrouter').then((res) => res.ok ? res.json() : null).catch(() => null);
  if (seq !== keyStatusSeq) return;
  if (draftOwner?.startsWith('acct-')) setChatAccess(s?.chat || { reason: 'status_unavailable' });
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

// ── Init ────────────────────────────────────────────────────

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
  $('#demo-recap-answer').textContent = exchange.answer;
  $('#demo-recap-reply').textContent = exchange.reply;
  $('#demo-recap').hidden = false;
  $('#demo-recap-title').focus();
  return true;
}

$('#btn-demo-continue').addEventListener('click', async () => {
  const button = $('#btn-demo-continue');
  button.disabled = true;
  $('#demo-continue-status').textContent = '';
  if (await selectTopic('game-theory')) await startLesson();
  else $('#demo-continue-status').textContent = 'Could not open Game Theory. Please try again.';
  button.disabled = false;
});

async function restoreTopicBuild() {
  const active = await loadActiveTopics();
  if (!active) return; // a newer choice owns the picker and its build recovery
  try {
    const res = await fetch('/api/topic-build');
    if (!res.ok) return;
    const builds = await res.json();
    const pending = builds.find((b) => b.status !== 'ready' || !active.includes(b.slug));
    if (pending && !watchedBuild) watchTopicBuild(pending.slug, !active.includes(pending.slug));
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
  const account = user?.id?.startsWith('acct-');
  if (account) $('#btn-delete-account').classList.remove('hidden');
  else setChatAccess({ remaining: null });
  if (user?.id) exportButton.classList.remove('hidden');
  if (user?.id) $('#parent-sharing-link').classList.remove('hidden');
  await finishConnect();
  const params = new URLSearchParams(window.location.search);
  const topic = params.get('topic');
  const demoRecap = user?.id && topic === 'game-theory' && params.get('demo') === '1' && showDemoRecap();
  // #355: onboarding and lesson recovery can start other flows. Give the demo handoff the first view.
  if (!demoRecap) {
    await restoreTopicBuild();
    const picker = $('#active-topic');
    const drafts = lessonDrafts();
    const pendingTopic = Array.from(picker.options || []).map((option) => option.value).find((slug) => Object.hasOwn(drafts, slug));
    if (!topic && !latestChoice && pendingTopic) {
      if (!Object.hasOwn(drafts, picker.value)) picker.value = pendingTopic;
      await startLesson();
    }
    // A link may only pre-select a ready-made topic; building a custom one must be the student's own click.
    if (topic && /^[a-z0-9-]{1,80}$/.test(topic)) {
      const catalog = await fetch('/api/catalog').then((r) => (r.ok ? r.json() : [])).catch(() => []);
      if (Array.isArray(catalog) && catalog.some((t) => t.slug === topic)) await selectTopic(topic);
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
  const keyStatus = loadKeyStatus();
  if (!openPanel && panelFromLocation() === 'chat') await keyStatus;
  if (!openPanel) {
    const panel = panelFromLocation();
    if (panel === 'chat' && !canChat()) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    else showPanel(panel);
  }
  if (!demoRecap) checkOnboarding();
  else {
    savedStateStatus = 'ready';
    showLessonAction();
  }
}
initializeLearning().catch(()=>{ $('#empty-state').textContent='Could not load your workspace. Please refresh to try again.'; });

function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
