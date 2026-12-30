import { isTrustedMarkdownLink } from '../markdown-links.js';
import { lessonMarkdown } from '../lesson-markdown.js';

export const ctx = {
  draftOwner: undefined,
  refreshing: null,
  openPanel: '',
  allTopics: [],
  panelTitles: {},
  activeTopicSlug: null,
  lessonActive: false,
  lessonAt: null,
  lessonQuestion: '',
  latestChoice: 0,
  savedStateStatus: 'pending',
  studentName: '',
  progressStats: {},
  unfinished: new Set(),
  watchedBuild: null,
  chatAccess: null,
  keyStatusSeq: 0,
  lessonVoice: null,
  chatVoice: null,
  exportButton: null,
  lastDebrief: null,
  debriefSent: false,
};

export const $ = (s) => document.querySelector(s);

// Storage can be blocked while cookie sessions and the workspace still work (#323).
export const storage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* the choice lasts this page */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* the session flow can continue */ } },
};
export const DEMO_DRAFT = 'opentutor-demo-exchange';
export const LESSON_DRAFTS = 'opentutor-lesson-drafts';
export const TUTOR_CHAT_DRAFT = 'opentutor-tutor-chat';
let draftAccount = null;

export function clearTutorChat() {
  try { sessionStorage.removeItem(TUTOR_CHAT_DRAFT); } catch { /* storage blocked */ }
}

// #194: a renewed session for the same student can recover their drafts. A different
// student starts with an empty set, including when switching accounts in another tab.
export const workspaceId = (session) => session.user?.id ?? 'local';
export function storedLessonDrafts() {
  try { return JSON.parse(storage.get(LESSON_DRAFTS)); } catch { return null; }
}
export function setDraftOwner(owner) {
  ctx.draftOwner = owner;
  const stored = storedLessonDrafts();
  draftAccount = stored?.owner === owner ? stored : { owner, topics: {} };
  if (stored && stored.owner !== owner) saveLessonDrafts();
}
export function saveLessonDrafts() {
  storage.set(LESSON_DRAFTS, JSON.stringify(draftAccount));
}
export function clearLessonDrafts() {
  ctx.draftOwner = null;
  ctx.lastDebrief = null;
  ctx.debriefSent = false;
  draftAccount = null;
  storage.remove(LESSON_DRAFTS);
  clearTutorChat();
}
export function lessonDrafts() {
  const stored = storedLessonDrafts();
  if (stored?.owner === ctx.draftOwner) draftAccount = stored;
  return draftAccount?.topics || {};
}
export function rememberLessonDraft(topic, draft, expected) {
  if (!draftAccount) return;
  const stored = storedLessonDrafts();
  if (stored && stored.owner !== ctx.draftOwner) return;
  const topics = lessonDrafts();
  if (expected && JSON.stringify(topics[topic]) !== JSON.stringify(expected)) return;
  if (draft?.text?.trim() || draft?.action) topics[topic] = draft;
  else delete topics[topic];
  saveLessonDrafts();
}
export function clearDemoDraft() {
  try { sessionStorage.removeItem(DEMO_DRAFT); } catch { /* the session flow can continue */ }
}

// Sessions live in HttpOnly cookies. A single refresh request prevents rotating
// the same refresh token concurrently when multiple API calls return 401.
export const nativeFetch = window.fetch.bind(window);
export const refreshSession = () => (ctx.refreshing ||= nativeFetch('/api/account', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'refresh'})}).finally(()=>{ctx.refreshing=null;}));
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || '';
  let res = await nativeFetch(input, init);
  if (url.startsWith('/api/') && url !== '/api/account' && res.status === 401) {
    const renewed = await refreshSession();
    // An outage is not a sign-out. A fresh response each time: concurrent callers share `renewed`.
    if (renewed.status >= 500) return new Response(JSON.stringify({ error: 'Sign-in is temporarily unavailable. Please try again.' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    if (renewed.ok) {
      const owner = workspaceId(await renewed.clone().json());
      if (ctx.draftOwner && owner !== ctx.draftOwner) {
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
    if (body?.connect) ctx.showConnect(body, { notice: url !== '/api/chat' });
  }
  return res;
};

// Account POSTs bypass the fetch wrapper. Retry once for the workspace that initiated the action.
export async function postAccountAction(body) {
  const send = () => nativeFetch('/api/account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const owner = ctx.draftOwner;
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


// ── Streaming ──────────────────────────────────────────────
// POST + SSE (EventSource cannot POST). `onToken` fires per chunk; the promise
// resolves with the final payload, so callers keep the shape they already had.

export async function streamLesson(body, onToken, signal) {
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
        if (data.connect) ctx.showConnect(data);
        throw Object.assign(new Error(data.error || 'Lesson failed'), { discard: data.discard });
      }
    }
  }

  if (!result) throw new Error('Connection ended before the reply finished');
  return result;
}

// Append streamed text to a bubble, re-rendering markdown as it grows.
export function appendToBubble(bubble, chunk) {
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
export function md(text, { links = false, linkResources = [], glossary, streaming = false } = {}) {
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
export function glossaryMarker(glossary) {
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

export function bindGlossary(reply) {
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


// ── Helpers ─────────────────────────────────────────────────

// #305: a wrapped bubble keeps the whole width it was offered, so it runs on past its longest line.
// Narrowed to that line, a student's bubble is only ever its padding wider than the text. Widths
// are cleared, then all measured, then all set: one layout however many bubbles there are.
export function fitBubbles(elements) {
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
export function observeBubbleColumns() {
  ['#lesson-conversation', '#chat-messages', '#onboarding-chat'].forEach((s) => bubbleColumns.observe($(s)));
}

export function formatSlug(slug) {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}


export const submitsOnEnter = (e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
export const counted = (n) => Number.isInteger(n) && n > 0;
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const TURN_LIMIT = 4000;
export const tooLong = (text) => `Please shorten this to 4,000 characters or fewer (it has ${text.length.toLocaleString('en-US')}). Your text is still in the box.`;
export function speakerPrefix(speaker) {
  // #517: the avatar and bubble alignment only identify speakers visually.
  return `<span class="visually-hidden">${speaker}: </span>`;
}
export function escapeHTML(value) { return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function autoResizeField(el, maxHeight = 160) {
  if (!el?.style) return;
  if (!el.value) { el.style.height = ''; return; }
  if (!Number.isFinite(el.scrollHeight)) return;
  el.style.height = 'auto';
  if (el.scrollHeight > 0) el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
}
const CHAR_COUNT_WARN_AT = Math.floor(TURN_LIMIT * 0.8);
export function updateCharCounter(el, counterEl) {
  if (!counterEl?.classList) return;
  const len = String(el?.value ?? '').trim().length;
  if (len < CHAR_COUNT_WARN_AT) {
    counterEl.textContent = '';
    counterEl.classList.add('hidden');
    counterEl.classList.remove('is-over-limit');
    return;
  }
  counterEl.textContent = `${len.toLocaleString('en-US')} / ${TURN_LIMIT.toLocaleString('en-US')}`;
  counterEl.classList.remove('hidden');
  counterEl.classList.toggle('is-over-limit', len > TURN_LIMIT);
}

