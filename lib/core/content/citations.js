import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Nothing about who runs the audit goes to these services.
export const USER_AGENT = 'OpenTutor content audit';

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
// #478: "Nature 363, 315-319", "J. Fluid Mech. 12(3): 45-67": a journal, a volume and a page range.
const JOURNAL_REF = /^[\s"”*_,.]*(?:in\s+)?[*_]?\p{Lu}[\p{L}.&' :-]{1,80}?[*_]?,?\s+(?:vol\.?\s*)?\d{1,4}\s*(?:\(\d+\))?\s*[,:]?\s*(?:pp?\.\s*)?[A-Za-z]?\d+\s*[-–—]\s*[A-Za-z]?\d+/u;
const DOI = /\b10\.\d{4,9}\/[^\s"”<>[\]]+/;
/** The first DOI in a line: stops at Markdown delimiters, keeps balanced parentheses ("0031-9201(81)90046-7"). */
function findDoi(line) {
  let doi = line.match(DOI)?.[0];
  if (!doi) return null;
  for (;;) {
    const open = (doi.match(/\(/g) ?? []).length, close = (doi.match(/\)/g) ?? []).length;
    const trimmed = doi.replace(/[.,;:]+$/, '').replace(close > open ? /\)$/ : /(?!)/, '');
    if (trimmed === doi) break;
    doi = trimmed;
  }
  return doi;
}
/**
 * A journal article formatted as a quoted title followed by "Journal Vol, pages" has the
 * reference inside what the parser took for the title (#478). Returns the bare title, or null
 * when the text carries no journal reference.
 */
function splitArticle(text) {
  const m = text.match(/^\s*["“]([^"”]{3,}?)[.,]?["”][.,]?\s*(.*)$/su);
  if (m && JOURNAL_REF.test(m[2])) return m[1].trim();
  return null;
}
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

  // #478: a quoted title followed by a journal, volume and pages is an article, and a DOI says so too.
  let article = false;
  const split = splitArticle(title);
  if (split) { title = split; article = true; }
  else if (JOURNAL_REF.test(tail.replace(/^\s*["”]/, '')) && /^[\s"”*_]/.test(tail) && !/^\s*\(/.test(tail)) article = true;
  const doi = findDoi(line);
  if (doi) article = true;

  // The year belongs to the citation, not to the description after it.
  const near = `${head ?? ''} ${tail.split(/\s[—–]\s(?!\d{4})/)[0]}`.replace(/https?:\S+|arxiv:\S+/gi, '').replace(cleanTitle(title), '');
  const year = apa ? Number(apa[2]) : yearIn(near);
  const publisher = PUBLISHER.test(tail.match(/^[\s"”*_]*(?:by [^(]*)?\(([^)]*)\)/)?.[1] ?? '');
  const arxivId = line.match(/arxiv(?:\.org\/(?:abs|pdf)\/|:\s*)([a-z-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i)?.[1] ?? null;
  const paper = PAPER_NOTE.test(near) || article;
  return [title, ...more].map((t) => ({ title: cleanTitle(t), authors: authors ?? [], year, publisher, arxivId, paper, article, doi }));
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
      const { title, year, publisher, arxivId, paper, article, doi } = entry;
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
      found.push({ file, line: i + 1, kind, title, authors, year, arxivId, ...(article && { article, doi }) });
    }
  }
  return found;
}

export function bibliography(research, resources) {
  return [
    ...parseCitations(research, 'research.md'),
    // An article listed among the resources is still a claim about a real paper (#478).
    ...parseCitations(resources, 'resources.md').filter((c) => c.kind === 'book' || c.article),
  ];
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
  const feed = body.match(/<feed(?:\s[^>]*)?>([\s\S]*)<\/feed\s*>\s*$/)?.[1];
  if (feed === undefined) throw new Error('not an arXiv feed');
  const entries = [...feed.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry\s*>/g)];
  if ((feed.match(/<\/?entry(?=[\s/>])/g)?.length ?? 0) !== 2 * entries.length) {
    throw new Error('malformed arXiv entry');
  }
  return entries.map(([, e]) => {
    const title = decode(e.match(/<title(?:\s[^>]*)?>([^<]*)<\/title\s*>/)?.[1] ?? '');
    // A bad id comes back as an entry titled "Error".
    if (!title || title === 'Error') throw new Error('invalid arXiv entry title');
    const published = e.match(/<published>(\d{4})/)?.[1];
    const journal = e.match(/<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/)?.[1];
    return {
      title,
      authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => decode(m[1])),
      years: [published, ...(journal?.match(/\b(19|20)\d\d\b/g) ?? [])].filter(Boolean).map(Number),
    };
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
  // #478: journal articles, which Open Library does not index. A DOI is looked up directly.
  crossref: {
    label: 'Crossref', interval: 1100,
    urls: (c) => [c.doi
      ? `https://api.crossref.org/works?${new URLSearchParams({ filter: `doi:${c.doi}`, rows: '5', select: 'title,author,issued' })}`
      : `https://api.crossref.org/works?${new URLSearchParams({ 'query.bibliographic': searchable(c.title), rows: '20', select: 'title,author,issued' })}`],
    parse: (body) => JSON.parse(body).message.items.map((w) => ({
      title: (w.title ?? [])[0] ?? '',
      authors: (w.author ?? []).map((a) => [a.given, a.family].filter(Boolean).join(' ') || a.name).filter(Boolean),
      years: [w.issued?.['date-parts']?.[0]?.[0]].filter(Boolean),
    })).filter((r) => r.title),
  },
  semanticscholar: {
    label: 'Semantic Scholar', interval: 3000,
    urls: (c) => [`https://api.semanticscholar.org/graph/v1/paper/search/match?${new URLSearchParams({ query: searchable(c.title), fields: 'title,year,authors' })}`],
    noMatch: (status, body) => status === 404 && /title match not found/i.test(body),
    parse: (body) => JSON.parse(body).data.map((p) => ({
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
  // An article is checked as one; a book is checked as one first, then against the article indexes,
  // because a real work found anywhere passes (#478).
  // An arXiv id is still asked first: the paper may be only there.
  // Without an id, arXiv's title search is still the last resort for a DOI-only preprint citation.
  if (c.article) return c.arxivId ? ['arxiv', 'crossref', 'openalex', 'semanticscholar', 'openlibrary']
    : ['crossref', 'openalex', 'semanticscholar', 'openlibrary', 'arxiv'];
  // Semantic Scholar's 3 s spacing would eat the build's lookup budget, so resources.md books skip it.
  if (c.file === 'resources.md') return ['openlibrary', 'crossref', 'openalex'];
  if (c.arxivId) return ['arxiv', 'semanticscholar', 'crossref', 'openalex', 'openlibrary'];
  return c.kind === 'book' ? ['openlibrary', 'crossref', 'semanticscholar', 'arxiv', 'openalex']
    : ['semanticscholar', 'crossref', 'arxiv', 'openalex', 'openlibrary'];
}

// ── Client ─────────────────────────────────────────────────

/**
 * Cached, rate-limited GETs. Only answers are cached; a refusal or an outage is asked again on
 * the next run. A source that says to come back much later is left alone for the rest of this one.
 */
export function createClient({ fetch: doFetch = fetch, cacheDir, offline = false, signal,
  sleep = (ms, signal) => delay(ms, undefined, { signal }), now = Date.now, retries = 3, requestTimeoutMs = 30_000 } = {}) {
  const last = {}, failures = {}, closed = new Set();
  if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });

  async function records(name, url, lookupSignal = signal) {
    lookupSignal?.throwIfAborted();
    const source = SOURCES[name];
    const file = cacheDir && path.join(cacheDir, `${name}-${crypto.createHash('sha256').update(url).digest('hex').slice(0, 32)}.json`);
    const read = ({ status, body }) => {
      const parsed = source.noMatch?.(status, body) ? [] : source.parse(body);
      // #301: a malformed catalogue response can't establish that a work is missing.
      if (parsed.some((r) => typeof r.title !== 'string' || !r.title.trim() || !Array.isArray(r.authors) || !Array.isArray(r.years))) {
        throw new Error('invalid records');
      }
      return parsed.map((r) => ({ ...r, source: source.label }));
    };
    if (file && fs.existsSync(file)) return read(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (offline) throw new Error(`${source.label}: not cached`);
    if (closed.has(name)) throw new Error(`${source.label}: unavailable for this run`);

    let failure;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const wait = (last[name] ?? -Infinity) + source.interval - now();
      if (wait > 0) await sleep(wait, lookupSignal);
      lookupSignal?.throwIfAborted();
      last[name] = now();
      let backoff = 2000 * 2 ** attempt;
      try {
        const timeout = AbortSignal.timeout(requestTimeoutMs);
        const res = await doFetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: lookupSignal ? AbortSignal.any([lookupSignal, timeout]) : timeout });
        const body = await res.text();
        if (res.status === 200 || source.noMatch?.(res.status, body)) {
          const parsed = read({ status: res.status, body }); // an unreadable 200 is a failure, not "no results"
          if (file) fs.writeFileSync(file, JSON.stringify({ url, status: res.status, body }));
          failures[name] = 0;
          return parsed;
        }
        failure = `HTTP ${res.status}`;
        const retryAfter = Number(res.headers.get('retry-after'));
        if (retryAfter > 120 || (res.status === 429 && retries === 0)) { closed.add(name); break; }
        if (res.status !== 429 && res.status < 500) break;
        backoff = Math.max(backoff, retryAfter * 1000 || 0);
      } catch (err) {
        failure = err.message;
      }
      if (attempt < retries) await sleep(backoff, lookupSignal);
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
export async function checkCitation(citation, client, signal) {
  const seen = [], errors = [];
  for (const name of chainFor(citation)) {
    for (const url of SOURCES[name].urls(citation)) {
      try {
        seen.push(...await client.records(name, url, signal));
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

const citationKey = ({ file, kind, title, authors, year, arxivId, article, doi }) => JSON.stringify([file, kind, title, authors, year, arxivId, Boolean(article), doi ?? null]);

/** #301: keep confirmed results across revisions, including misses that a later timeout must not erase. */
export async function verifyBibliography(research, resources, checked = new Map(), { maxCitations = Infinity, timeoutMs, concurrency = 1, sleep } = {}) {
  const citations = bibliography(research, resources);
  // Give early entries in both files a chance under the shared budget; default checks the full bibliography without silent truncation.
  const limit = Number.isFinite(maxCitations) && maxCitations >= 0 ? maxCitations : citations.length;
  const pending = citations.filter((c) => !checked.has(citationKey(c)))
    .sort((a, b) => a.line - b.line).slice(0, limit);
  if (pending.length) {
    const budgetMs = timeoutMs ?? Math.max(10_000, Math.min(60_000, pending.length * 1_500));
    const workers = Math.max(1, Math.min(pending.length, Math.floor(concurrency) || 1));
    const controller = new AbortController();
    const client = createClient({ signal: controller.signal, retries: 0, requestTimeoutMs: 2_000, ...(sleep && { sleep }) });
    let timer;
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve(); }, budgetMs);
    });
    let cursor = 0;
    const worker = async () => {
      while (cursor < pending.length && !controller.signal.aborted) {
        const index = cursor++;
        const citation = pending[index];
        // Even several stalled indexes must leave time for the next citation.
        const signal = index < pending.length - 1
          ? AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)]) : controller.signal;
        const result = await checkCitation(citation, client, signal);
        if (controller.signal.aborted) return;
        if (result.verdict !== 'unchecked') checked.set(citationKey(citation), result.verdict);
      }
    };
    try {
      await Promise.race([deadline, Promise.all(Array.from({ length: workers }, worker))]);
    } finally {
      clearTimeout(timer);
    }
  }
  return citations.filter((c) => checked.get(citationKey(c)) === 'not-found');
}
