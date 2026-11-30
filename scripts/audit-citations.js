#!/usr/bin/env node
/**
 * Measure how much of the shipped bibliography is real (#301, step 1). Checks the citations in
 * research.md against Semantic Scholar, arXiv, OpenAlex and Open Library, and the books in
 * resources.md against Open Library. Reads domains, never writes them.
 *
 * "Not found" means these indexes returned no matching record. It is a reason to look, not proof
 * of invention: the parser reads free-form markdown and no index is complete.
 *
 * Usage: node scripts/audit-citations.js [--out report.md] [--json results.json]
 *          [--cache dir] [--offline] [slug …]
 * With no slugs it audits SAMPLE. --out replaces only the text between the audit markers.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const DOMAINS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'tutor', 'domains');

// Nothing about who runs the audit goes to these services.
export const USER_AGENT = 'OpenTutor content audit';

/**
 * The stratified sample: in each group the first four of a hand-listed pool of bulk-built domains,
 * ordered by sha256("301:<slug>"), plus every domain that was built individually (the only other
 * kind of build in git history).
 */
export const SAMPLE = {
  maths: ['surreal-numbers', 'graph-theory', 'combinatorics-and-counting', 'game-theory',
    'optimal-transport', 'category-theory', 'mathematics-of-juggling', 'origami-mathematics'],
  sciences: ['atmospheric-chemistry', 'glaciology', 'immunology', 'mycology'],
  humanities: ['linguistics', 'ethics', 'eastern-philosophy', 'film-theory', 'behavioral-economics'],
  crafts: ['beekeeping', 'stained-glass', 'distillation', 'leathercraft'],
};
// Added outside the 2026-08-21 bulk commit (db953c8).
const INDIVIDUAL = new Set(['optimal-transport', 'category-theory', 'mathematics-of-juggling',
  'origami-mathematics', 'behavioral-economics']);

// ── Parsing ────────────────────────────────────────────────

const BOOK_HEADING = /\b(text)?books?\b|\bmanuals?\b|primary texts?|core references/i;
const PAPER_HEADING = /\bpapers?\b|\barticles\b|cited works/i;
const OTHER_HEADING = /video|\bfilms\b|\bmovies\b|auteur|youtube|course|lecture|channel|tool|software|interactive|simulat|playground|communit|forum|supplier|organi[sz]ation|societ|people|researcher|practitioner|maker|master|artist|museum|website|online|code|repositor|data|podcast|syllab|universit|program|journal|thes[ei]s|encyclop|brand|blog|tutorial|connection|topic|figure|educator|learning|pedagog|series$/i;
// A line that names a course, a channel or a site is not a book, wherever it sits.
const NOT_A_WORK = /\b(youtube|opencourseware|MIT OCW|coursera|edx|futurelearn|wikipedia|podcast|blog)\b/i;
const PUBLISHER = /\b(press|publish\w*|publications|books|sons|academic|university|institute|society|association|cent(er|re)|college|library|series|springer|wiley|dover|cambridge|oxford|routledge|penguin|elsevier|norton|pearson|mcgraw|blackwell|hackett|AMS|CRC|ACS|MIT|A ?K Peters|leather)\b/i;
// "Search: …" and "BBC Documentary …" introduce search terms or a film, never a book.
const NOT_A_BOOK_LABEL = /^\**(?:(?:\p{Lu}[\p{L}-]* )?documentary|search)\**\s*(?::|[—–]|(?=["“]))/iu;
// Words that describe what follows them. As a whole "name" they are not an author.
const DESCRIPTOR = /^(also|avoid|book|classic|documentary|early|example|excellent|late|middle|particularly|resource|search|uncurated)$/i;
const NAME_WORD = /^(\p{Lu}[\p{L}\p{M}'’.-]*|van|von|de|der|den|del|da|di|le|la|du|y)$/u;
// "(1975 essay)", "(original 1975 paper)": the entry says it isn't a book.
const PAPER_NOTE = /\((?:(?:original|seminal|classic|survey|\d{4})\s+)*(?:paper|essay|article)\)/i;

/** The people in "A. Smith & Jones (eds.)", or null when the text isn't a list of names. */
export function parseNames(text) {
  const clean = String(text ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bet al\.?|\b(eds?|editors?|edited by|compiled by|translated by|trans)\b\.?|\bDr\.|\bJr\.?/gi, ' ')
    .trim().replace(/['’]s$/, '').replace(/[\s,;:—–.-]+$/, '').trim();
  if (!clean || /\d/.test(clean) || PUBLISHER.test(clean)) return null;
  // A lone initial ("Kahneman, D.") belongs to the name before it.
  const names = clean.split(/\s*(?:,|&|;|\band\b)\s*/).map((n) => n.trim()).filter((n) => n.replace(/\./g, '').length > 1);
  const isName = (n) => { const w = n.split(/\s+/); return w.length <= 5 && !/^(the|an?)$/i.test(w[0]) && w.every((x) => NAME_WORD.test(x)) && /\p{Lu}/u.test(n); };
  return names.length && names.every((n) => isName(n) && !DESCRIPTOR.test(n)) ? names : null;
}

const QUOTED = /["“]([^"”]{3,})["”]|(?<![*\w])\*(?![*\s])([^*]{3,}?)(?<!\s)\*(?![*\w])|(?<![_\w/])_(?![_\s])([^_]{3,}?)(?<!\s)_(?![_\w])/;
const quotedTitle = (m) => m && (m[1] ?? m[2] ?? m[3]);
const yearIn = (s) => { const m = s.match(/\b(1[5-9]\d\d|20\d\d)\b/); return m ? Number(m[1]) : null; };
const cleanTitle = (t) => {
  const clean = t.replace(/\s*\((?:[^()]*\b(?:edition|ed\.|vols?\.?|volumes?)[^()]*|\d{4})\)/gi, '')
    .replace(/^[\s"“*_]+|[\s"”*_,.:;]+$/g, '');
  // A title may end in a quoted phrase; its closing quote went with the wrapping ones.
  const count = (re) => clean.match(re)?.length ?? 0;
  return count(/"/g) % 2 ? `${clean}"` : count(/“/g) > count(/”/g) ? `${clean}”` : clean;
};

// " by A", " edited by A", up to the publisher's parenthesis or the description after a dash.
const BY = /^[\s"”*_,]*(?:\([^)]*\)\s*)?(?:edited |compiled )?by\s+(.+?)(?=\*\*|\s\(|\s[—–-]\s|$)/;

/** The people among the publisher, year and edition in a parenthesis such as "(A, Some College)". */
const peopleIn = (inside) => parseNames(inside?.split(',')
  .filter((part) => !PUBLISHER.test(part) && !/\d|textbook|\bmanual\b/i.test(part)).join(','));

/**
 * Authors, title and year of one list item, or null when it names no work. `listed` says the item
 * sits under a book heading, where a parenthesis after a quoted title, or ending an unquoted bold
 * one, can name its authors.
 */
function parseEntry(line, listed) {
  if (NOT_A_BOOK_LABEL.test(line)) return null;
  const bold = line.match(/^\*\*(.+?)\*\*(?!\*)/); // "**A, *T***" ends at the last pair
  const head = bold ? bold[1].trim() : null;
  if (head?.endsWith(':')) return null; // "**Best for:**" is a label
  let title = null, authors = null, tail = '', more = [];

  const apa = head?.match(/^(.+?)\s*\(((?:1[5-9]|20)\d\d)\)[.,:]?\s+(.+)$/);
  // Quotes inside a bold title mark the title only when nothing but its authors comes before them.
  let inner = head ? head.match(QUOTED) : null;
  const lead = inner ? head.slice(0, inner.index) : '';
  if (lead && !(/(['’]s|[,.:—–-])\s*$/.test(lead) && parseNames(lead))) inner = null;
  const afterBold = bold ? line.slice(bold[0].length) : '';
  const dashTitle = head && parseNames(head) && afterBold.match(/^\s*(?:\([^)]*\)\s*)?[,—–:-]\s*(?=["“*_])/);

  if (apa && parseNames(apa[1])) {
    [authors, title, tail] = [parseNames(apa[1]), apa[3], afterBold];
  } else if (inner || dashTitle || !bold) {
    // A title marked by quotes or italics: in the bold head, after "**Authors** —", or in a plain line.
    const text = inner ? head : dashTitle ? afterBold.slice(dashTitle[0].length) : line;
    const m = text.match(QUOTED);
    if (!m) return null;
    title = quotedTitle(m);
    const before = text.slice(0, m.index);
    tail = text.slice(m.index + m[0].length) + (inner ? afterBold : '');
    const by = tail.match(BY);
    // '**"Title" (A)**'
    const own = inner && peopleIn(head.slice(inner.index + m[0].length).match(/^\s*\(([^()]*)\)$/)?.[1]);
    if (by) authors = parseNames(by[1]);
    else if (dashTitle) authors = parseNames(head);
    else if (own) authors = own;
    else if (before.trim()) {
      authors = parseNames(before);
      if (!authors) return null; // quoted words inside a sentence
    } else if (listed) authors = peopleIn(tail.match(/^[\s"”*_]*\(([^()]*)\)/)?.[1]); // '"Title" (A)'
    for (let rest = tail, next; (next = rest.match(/^\s*(?:and|&)\s*(?=["“*_])/));) {
      rest = rest.slice(next[0].length);
      const second = rest.match(QUOTED);
      if (!second) break;
      more.push(quotedTitle(second));
      rest = rest.slice(second[0].length);
    }
  } else {
    title = head;
    tail = afterBold;
    const by = tail.match(BY);
    const paren = peopleIn(tail.match(/^\s*\(([^)]*)\)/)?.[1]);
    // "**Title (A & B)**"
    const ending = listed && head.match(/^(.+?)\s*\(([^()]*)\)$/);
    const own = ending && peopleIn(ending[2]);
    const dashed = tail.match(/^\s*\(\d{4}\)\s*[—–]\s*(.+)$/);
    const split = head.match(/^(.+?)(?:,| [—–-] )\s*(.+)$/);
    if (by) authors = parseNames(by[1]);
    else if (dashed) authors = parseNames(dashed[1]);
    else if (paren) authors = paren;
    else if (own) [authors, title] = [own, ending[1]];
    else if (split && parseNames(split[1]) && split[1].trim().includes(' ')) [authors, title] = [parseNames(split[1]), split[2]];
  }

  // The year belongs to the citation, not to the description after it.
  const near = `${head ?? ''} ${tail.split(/\s[—–]\s(?!\d{4})/)[0]}`.replace(/https?:\S+|arxiv:\S+/gi, '').replace(cleanTitle(title), '');
  const year = apa ? Number(apa[2]) : yearIn(near);
  const publisher = PUBLISHER.test(tail.match(/^[\s"”*_]*(?:by [^(]*)?\(([^)]*)\)/)?.[1] ?? '');
  const arxivId = line.match(/arxiv(?:\.org\/(?:abs|pdf)\/|:\s*)([a-z-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i)?.[1] ?? null;
  const paper = PAPER_NOTE.test(near);
  return [title, ...more].map((t) => ({ title: cleanTitle(t), authors: authors ?? [], year, publisher, arxivId, paper }));
}

/**
 * The works cited in a domain file. research.md yields books and papers; resources.md only books.
 * Courses, videos, tools and people are not citations.
 */
export function parseCitations(markdown, file) {
  const found = [], headings = [], seen = new Set();
  const lines = String(markdown).split('\n');
  for (const [i, raw] of lines.entries()) {
    const h = raw.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      headings.length = h[1].length - 1;
      headings[h[1].length - 1] = h[2];
      continue;
    }
    const item = raw.match(/^\s*(?:(?:[-+]|\*(?=\s)|\d+\.)\s+(.*)|((?:\*\*|\*(?!\s)|["“]).*))$/);
    if (!item) continue;
    const line = (item[1] ?? item[2]).trim();
    let section = 'neutral';
    // The nearest heading that says what kind of thing is listed decides.
    for (const name of [...headings].reverse()) {
      if (!name) continue;
      if (BOOK_HEADING.test(name)) section = 'book';
      else if (PAPER_HEADING.test(name)) section = 'paper';
      else if (OTHER_HEADING.test(name)) section = 'other';
      else continue;
      break;
    }
    if (section === 'other' || (file === 'resources.md' && section === 'paper') || NOT_A_WORK.test(line)) continue;
    for (const entry of parseEntry(line, section === 'book') ?? []) {
      const { title, year, publisher, arxivId, paper } = entry;
      let { authors } = entry;
      // lib/core/research.js ends such a line with a citation count and puts the authors on the next.
      if (!authors.length && /[—–]\s*\d+ citations\s*$/.test(line)) {
        const next = lines[i + 1]?.match(/^\s+(?!https?:)(\S.*)/)?.[1];
        authors = next?.split(',').map((n) => n.trim()).filter(Boolean) ?? [];
      }
      if (title.length < 3 || /^https?:/.test(title)) continue;
      // Outside a book or paper list only "title + author" is a citation; inside one, a year or publisher will do.
      if (!authors.length && !arxivId && (section === 'neutral' || !(year || publisher) || /https?:\/\//.test(line))) continue;
      // A textbook may link its free copy on arXiv, so the book heading outranks the id.
      const kind = paper || section === 'paper' ? 'paper' : section === 'book' ? 'book'
        : arxivId ? 'paper' : publisher || file === 'resources.md' ? 'book' : 'unknown';
      // The same title under another author is a second claim, and often the wrong one.
      const key = `${normalize(title)}|${authors.map(surname).join(' ')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ file, line: i + 1, kind, title, authors, year, arxivId });
    }
  }
  return found;
}

// ── Matching ───────────────────────────────────────────────

export function normalize(s) {
  return String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .replace(/^(the|a|an) /, '');
}

const SUBTITLE = /\s*(?::| [—–-] )\s*/;

/** Whether two titles name the same work. A subtitle may be missing from one side, not differ. */
export function titleMatches(claimed, candidate) {
  const a = normalize(claimed), b = normalize(candidate);
  if (!a || !b) return false;
  if (a === b) return true;
  const [aMain, ...aSub] = claimed.split(SUBTITLE), [bMain, ...bSub] = candidate.split(SUBTITLE);
  if ((!aSub.length && normalize(bMain) === a) || (!bSub.length && normalize(aMain) === b)) return true;
  // A catalogue may add a further subtitle to the one cited ("…: a mathematical novelette").
  if (aSub.length && b.startsWith(`${a} `) && candidate.split(SUBTITLE).length > claimed.split(SUBTITLE).length) return true;
  const x = new Set(a.split(' ')), y = new Set(b.split(' '));
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.85;
}

// "Smith, John" in a catalogue puts the surname first.
const surname = (name) => {
  const head = String(name).includes(',') ? String(name).split(',')[0] : String(name);
  return normalize(head).split(' ').filter((w) => w.length > 1 && !['jr', 'sr', 'iii'].includes(w)).pop();
};

// Surname against surname: a claimed "William James" must not match a recorded "James Smith".
function authorMatches(claimed, actual) {
  const recorded = new Set(actual.map(surname).filter(Boolean));
  return claimed.some((n) => recorded.has(surname(n)));
}

/**
 * Compare a citation with the records of one or more searches. Each record is
 * { title, authors, years, source }. A year within one of any recorded year counts.
 */
export function judge(citation, records) {
  const same = records.filter((r) => titleMatches(citation.title, r.title));
  if (!same.length) return { verdict: 'not-found' };
  const byAuthor = citation.authors.length ? same.filter((r) => authorMatches(citation.authors, r.authors)) : same;
  if (!byAuthor.length) {
    const other = same.find((r) => r.authors.length);
    // A record without authors can neither confirm nor contradict the ones cited.
    if (!other) return { verdict: 'unchecked', errors: [`${same[0].source}: title found, no author on record`] };
    return { verdict: 'wrong-metadata', field: 'author', source: other.source, found: `${other.title}, by ${other.authors.slice(0, 3).join(', ')}` };
  }
  const dated = byAuthor.find((r) => !citation.year || r.years.some((y) => Math.abs(y - citation.year) <= 1));
  if (dated) return { verdict: 'verified', source: dated.source };
  const years = [...new Set(byAuthor.flatMap((r) => r.years))].sort();
  if (!years.length) return { verdict: 'unchecked', errors: [`${byAuthor[0].source}: title found, no year on record`] };
  const span = years.length > 4 ? `${years.length} years from ${years[0]} to ${years.at(-1)}` : years.join(', ');
  return { verdict: 'wrong-metadata', field: 'year', source: byAuthor[0].source, found: `${byAuthor[0].title}, ${span}` };
}

// ── Sources ────────────────────────────────────────────────

const decode = (s) => s.replace(/\s+/g, ' ').trim()
  .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]);

function parseArxiv(body) {
  if (!body.includes('<feed')) throw new Error('not an arXiv feed');
  return [...body.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].flatMap(([, e]) => {
    const title = e.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1];
    // A bad id comes back as an entry titled "Error".
    if (!title || decode(title) === 'Error') return [];
    const published = e.match(/<published>(\d{4})/)?.[1];
    const journal = e.match(/<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/)?.[1];
    return [{
      title: decode(title),
      authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => decode(m[1])),
      years: [published, ...(journal?.match(/\b(19|20)\d\d\b/g) ?? [])].filter(Boolean).map(Number),
    }];
  });
}

const searchable = (title) => title.replace(/[^\p{L}\p{N}'’]+/gu, ' ').trim();
const mainTitle = (title) => title.split(SUBTITLE)[0];

export const SOURCES = {
  openlibrary: {
    label: 'Open Library', interval: 1100,
    urls(c) {
      const url = (q) => `https://openlibrary.org/search.json?${new URLSearchParams({ ...q, limit: '20', fields: 'title,subtitle,author_name,first_publish_year,publish_year' })}`;
      // A leading article the catalogue omits makes the whole search come back empty.
      const bare = (t) => searchable(t).replace(/^(the|an?) /i, '');
      const title = bare(mainTitle(c.title)), author = c.authors.length ? surname(c.authors[0]) : null;
      // The title field is strict about wording, so the last try is a plain query.
      return [author && url({ title, author }), url({ title }), url({ q: `${bare(c.title)} ${author ?? ''}`.trim() })].filter(Boolean);
    },
    parse: (body) => JSON.parse(body).docs.map((d) => ({
      title: d.subtitle ? `${d.title}: ${d.subtitle}` : d.title,
      authors: d.author_name ?? [],
      years: [d.first_publish_year, ...(d.publish_year ?? [])].filter(Boolean),
    })),
  },
  semanticscholar: {
    label: 'Semantic Scholar', interval: 3000,
    urls: (c) => [`https://api.semanticscholar.org/graph/v1/paper/search/match?${new URLSearchParams({ query: searchable(c.title), fields: 'title,year,authors' })}`],
    noMatch: (status, body) => status === 404 && /title match not found/i.test(body),
    parse: (body) => (JSON.parse(body).data ?? []).map((p) => ({
      title: p.title, authors: (p.authors ?? []).map((a) => a.name), years: p.year ? [p.year] : [],
    })),
  },
  arxiv: {
    label: 'arXiv', interval: 3100,
    urls: (c) => [
      c.arxivId && `https://export.arxiv.org/api/query?${new URLSearchParams({ id_list: c.arxivId })}`,
      `https://export.arxiv.org/api/query?${new URLSearchParams({ search_query: `ti:"${searchable(c.title)}"`, max_results: '10' })}`,
    ].filter(Boolean),
    parse: parseArxiv,
  },
  openalex: {
    label: 'OpenAlex', interval: 500,
    urls: (c) => [`https://api.openalex.org/works?${new URLSearchParams({ filter: `title.search:${searchable(c.title)}`, per_page: '25', select: 'title,publication_year,authorships' })}`],
    parse: (body) => JSON.parse(body).results.map((w) => ({
      title: w.title ?? '',
      authors: (w.authorships ?? []).map((a) => a.author?.display_name).filter(Boolean),
      years: w.publication_year ? [w.publication_year] : [],
    })),
  },
};

/** Which indexes can answer for a citation, in the order asked. OpenAlex has a small daily budget, so it goes late. */
export function chainFor(c) {
  if (c.file === 'resources.md') return ['openlibrary'];
  if (c.arxivId) return ['arxiv', 'semanticscholar', 'openalex', 'openlibrary'];
  return c.kind === 'book' ? ['openlibrary', 'semanticscholar', 'arxiv', 'openalex']
    : ['semanticscholar', 'arxiv', 'openalex', 'openlibrary'];
}

// ── Client ─────────────────────────────────────────────────

/**
 * Cached, rate-limited GETs. Only answers are cached; a refusal or an outage is asked again on
 * the next run. A source that says to come back much later is left alone for the rest of this one.
 */
export function createClient({ fetch: doFetch = fetch, cacheDir, offline = false,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, retries = 3 } = {}) {
  const last = {}, failures = {}, closed = new Set();
  if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });

  async function records(name, url) {
    const source = SOURCES[name];
    const file = cacheDir && path.join(cacheDir, `${name}-${crypto.createHash('sha256').update(url).digest('hex').slice(0, 32)}.json`);
    const read = ({ status, body }) => (source.noMatch?.(status, body) ? [] : source.parse(body))
      .map((r) => ({ ...r, source: source.label }));
    if (file && fs.existsSync(file)) return read(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (offline) throw new Error(`${source.label}: not cached`);
    if (closed.has(name)) throw new Error(`${source.label}: unavailable for this run`);

    let failure;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const wait = (last[name] ?? -Infinity) + source.interval - now();
      if (wait > 0) await sleep(wait);
      last[name] = now();
      let backoff = 2000 * 2 ** attempt;
      try {
        const res = await doFetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30000) });
        const body = await res.text();
        if (res.status === 200 || source.noMatch?.(res.status, body)) {
          const parsed = read({ status: res.status, body }); // an unreadable 200 is a failure, not "no results"
          if (file) fs.writeFileSync(file, JSON.stringify({ url, status: res.status, body }));
          failures[name] = 0;
          return parsed;
        }
        failure = `HTTP ${res.status}`;
        const retryAfter = Number(res.headers.get('retry-after'));
        if (retryAfter > 120) { closed.add(name); break; }
        if (res.status !== 429 && res.status < 500) break;
        backoff = Math.max(backoff, retryAfter * 1000 || 0);
      } catch (err) {
        failure = err.message;
      }
      if (attempt < retries) await sleep(backoff);
    }
    // Ten lookups lost in a row: the service is down or the quota is gone.
    failures[name] = (failures[name] ?? 0) + 1;
    if (failures[name] >= 10) closed.add(name);
    throw new Error(`${source.label}: ${failure}`);
  }

  return { records };
}

/**
 * Check one citation, stopping at the first full match. Without one, the answer is "unchecked"
 * if any lookup failed: the missing index might have held the match.
 */
export async function checkCitation(citation, client) {
  const seen = [], errors = [];
  for (const name of chainFor(citation)) {
    for (const url of SOURCES[name].urls(citation)) {
      try {
        seen.push(...await client.records(name, url));
      } catch (err) {
        errors.push(err.message);
        continue;
      }
      const result = judge(citation, seen);
      if (result.verdict === 'verified') return { ...citation, ...result };
    }
  }
  if (errors.length) return { ...citation, verdict: 'unchecked', errors: [...new Set(errors)] };
  return { ...citation, ...judge(citation, seen) };
}

// ── Report ─────────────────────────────────────────────────

const percent = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : '–');

/** Counts for one slice of the results. Rates are over what was checked. */
export function tally(results) {
  const count = (v) => results.filter((r) => r.verdict === v).length;
  const t = { total: results.length, verified: count('verified'), wrong: count('wrong-metadata'), missing: count('not-found'), unchecked: count('unchecked') };
  return { ...t, checked: t.total - t.unchecked };
}

function table(label, rows) {
  const out = [`| ${label} | Cited | Checked | Verified | Wrong metadata | Not found | Error rate |`, '|---|--:|--:|--:|--:|--:|--:|'];
  for (const [name, results] of rows) {
    const t = tally(results);
    out.push(`| ${name} | ${t.total} | ${t.checked} | ${t.verified} | ${t.wrong} (${percent(t.wrong, t.checked)}) | ${t.missing} (${percent(t.missing, t.checked)}) | ${percent(t.wrong + t.missing, t.checked)} |`);
  }
  return out.join('\n');
}

/** The markdown report. `results` carry slug and group. */
export function renderReport(results, domains) {
  const research = results.filter((r) => r.file === 'research.md');
  const books = results.filter((r) => r.file === 'resources.md');
  const groups = [...new Set(domains.map((d) => d.group))];
  const by = (list, key, values) => values.map((v) => [v, list.filter((r) => r[key] === v)]);
  const sections = [];
  for (const [heading, list] of [['research.md citations (all indexes)', research], ['resources.md books (Open Library)', books]]) {
    sections.push(`### ${heading}`, '', table('Domain group', [...by(list, 'group', groups), ['**All**', list]]), '',
      table('Build', by(list, 'build', ['bulk', 'individual'])), '');
  }
  sections.push('### Per domain', '', '| Domain | Group | Build | research.md: errors / checked (cited) | resources.md: errors / checked (cited) |', '|---|---|---|--:|--:|');
  for (const d of domains) {
    const cell = (list) => { const t = tally(list.filter((r) => r.slug === d.slug)); return `${t.wrong + t.missing} / ${t.checked} (${t.total})`; };
    sections.push(`| ${d.slug} | ${d.group} | ${d.build} | ${cell(research)} | ${cell(books)} |`);
  }
  const flagged = results.filter((r) => r.verdict !== 'verified');
  sections.push('', '### Every item not verified', '', '| Where | Cited as | Result | What the index holds |', '|---|---|---|---|');
  const cellText = (s) => String(s).replace(/\|/g, '\\|');
  for (const r of flagged) {
    const cited = [r.title, r.authors.join(', '), r.year].filter(Boolean).join(' · ');
    const result = r.verdict === 'wrong-metadata' ? `wrong ${r.field}` : r.verdict;
    sections.push(`| ${r.slug}/${r.file}:${r.line} | ${cellText(cited)} | ${result} | ${cellText(r.found ? `${r.found} (${r.source})` : r.errors?.join('; ') ?? '')} |`);
  }
  return sections.join('\n');
}

const START = '<!-- audit:start -->', END = '<!-- audit:end -->';

/** `existing` with its generated part replaced, so hand-written findings survive a re-run. */
export function mergeReport(existing, generated) {
  const block = `${START}\n${generated}\n${END}`;
  const from = existing.indexOf(START), to = existing.indexOf(END);
  if (from >= 0 && to > from) return existing.slice(0, from) + block + existing.slice(to + END.length);
  return `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${block}\n`;
}

async function main(argv) {
  const options = { cache: path.join(os.tmpdir(), 'opentutor-content-audit') }, slugs = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--offline') options.offline = true;
    else if (['--out', '--json', '--cache'].includes(argv[i]) && argv[i + 1]) options[argv[i].slice(2)] = argv[++i];
    else if (argv[i].startsWith('-')) throw new Error(`Unknown or incomplete option: ${argv[i]}`);
    else slugs.push(argv[i]);
  }
  const groupOf = (slug) => Object.keys(SAMPLE).find((g) => SAMPLE[g].includes(slug)) ?? 'ungrouped';
  const domains = (slugs.length ? slugs : Object.values(SAMPLE).flat())
    .map((slug) => ({ slug, group: groupOf(slug), build: INDIVIDUAL.has(slug) ? 'individual' : 'bulk' }));

  const work = [];
  for (const domain of domains) {
    if (!/^[a-z0-9-]+$/.test(domain.slug) || !fs.existsSync(path.join(DOMAINS_DIR, domain.slug))) throw new Error(`No such domain: ${domain.slug}`);
    for (const file of ['research.md', 'resources.md']) {
      const full = path.join(DOMAINS_DIR, domain.slug, file);
      if (!fs.existsSync(full)) continue;
      const citations = parseCitations(fs.readFileSync(full, 'utf8'), file)
        .filter((c) => file === 'research.md' || c.kind === 'book');
      work.push(...citations.map((c) => ({ ...domain, ...c })));
    }
  }
  console.error(`${work.length} citations in ${domains.length} domains`);

  const client = createClient({ cacheDir: options.cache, offline: options.offline });
  const results = [];
  for (const item of work) {
    const result = await checkCitation(item, client);
    results.push(result);
    console.error(`[${results.length}/${work.length}] ${result.verdict} ${item.slug}/${item.file}:${item.line} ${item.title}`);
  }
  const report = renderReport(results, domains);
  if (options.json) fs.writeFileSync(options.json, `${JSON.stringify(results, null, 2)}\n`);
  if (options.out) fs.writeFileSync(options.out, mergeReport(fs.existsSync(options.out) ? fs.readFileSync(options.out, 'utf8') : '', report));
  else console.log(report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
}
