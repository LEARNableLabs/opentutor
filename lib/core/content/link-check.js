/**
 * Is this link real? The one answer the pipeline's URL check and the shipped-domain audit share (#293).
 *
 * "dead" only on evidence the link does not exist: a YouTube id oEmbed does not know, a DOI Crossref
 * or arXiv does not know, a 404/410, an unresolvable host. A 403, 429, timeout or anything else is
 * "unknown": sites that block bots must not cost a course its reading.
 */

const UA = 'Mozilla/5.0 (compatible; OpenTutorLinkCheck/1.0; +https://github.com/LEARNableLabs/opentutor)';
const YT_ID = /^[\w-]{11}$/;

/** Which check a URL gets, and the URL to ask. Pure, so the routing is testable. */
export function plan(url) {
  let u;
  try { u = new URL(url); } catch { return { kind: 'dead', reason: 'malformed' }; }
  const host = u.hostname.replace(/^www\./, '');
  // A clone locator is interpreted by Git, not by a browser. An HTTP 404 on the page does
  // not establish that the Git remote is absent; keep it for a transport-specific check.
  if (u.pathname.endsWith('.git')) return { kind: 'git', url, host };
  const short = host === 'youtube.com' && u.pathname.match(/^\/shorts\/([^/]+)/);
  // A watch URL with only a playlist (links.js accepts these) has no video id for oEmbed:
  // it gets the ordinary HTTP check below, never a "dead" verdict without a request.
  const playlistOnly = host === 'youtube.com' && u.pathname === '/watch' && !u.searchParams.get('v') && u.searchParams.get('list');
  if (!playlistOnly && (host === 'youtube.com' && u.pathname === '/watch' || host === 'youtu.be' || short)) {
    const id = short ? short[1] : host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
    if (!YT_ID.test(id || '')) return { kind: 'dead', reason: 'not a YouTube id' }; // "pantheon-construction"
    return { kind: 'get', url: `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`, deadOn: [404], host: 'youtube.com' };
  }
  // The handle system knows every registered DOI. Crossref knows only its own: Zenodo, arXiv and
  // figshare DOIs are DataCite's, and a 404 from Crossref says nothing about them.
  if (host === 'doi.org' || host === 'dx.doi.org') return { kind: 'get', url: `https://doi.org/api/handles/${u.pathname.slice(1)}`, deadOn: [404], host: 'doi.org' };
  if (host === 'arxiv.org' && /^\/(abs|pdf)\//.test(u.pathname)) {
    const id = u.pathname.replace(/^\/(abs|pdf)\//, '').replace(/\.pdf$/, '');
    return { kind: 'arxiv', url: `https://export.arxiv.org/api/query?id_list=${id}`, host: 'arxiv.org' };
  }
  return { kind: 'get', url, deadOn: [404, 410], host };
}

export async function check(url, fetchFn = fetch, {
  headFirst = false, redirect = 'follow', signal = AbortSignal.timeout(15000),
} = {}) {
  const p = plan(url);
  if (p.kind === 'dead') return { status: 'dead', reason: p.reason };
  if (p.kind === 'git') return { status: 'unknown', reason: 'Git repository URL requires a Git check' };
  try {
    const headers = { 'User-Agent': UA };
    // #312: use HEAD only for ordinary links. Lookup APIs need GET and some sites refuse HEAD.
    const method = headFirst && p.url === url ? 'HEAD' : 'GET';
    let res = await fetchFn(p.url, { method, headers, redirect, signal });
    if (method === 'HEAD' && [403, 405].includes(res.status)) {
      await res.body?.cancel().catch(() => {});
      res = await fetchFn(p.url, { method: 'GET', headers: { ...headers, Range: 'bytes=0-1023' }, redirect, signal });
    }
    if (p.kind === 'arxiv') {
      const xml = await res.text();
      return res.ok && /<entry>/.test(xml) && !/<title>Error<\/title>/.test(xml) ? { status: 'ok' } : res.ok ? { status: 'dead', reason: 'unknown arXiv id' } : { status: 'unknown', reason: res.status };
    }
    // Stop the unused download before the caller releases its concurrency slot.
    // A stream error during cleanup does not change the HTTP status we already read.
    await res.body?.cancel().catch(() => {});
    return p.deadOn.includes(res.status) ? { status: 'dead', reason: res.status }
      : res.ok ? { status: 'ok' } : { status: 'unknown', reason: res.status };
  } catch (err) {
    const code = err.cause?.code || err.code;
    return code === 'ENOTFOUND' ? { status: 'dead', reason: 'host does not resolve' } : { status: 'unknown', reason: code || err.name };
  }
}

/** Parentheses opened and not closed; negative when more close than open. */
const unclosed = (text) => text.split('(').length - text.split(')').length;

/** Open Markdown emphasis runs (`*` or `_`) still unclosed on the current line before a URL. */
function unclosedEmphasis(linePrefix, ch) {
  const stack = [];
  for (let i = 0; i < linePrefix.length; i++) {
    if (linePrefix[i] === '\\') { i++; continue; }
    if (linePrefix[i] !== ch) continue;
    let end = i;
    while (linePrefix[end] === ch) end++;
    let len = end - i;
    const before = i > 0 ? linePrefix[i - 1] : '';
    // The matched URL begins with "http" immediately after linePrefix.
    const after = end < linePrefix.length ? linePrefix[end] : 'h';
    const leftFlanking = after !== '' && !/\s/.test(after) && (ch !== '_' || !/[A-Za-z0-9]/.test(before));
    const rightFlanking = before !== '' && !/\s/.test(before) && (ch !== '_' || !/[A-Za-z0-9]/.test(after));
    if (rightFlanking) {
      while (len > 0 && stack.length > 0) {
        const top = stack[stack.length - 1];
        if (len >= top) { len -= top; stack.pop(); }
        else { stack[stack.length - 1] = top - len; len = 0; }
      }
    }
    if (len > 0 && leftFlanking) stack.push(len);
    i = end - 1;
  }
  return stack;
}

// ANSI/NISO Z39.56 SICI DOI contribution segments contain a location + colon inside `<...>`
// (e.g. `<305::AID-EURO184>`). Non-overlapping character classes keep matching O(n) on
// unterminated `<111...` inputs and exclude HTML/XML tags like `<h2>` or `<svg:path>`.
const SICI_SEGMENT = /<[^\s<>/"'`\]\\:\d]*\d[^\s<>/"'`\]\\:]*:[^\s<>/"'`\]\\]+>/g;
const URL_PATTERN = /https?:\/\/(?:(?:www\.|dx\.)?doi\.org\/(?:[^\s<>"`\]\\]|<[^\s<>/"'`\]\\:\d]*\d[^\s<>/"'`\]\\:]*:[^\s<>/"'`\]\\]+>)+|[^\s<>"`\]\\]+)/g;
const TRAILING_PROSE_PUNCT = /[.,;:!?。！？、]+$/;

/** Index of the closing `)` that closes `open` outer parentheses, preserving extra `)` inside the URL. */
function unmatchedCloseParenCut(text, open) {
  const unmatched = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      if (depth === 0) unmatched.push(i);
      else depth--;
    }
  }
  return unmatched.length ? unmatched[Math.max(0, unmatched.length - open)] : -1;
}

/**
 * The URLs in a text, or in every string of a value (a curriculum). Preserve parentheses in
 * destinations such as DOI 10.1016/0167-2681(80)90001-1, apostrophes in Wikipedia/LibreTexts
 * paths, and SICI DOI `<...>` segments, while removing surrounding prose and Markdown delimiters.
 */
export function extractUrls(value) {
  if (Array.isArray(value)) return value.flatMap(extractUrls);
  if (value && typeof value === 'object') return Object.values(value).flatMap(extractUrls);
  const text = String(value ?? '').replaceAll('\\/', '/');
  // A resource that is just a URL has no surrounding prose delimiter to remove.
  const isBareDoi = /^https?:\/\/(?:www\.|dx\.)?doi\.org\//i.test(text);
  if (/^https?:\/\/[^\s"`\\]+$/.test(text) && !/[<>]/.test(isBareDoi ? text.replace(SICI_SEGMENT, '') : text)) return [text];
  return [...text.matchAll(URL_PATTERN)].map((match) => {
    const prefix = text.slice(0, match.index);
    // Angle brackets delimit a destination themselves: nothing inside them belongs to the prose.
    if (prefix.endsWith('<') && text[match.index + match[0].length] === '>') return match[0];
    let end = match[0];
    // Inside a single-quoted string/attribute (e.g. `<img src='https://...'/>`), the closing `'`
    // ends the URL so trailing syntax like `/>` is never absorbed.
    if (prefix.endsWith("'")) {
      const close = end.indexOf("'");
      if (close !== -1) return end.slice(0, close);
    }
    const linePrefix = prefix.slice(prefix.lastIndexOf('\n') + 1);
    const explicit = prefix.endsWith('(');
    const open = unclosed(linePrefix);
    // When parentheses are open before the URL (explicit `[label](url)` or prose `(see url)`),
    // strip at most `open` unmatched closing `)` and anything trailing them (such as `'s`).
    if (open > 0) {
      const close = unmatchedCloseParenCut(end, open);
      if (close !== -1) {
        end = end.slice(0, close);
        // Right after "(" the URL is an explicit destination and its punctuation/wildcards stay intact.
        if (explicit) return end;
      }
    }
    let braceWrap = !explicit && prefix.endsWith('{');
    const emphasisStacks = [
      ['*', unclosedEmphasis(linePrefix, '*')],
      ['_', unclosedEmphasis(linePrefix, '_')],
    ];
    for (;;) {
      const prev = end;
      end = end.replace(TRAILING_PROSE_PUNCT, '');
      let stripped = false;
      for (const [ch, stack] of emphasisStacks) {
        if (!stack.length) continue;
        const needed = stack[stack.length - 1];
        if (end.endsWith(ch.repeat(needed))) {
          end = end.slice(0, -needed);
          stack.pop();
          stripped = true;
          break;
        }
      }
      if (stripped) continue;
      if (braceWrap && end.endsWith('}')) { end = end.slice(0, -1); braceWrap = false; continue; }
      if (end === prev) break;
    }
    return end;
  });
}
