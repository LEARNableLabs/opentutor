import { isTrustedMarkdownLink, WIKIPEDIA } from '../../../public/markdown-links.js';

// Only links a student can trust reach them (#271): the lesson's own resources, a Wikipedia
// article, or a YouTube search. Any other markdown link keeps its text and loses its URL, so an
// invented or lookalike address is never clickable.
const SOURCE_FOOTER = /^[ \t]*>[ \t]*📚[ \t]*Sources?[ \t]*:/i;

// Only the fixed Wikipedia origin is fetched. A redirect or timeout loses the link.
async function verifiedWikipedia(url) {
  try {
    const response = await fetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(2500) });
    return response.ok;
  } catch { return false; }
}

// The links a lesson may carry (#271): at most 8, and none whose shape can't be real (#293).
export const lessonLinks = (resources) => (Array.isArray(resources) ? resources : [])
  .filter((r) => typeof r === 'string' && /^https?:\/\//.test(r) && !inventedLink(r)).slice(0, 8);

// Verify once before saving the plan so opening the card or resuming costs no request (#328).
export async function keepVerifiedGlossary(glossary, resources) {
  const shortText = (value, max) => typeof value === 'string' && value.trim() && value.length <= max;
  if (!Array.isArray(glossary) || !glossary.length || glossary.length > 6
      || glossary.some((entry) => !shortText(entry?.term, 100) || !shortText(entry?.plain, 350))) return undefined;

  const trusted = lessonLinks(resources);
  return Promise.all(glossary.map(async ({ term, plain, url }) => {
    const entry = { term: term.trim(), plain: plain.trim() };
    if (typeof url !== 'string') return entry;
    const address = url.trim().replaceAll('&amp;', '&');
    const keep = WIKIPEDIA.test(address) ? await verifiedWikipedia(address) : trusted.includes(address);
    return keep ? { ...entry, url: address } : entry;
  }));
}

const QUESTION_MARK = /[?¿;؟፧⁇⁈⁉⸮꘏]/u;
const QUESTION_START = /^(?:(?:how|why|what|which|who|where|when)\s+)?(?:am|is|are|was|were|can|could|do|does|did|has|have|had|will|would|should|may|might|must)\s+(?:a|an|the|i|you|we|they|he|she|it|this|that|there|someone|either|each|both|any)\b/i;
const TASK_START = /^(?:answer|apply|calculate|check|choose|compare|complete|compute|consider|define|derive|describe|determine|discuss|draw|estimate|explain|fill|find|give|guess|hold|identify|imagine|justify|label|list|name|pick|predict|prove|rank|recall|select|show|sketch|solve|state|summarize|suppose|tell|think|try|use|work out|write)(?:\s|$)/i;
const TASK_PHRASE = /\b(?:your (?:task|turn|challenge)\b|you (?:should|must|need to|have to)\b|let['’]s\s)/i;

function hasLessonPrompt(value) {
  if (typeof value !== 'string') return false;
  const text = value.normalize('NFKC');
  if (QUESTION_MARK.test(text) || /_{2,}/.test(text)) return true;
  return text.split(/[.!;:\n–—]+\s*/u).some((clause) => {
    const start = clause.trimStart()
      .replace(/^(?:(?:\d+[.)]|[-*#•>“"'(])\s*)+/, '')
      .replace(/^(?:(?:first|next|then|now|please|as an exercise)[,\s]+)*/i, '');
    return QUESTION_START.test(start) || TASK_START.test(start) || TASK_PHRASE.test(start);
  });
}

const CONTROL_CHARS = /[\x00-\x1f\x7f\u2028\u2029]/u;

function sanitizeWorkedExample(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cleanLine = (value, max) => typeof value === 'string' && value.length <= max && !CONTROL_CHARS.test(value) && value.trim();
  const title = cleanLine(raw.title, 100);
  if (!title || hasLessonPrompt(title) || !Array.isArray(raw.steps) || raw.steps.length < 2 || raw.steps.length > 4) return null;
  const steps = [];
  for (const item of raw.steps) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const label = cleanLine(item.label, 48);
    const body = cleanLine(item.body, 220);
    if (!label || !body || hasLessonPrompt(label) || hasLessonPrompt(body)) return null;
    steps.push({ label, body });
  }
  return { title, steps };
}

export function explainerHasPrompt({ paragraph, keyPoints, watchOut, workedExample, quote }) {
  return hasLessonPrompt(paragraph) || (Array.isArray(keyPoints) && keyPoints.some(hasLessonPrompt))
    || hasLessonPrompt(watchOut)
    || hasLessonPrompt(workedExample?.title)
    || (Array.isArray(workedExample?.steps) && workedExample.steps.some((step) => hasLessonPrompt(step?.label) || hasLessonPrompt(step?.body)))
    || hasLessonPrompt(quote?.text) || hasLessonPrompt(quote?.source?.title);
}

export async function keepVerifiedExplainer(explainer) {
  const shortText = (value, max) => typeof value === 'string' && value.length <= max && value.trim();
  const paragraph = shortText(explainer?.paragraph, 800);
  const points = explainer?.keyPoints;
  if (!paragraph || paragraph.split(/\s+/).length > 80 || !Array.isArray(points)
      || points.length < 3 || points.length > 5 || points.some((point) => !shortText(point, 160))) return;

  const card = { paragraph, keyPoints: points.map((point) => point.trim()) };
  if (explainerHasPrompt(card)) return;
  const watchOut = shortText(explainer.watchOut, 180);
  if (watchOut && !hasLessonPrompt(watchOut)) card.watchOut = watchOut;
  const workedExample = sanitizeWorkedExample(explainer.workedExample);
  if (workedExample) card.workedExample = workedExample;
  const text = shortText(explainer.quote?.text, 280);
  const title = shortText(explainer.quote?.source?.title, 120);
  const url = shortText(explainer.quote?.source?.url, 1_000);
  // #284: A lesson's listed URLs grant permission to link, but don't prove a quote or
  // authorize a server fetch. Verify against the fixed Wikipedia API when evidence is available.
  if (text && title && url && WIKIPEDIA.test(url)) {
    try {
      const article = new URL(url).pathname.slice('/wiki/'.length);
      const address = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(decodeURIComponent(article))}`;
      const response = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(2500) });
      if (response.ok) {
        const article = await response.json();
        const verifiedTitle = shortText(article.title, 120);
        if (verifiedTitle && typeof article.extract === 'string'
            && article.extract.replace(/\s+/g, ' ').includes(text.replace(/\s+/g, ' '))) {
          card.quote = { text, source: { title: verifiedTitle, url } };
          if (explainerHasPrompt(card)) return;
        }
      }
    } catch { /* A missing source leaves the explanation intact (#284). */ }
  }
  return card;
}

/** Drop protocol source lines when they have not been verified, preserving ordinary quoted text. */
export function withoutSources(text) {
  return String(text ?? '').split('\n').filter((line) => !SOURCE_FOOTER.test(line)).join('\n').trimEnd();
}

/** Stream prose immediately, but hold quoted lines until they can be identified as source footers. */
export function sourceFilter(onToken) {
  let lineStart = true;
  let quote = '';
  let footer = false;
  const filter = (chunk) => {
    let out = '';
    for (const ch of chunk) {
      if (footer) {
        if (ch === '\n') { footer = false; lineStart = true; }
      } else if (quote) {
        quote += ch;
        if (SOURCE_FOOTER.test(quote)) { footer = true; quote = ''; continue; }
        // Once this prefix cannot be source metadata, emit it immediately. An
        // ordinary final quote streams even when it never ends with a newline.
        const prefix = quote.replace(/[ \t]/g, '').toLowerCase();
        if (!['>📚source:', '>📚sources:'].some((head) => head.startsWith(prefix))) {
          out += quote;
          quote = '';
          lineStart = ch === '\n';
        }
      } else if (lineStart && (ch === '>' || ch === ' ' || ch === '\t')) quote = ch;
      else { out += ch; lineStart = ch === '\n'; }
    }
    if (out) onToken(out);
  };
  filter.flush = () => {
    if (quote) { const tail = quote; quote = ''; onToken(tail); }
  };
  return filter;
}

// #628: a Wikipedia article can exist and still be about another work, as a link to The Merchant of
// Venice under a question about Hamlet. An article counts only when every word of its title (less its
// disambiguation, "Mercury (planet)") turns up in what the learner asked or the answer says.
const MINOR_WORDS = new Set(['a', 'an', 'and', 'the', 'of', 'in', 'on', 'for', 'to', 'by', 'at', 'with', 'or', 'from', 'as']);
// C, C++ and C# are different languages: the symbols join the name ("C Sharp" is C#) before
// punctuation goes, and a version (C++20) is a word of its own.
const wordsOf = (text) => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/(?<![\p{L}\p{N}])(\p{L})[ _]sharp(?![\p{L}\p{N}])/giu, '$1#')
  .replace(/([\p{L}\p{N}])(\+\+|#)(?!\p{L})/gu, (m, name, mark) => `${name}${mark === '#' ? 'sharp' : 'plusplus'} `)
  .toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// A title word matches itself or a regular plural only (equilibrium, equilibria; cost, costs), never a
// longer word that merely starts the same way: "platforms" is not Plato.
const PLURALS = [[/$/, 's'], [/$/, 'es'], [/y$/, 'ies'], [/um$/, 'a'], [/us$/, 'i'], [/on$/, 'a'], [/is$/, 'es']];
const sameWord = (title, word) => word === title || PLURALS.some(([end, plural]) => end.test(title) && title.replace(end, plural) === word);

// Words a canonical title adds to a topic's usual name ("Binary search algorithm", "Pythagorean theorem"):
// one may go unsaid when the title's other words are all there.
const GENERIC_WORDS = new Set(['algorithm', 'theorem', 'principle', 'law', 'effect', 'problem', 'method',
  'equation', 'process', 'model', 'theory', 'concept', 'paradox', 'hypothesis', 'phenomenon', 'system']);

/** Whether a Wikipedia article's title names something the discussion is about (#628). */
export function citesDiscussedWork(url, discussion) {
  let title;
  try { title = decodeURIComponent(new URL(url).pathname.slice('/wiki/'.length)); } catch { return false; }
  const all = wordsOf(title.replace(/_/g, ' ').replace(/\s*\([^()]*\)\s*$/, ''));
  const wanted = all.filter((w) => !MINOR_WORDS.has(w));
  const seen = wordsOf(discussion);
  const said = (w) => seen.some((s) => sameWord(w, s));
  if (!wanted.length) return false;
  const distinctive = wanted.filter((w) => !GENERIC_WORDS.has(w));
  if (distinctive.length && distinctive.every(said) && wanted.length - distinctive.length <= 1) return true;
  if (wanted.every(said)) return true;
  // An abbreviation, in capitals, of a title of two or more words stands for it: GDP, Gross domestic
  // product. Capitals only, so "us" is never the United States.
  const initials = (words) => words.map((w) => w[0]).join('').toUpperCase();
  const abbreviations = String(discussion ?? '').match(/(?<![\p{L}\p{N}])\p{Lu}{2,}(?![\p{L}\p{N}])/gu) || [];
  return wanted.length > 1 && [initials(wanted), initials(all)].some((a) => abbreviations.includes(a));
}

// #628: a passage the learner supplied in quotes ("this excerpt: ‘Neither a borrower nor a lender be’")
// that the answer quotes back. The message must call it a passage, so a quoted term such as "supply and
// demand" is not one; a quoted title ("The Merchant of Venice", every longer word capitalized) is not
// one either; and the answer must repeat four words of it in a row. An apostrophe followed by a letter
// (Don't) stays inside a single-quoted passage.
const QUOTED_SPAN = /(?<![\p{L}\p{N}])(?:“([^”]+)”|‘([^’]+(?:’[\p{L}][^’]*)*)’|"([^"]+)"|'([^']+(?:'[\p{L}][^']*)*)')(?![\p{L}\p{N}])/gu;
const PASSAGE_WORD = /\b(?:excerpts?|passages?|quot(?:e|es|ed|ation|ations)|lines?|text|poem|verses?|stanzas?|extracts?|paragraphs?|sentences?)\b/i;
const RUN = 4;
export function quotesSuppliedPassage(message, answer) {
  const asked = String(message ?? '');
  if (!PASSAGE_WORD.test(asked.replace(QUOTED_SPAN, ' '))) return false;
  const said = ` ${wordsOf(answer).join(' ')} `;
  for (const m of asked.matchAll(QUOTED_SPAN)) {
    const span = m[1] ?? m[2] ?? m[3] ?? m[4];
    const long = span.split(/\s+/).filter((w) => w.length > 3);
    // With no longer word to judge by ("A Cat and a Dog"), every word but the minor ones decides.
    const telling = long.length ? long : span.split(/\s+/).filter((w) => !MINOR_WORDS.has(wordsOf(w)[0]));
    if (telling.length && telling.every((w) => /^\p{Lu}/u.test(w))) continue;
    const words = wordsOf(span);
    for (let i = 0; i + RUN <= words.length; i++) {
      if (said.includes(` ${words.slice(i, i + RUN).join(' ')} `)) return true;
    }
  }
  return false;
}

const SUPPLIED = 'the passage you supplied';

/**
 * Keep a source footer only when its citations are supplied resources or existing Wikipedia pages.
 * With `asked` (Ask's learner message, #628), a Wikipedia article must also name what the learner
 * asked about, the earlier conversation (`discussed`) covered or the answer discusses, and a passage the learner supplied and the answer quotes is
 * credited to them first.
 */
export async function keepVerifiedSources(text, allowed = [], { asked, discussed = '' } = {}) {
  const original = String(text ?? '');
  const lines = original.trimEnd().split('\n');
  const last = lines.length - 1;
  const footer = SOURCE_FOOTER.test(lines[last]);
  const prose = footer ? lines.slice(0, last).filter((line) => !SOURCE_FOOTER.test(line)).join('\n') : withoutSources(original);
  const discussion = asked === undefined ? null : `${discussed}\n${asked}\n${prose}`;
  const supplied = discussion !== null && quotesSuppliedPassage(asked, prose);
  const trusted = new Set(Array.isArray(allowed) ? allowed : []);
  const citations = footer ? [...lines[last].matchAll(/\[([^\]\n]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g)].slice(0, 2) : [];
  const verified = await Promise.all(citations.map(async ([, label, address]) => {
    const url = address.replaceAll('&amp;', '&');
    if (trusted.has(url)) return `[${label}](${url})`;
    if (!WIKIPEDIA.test(url) || (discussion !== null && !citesDiscussedWork(url, discussion))) return null;
    return await verifiedWikipedia(url) ? `[${label}](${url})` : null;
  }));
  const kept = [...(supplied ? [SUPPLIED] : []), ...verified.filter(Boolean)];
  // A credit added to a reply that had no footer gets the blank line a footer usually has.
  return kept.length ? `${prose}${footer ? '\n' : '\n\n'}> 📚 Sources: ${kept.join('; ')}` : prose.trimEnd();
}

export function keepTrustedLinks(text, allowed = []) {
  const trusted = new Set(Array.isArray(allowed) ? allowed.filter((u) => typeof u === 'string') : []);
  // One level of parentheses inside a URL, as in a Wikipedia title like Mercury_(planet).
  const unlinkOnce = (s) => s.replace(/\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, (link, label, url) => {
    // The prompt shows resources XML-escaped, so a copied one may come back with &amp; for &.
    const plain = url.replaceAll('&amp;', '&');
    return isTrustedMarkdownLink(plain, trusted) ? `[${label}](${plain})` : label;
  });
  // Until nothing changes: unlinking [[x](a)](b) leaves [x](b), a new link to check. Each pass
  // that changes anything makes the text shorter, so this ends.
  let out = String(text ?? '');
  for (let prev; prev !== out;) [prev, out] = [out, unlinkOnce(out)];
  return out;
}

// #293: a YouTube video id is 64 bits in 11 characters, so its last character holds 4 bits: one of 16.
export const VIDEO_ID = /^[\w-]{10}[AEIMQUYcgkosw048]$/;
// A playlist id is PL and 16 hex digits (the older kind) or 32 characters, as every shipped one is.
// Rarer kinds (a channel's uploads, a mix, an album) only have to start with two capitals and run on: the shortest is 13.
const PLAYLIST_ID = /^(?:PL(?:[0-9A-F]{16}|[\w-]{32})|(?!PL)[A-Z]{2}[\w-]{11,}|WL|LL|LM)$/; // WL, LL, LM: YouTube's own lists

/**
 * Why a lesson resource can't be a real link, or null when its shape could be (#293): a YouTube id of
 * the wrong shape, or a placeholder. Offline, so a real-shaped link can still be dead.
 */
export function inventedLink(url) {
  let u;
  try { u = new URL(url); } catch { return /^https?:\/\//i.test(url) ? 'malformed link' : null; } // a reference such as "Futuyma Ch. 11" is no link to judge
  const host = u.hostname.replace(/\.$/, ''); // www.youtube.com. is the same host
  const youtube = /(^|\.)youtube(-nocookie)?\.com$/.test(host);
  const [, first, second] = u.pathname.split('/');
  // A path segment keeps its percent escapes, which an id may carry: judge the id they spell.
  const fromPath = (segment) => { try { return decodeURIComponent(segment); } catch { return ''; } }; // a malformed escape is no id
  let video = null;
  if (host === 'youtu.be') video = fromPath(first);
  else if (youtube && u.pathname === '/watch') video = u.searchParams.get('v'); // no v (watch?list=…): no id to judge
  // embed/videoseries embeds its list. /live on its own is a page, not a stream.
  else if (youtube && (first === 'embed' || first === 'shorts' || (first === 'live' && second)) && second !== 'videoseries') video = second == null ? null : fromPath(second);
  if (video != null && !VIDEO_ID.test(video)) return 'invalid YouTube video id';
  // /watch/<id> looks like a video link but YouTube doesn't serve it: the id belongs in ?v= (#338).
  if (youtube && first === 'watch' && second != null) return 'malformed link';
  // A link that plays a playlist: /playlist, or a watch or embed link with a list and no video of its own.
  // With a video, the video still plays whatever the list, so the list isn't judged.
  const playsList = u.pathname === '/playlist' || (first === 'embed' && second === 'videoseries') || (u.searchParams.has('list') && video == null);
  if (youtube && playsList && !PLAYLIST_ID.test(u.searchParams.get('list') || '')) return 'invalid YouTube playlist id';
  if (/(^|\.)example(\.(com|net|org))?$/.test(host)) return 'placeholder';
  // "example" where an id belongs, after the id's prefix (PMC-example-…). A slug that merely starts example- can
  // be real: Khan Academy's /v/example-3-…, GitHub's dockersamples/example-voting-app.
  if (/\/[A-Z]+-example-/.test(u.pathname)) return 'placeholder';
  return null;
}
