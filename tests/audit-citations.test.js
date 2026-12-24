import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  parseCitations, bibliography, parseNames, titleMatches, judge, createClient, checkCitation, chainFor,
  SOURCES, USER_AGENT, verifyBibliography,
} from '../lib/core/citations.js';
import { tally, renderReport, mergeReport, SAMPLE } from '../scripts/audit-citations.js';
import { formatResearchContext } from '../lib/core/research.js';

// #301: the content audit. Every network answer here is a stub.

const titles = (md, file = 'research.md') => parseCitations(md, file).map((c) => [c.title, c.authors, c.year]);
const one = (line, heading = '### Textbooks') => titles(`${heading}\n${line}`)[0];

describe('parseCitations (#301)', () => {
  it.each([
    ['- **"On Numbers and Games"** by John H. Conway (A K Peters/CRC Press, 2001) — The treatment', ['On Numbers and Games', ['John H. Conway'], 2001]],
    ['- H. Gonshor\'s "An Introduction to the Theory of Surreal Numbers" (Cambridge, 1986)', ['An Introduction to the Theory of Surreal Numbers', ['H. Gonshor'], 1986]],
    ['- **Seinfeld & Pandis** — "Atmospheric Chemistry and Physics" (comprehensive)', ['Atmospheric Chemistry and Physics', ['Seinfeld', 'Pandis'], null]],
    ['- *The Way of Zen* by Alan Watts - popular introduction', ['The Way of Zen', ['Alan Watts'], null]],
    ['- **Villani, "Optimal Transport: Old and New"** (2009) — treatise', ['Optimal Transport: Old and New', ['Villani'], 2009]],
    ['- **Emily Riehl, Category Theory in Context** (Dover 2017) — Intermediate', ['Category Theory in Context', ['Emily Riehl'], 2017]],
    ['- **Janeway\'s Immunobiology** (Murphy & Weaver, 10th ed.) — standard', ['Janeway\'s Immunobiology', ['Murphy', 'Weaver'], null]],
    ['- **An Introduction to Combinatorics** (David Guichard, Whitman College) — graphs', ['An Introduction to Combinatorics', ['David Guichard'], null]],
    ['- **Kahneman, D. (2011). Thinking, Fast and Slow** — the introduction', ['Thinking, Fast and Slow', ['Kahneman'], 2011]],
    ['- **Aristotle, *Nicomachean Ethics*** — Books I-II', ['Nicomachean Ethics', ['Aristotle'], null]],
    ['- Mill, *Utilitarianism* (1861) — short', ['Utilitarianism', ['Mill'], 1861]],
    ['- **Biology of the Honey Bee** by Mark Winston — best overview since 1990', ['Biology of the Honey Bee', ['Mark Winston'], null]],
    ['- **"The Alcohol Textbook" (5th ed.) by Jacques, Lyons, and Kelsall** — standard', ['The Alcohol Textbook', ['Jacques', 'Lyons', 'Kelsall'], null]],
  ])('reads %s', (line, expected) => {
    expect(one(line)).toEqual(expected);
  });

  it.each([
    ['- **The Fifth Kingdom (Bryce Kendrick)** — Readable introduction', ['The Fifth Kingdom', ['Bryce Kendrick'], null]],
    ['- **Atmospheric Chemistry and Physics (Seinfeld & Pandis)** — Comprehensive', ['Atmospheric Chemistry and Physics', ['Seinfeld', 'Pandis'], null]],
    // "Blackwell" also names a publisher, so only the other two are kept; one is enough to match.
    ['- **Introductory Mycology (Alexopoulos, Mims, Blackwell)** — Classic', ['Introductory Mycology', ['Alexopoulos', 'Mims'], null]],
    ['- **"An Elegant Defense" (Matt Richtel)** — narrative immunology', ['An Elegant Defense', ['Matt Richtel'], null]],
  ])('reads authors in parentheses inside the bold span: %s', (line, expected) => {
    expect(one(line)).toEqual(expected);
  });

  it.each([
    ['- **"Tea: Bioactivity and Therapeutic Potential"** (Victor R. Preedy, ed.) — overview', ['Tea: Bioactivity and Therapeutic Potential', ['Victor R. Preedy'], null]],
    ['- **"The Tea Enthusiast\'s Handbook"** (Mary Lou Heiss & Robert J. Heiss) — guide', ['The Tea Enthusiast\'s Handbook', ['Mary Lou Heiss', 'Robert J. Heiss'], null]],
    ['- **"Tea Processing and Manufacture"** (Y.H. Hui & E.Ö. Evranuz, eds.) — manual', ['Tea Processing and Manufacture', ['Y.H. Hui', 'E.Ö. Evranuz'], null]],
    ['- "The Book of Tea" (Kakuzō Okakura) — history', ['The Book of Tea', ['Kakuzō Okakura'], null]],
  ])('reads authors in parentheses after a quoted title: %s', (line, expected) => {
    expect(one(line)).toEqual(expected);
  });

  it('does not take a parenthesis after a quoted title for authors outside a book list or when it names no one', () => {
    expect(titles('## Wild Cards\n- **"Urban Forests"** (New Zealand) — law', 'resources.md')).toEqual([]);
    expect(titles('### Books\n- **"Pickling"** (2nd ed.) — protocols\n- **"Essays"** (Oxford UP) — study', 'resources.md'))
      .toEqual([['Essays', [], null]]); // kept for its publisher, which is not an author
  });

  it.each([['West Academic', [['Computer Crime Law', [], null]]], ['DOJ Manual', []]])(
    'does not take "(%s)" after a quoted title for an author', (name, expected) => {
      expect(titles(`### Books\n- *Computer Crime Law* (${name})`)).toEqual(expected);
    });

  it('does not take a descriptive label before a quotation for an author', () => {
    const md = [
      '### Books', '- Search: "tea oxidation", "tea fermentation"', '- Documentary: "Tea, the Story of a Leaf" (PBS)',
      '- BBC Documentary "Handwriting: Lost Art?"', '- **Documentary: "A Leaf"** (2010)', '- Example: "Mummy Brown"',
      '- Book: "Knife Engineering"',
    ].join('\n');
    expect(titles(md, 'resources.md')).toEqual([]);
    expect(titles('## Wild Cards\n- Documentary: "Tea, the Story of a Leaf" (PBS)', 'resources.md')).toEqual([]);
  });

  it('keeps an author written before a colon, or named after a labelled title', () => {
    expect(one('- John Preskill: "Quantum Computation" (1998)')).toEqual(['Quantum Computation', ['John Preskill'], 1998]);
    expect(one('- Book: "When Genius Failed" by Roger Lowenstein')).toEqual(['When Genius Failed', ['Roger Lowenstein'], null]);
    expect(one('- Gerald Early: "Tuxedo Junction"')).toEqual(['Tuxedo Junction', ['Gerald Early'], null]);
  });

  it('reads the three books in tea/resources.md and neither the search terms nor the documentary', () => {
    const file = path.resolve(import.meta.dirname, '../skills/tutor/domains/tea/resources.md');
    expect(parseCitations(fs.readFileSync(file, 'utf8'), 'resources.md').map((c) => c.line)).toEqual([7, 11, 15]);
  });

  it('does not take a parenthesis in a bold head for authors when it names no one', () => {
    expect(titles('### Textbooks\n- **Combinatorics (Open Textbook)** — University of Lethbridge', 'resources.md')).toEqual([]);
    expect(titles('## Notes\n- **Medical Mycology Series - Dr. Morgan (Cedars Sinai)** — lectures', 'resources.md')).toEqual([]);
    expect(titles('## Organisations\n- **Protein Data Bank (PDB)** — structures', 'resources.md')).toEqual([]);
    expect(titles('## Supplementary\n- **Protein Data Bank (PDB)** — structures', 'resources.md')).toEqual([]);
  });

  it('reads a pipeline-written paper with its authors after the year, keeping quoted words in the title', () => {
    expect(one('- **Providing Visual "Big Pictures" in Economics** (2016) — Seyyed Ali Zeytoon Nejad Moosavian', '## Key Papers (arxiv)'))
      .toEqual(['Providing Visual "Big Pictures" in Economics', ['Seyyed Ali Zeytoon Nejad Moosavian'], 2016]);
  });

  it('keeps a textbook a book when its free copy is on arXiv', () => {
    const md = '### Textbooks\n- **Tom Leinster, _Basic Category Theory_** (Cambridge, 2014) — Free PDF: https://arxiv.org/pdf/1612.09375';
    expect(parseCitations(md, 'resources.md')).toMatchObject([{ kind: 'book', arxivId: '1612.09375' }]);
  });

  it.each([
    '- **"Logic and Conversation"** by H.P. Grice (original 1975 paper)',
    '- **Laura Mulvey: "Visual Pleasure and Narrative Cinema"** (1975 essay) — male gaze',
    '- **Burkard Polster, "The Mathematics of Juggling" (survey article)**',
  ])('takes an entry that calls itself a paper for one: %s', (line) => {
    expect(parseCitations(`## Wild Cards\n${line}`, 'resources.md')).toMatchObject([{ kind: 'paper' }]);
  });

  it('does not take a description that mentions a paper for the label', () => {
    const md = '### Textbooks\n- **"Graphs"** by A. Smith — grew out of a (1975 paper)';
    expect(parseCitations(md, 'resources.md')).toMatchObject([{ kind: 'book' }]);
  });

  it.each([
    ['category-theory', 11, 'book'], ['linguistics', 225, 'paper'], ['film-theory', 13, 'paper'],
  ])('classifies %s/resources.md:%i as a %s', (slug, line, kind) => {
    const file = path.resolve(import.meta.dirname, '../skills/tutor/domains', slug, 'resources.md');
    expect(parseCitations(fs.readFileSync(file, 'utf8'), 'resources.md').find((c) => c.line === line)?.kind).toBe(kind);
  });

  // The two shapes lib/core/research.js writes with the authors on the next line.
  const found = {
    arxiv: [], youtube: [], github: [], wikiLinks: [], syllabi: [], wikipedia: null,
    semanticScholar: [{ title: 'Prospect Theory', year: 1979, citationCount: 9, authors: ['Daniel Kahneman', 'Amos Tversky'], tldr: 'Risk.', url: 'https://example.org/a' }],
    openAlex: [{ type: 'work', name: 'Social Network Analysis', description: '1994 — 17243 citations', authors: ['Stanley Wasserman', 'Katherine Faust'], doi: 'https://doi.org/10.1017/x' }],
  };

  it('reads the authors the research pipeline writes under a title', () => {
    expect(titles(formatResearchContext(found))).toEqual([
      ['Prospect Theory', ['Daniel Kahneman', 'Amos Tversky'], 1979],
      ['Social Network Analysis', ['Stanley Wasserman', 'Katherine Faust'], 1994],
    ]);
  });

  it('catches a wrong author on such an entry', () => {
    const [, c] = parseCitations(formatResearchContext(found), 'research.md');
    const record = { title: c.title, authors: ['Someone Else'], years: [1994], source: 'OpenAlex' };
    expect(judge(c, [record])).toMatchObject({ verdict: 'wrong-metadata', field: 'author' });
  });

  it('takes no summary, link or next entry for the missing authors', () => {
    const none = {
      ...found,
      semanticScholar: [{ ...found.semanticScholar[0], authors: [], tldr: 'Risk' }],
      openAlex: [{ ...found.openAlex[0], authors: [] }, { ...found.openAlex[0], name: 'Second Work', authors: [], doi: null }],
    };
    expect(titles(formatResearchContext(none)).map(([, a]) => a)).toEqual([[], [], []]);
  });

  it('reads the authors of all five works under behavioral-economics Highly Cited Works', () => {
    const file = path.resolve(import.meta.dirname, '../skills/tutor/domains/behavioral-economics/research.md');
    const works = parseCitations(fs.readFileSync(file, 'utf8'), 'research.md').filter((c) => c.line >= 50);
    expect(works).toHaveLength(5);
    expect(works.map((c) => c.authors[0])).toEqual(['Douglas M. Bates', 'Alessandro Liberati', 'Paul DiMaggio', 'Patricia Cohen', 'Paul Michael Romer']);
  });

  it('keeps the closing quote of a title that ends in a quoted phrase', () => {
    expect(one('- **Teaching Visual "Big Pictures"** (2016) — Ann Lee', '## Key Papers (arxiv)')[0]).toBe('Teaching Visual "Big Pictures"');
  });

  it('takes an arXiv id and makes the item a paper', () => {
    const [c] = parseCitations('- **"Games and Numbers"** by Dierk Schleicher (arXiv:math/0410026)', 'research.md');
    expect(c).toMatchObject({ kind: 'paper', arxivId: 'math/0410026', year: null, line: 1 });
  });

  it('reads both titles of "A\'s X and Y"', () => {
    expect(titles('- Sergei Eisenstein\'s "Film Form" and "The Film Sense" — montage').map(([t]) => t))
      .toEqual(['Film Form', 'The Film Sense']);
  });

  it('keeps the same title claimed for a second author, which is often the wrong one', () => {
    const md = '### Textbooks\n- **Physics of Glaciers** by Cuffey & Paterson\n- **The Physics of Glaciers** by Hooke (4th ed.)';
    expect(titles(md).map(([, a]) => a)).toEqual([['Cuffey', 'Paterson'], ['Hooke']]);
  });

  it('leaves out courses, videos, films, blogs, people, labels and prose', () => {
    const md = [
      '### Video Lectures', '- Colin Wright — "Five Balls, Two Hands"',
      '## Essential Films for Study', '- **Breathless** (Godard, 1960)',
      '## Blog Posts', '- **Blayk Puckett: "Siteswap"** (2017)',
      '### Researchers', '- **Thomas Seeley** (Cornell) — swarms',
      '## Notes', '- Misconception risk: reducing theories to "do whatever makes you happy"',
      '  - **Best for:** Core curriculum', '- **MIT OpenCourseWare 7.014** by Staff', '- **Upanishads** (multiple translations)',
    ].join('\n');
    expect(titles(md)).toEqual([]);
  });

  it('takes only books from resources.md', () => {
    const md = '### Textbooks\n- **Carving Leather** by Al Stohlman\n## Academic Papers\n- **"Ester Formation"** by A. Smith';
    expect(titles(md, 'resources.md').map(([t]) => t)).toEqual(['Carving Leather']);
  });

  it('knows a publisher or a phrase from a list of names', () => {
    expect(parseNames('Dadant & Sons, ed.')).toBeNull();
    expect(parseNames('The Gateless Gate')).toBeNull();
    expect(parseNames('multiple translations')).toBeNull();
    expect(parseNames('Erik D. Demaine and Joseph O’Rourke')).toHaveLength(2);
  });

  it('finds citations in every sampled domain', () => {
    const dir = path.resolve(import.meta.dirname, '../skills/tutor/domains');
    const empty = Object.values(SAMPLE).flat().filter((slug) => !['research.md', 'resources.md']
      .some((f) => parseCitations(fs.readFileSync(path.join(dir, slug, f), 'utf8'), f).length));
    expect(empty).toEqual([]);
  });

  it.each(['mycology', 'atmospheric-chemistry'])('finds the three textbooks in %s/resources.md', (slug) => {
    const file = path.resolve(import.meta.dirname, '../skills/tutor/domains', slug, 'resources.md');
    expect(parseCitations(fs.readFileSync(file, 'utf8'), 'resources.md').filter((c) => c.kind === 'book')).toHaveLength(3);
  });
});

// Every index answering "nothing found", in the shape each one uses (#478 added Crossref).
const answerEmpty = (url) => url.includes('openlibrary') ? Response.json({ docs: [] })
  : url.includes('crossref') ? Response.json({ message: { items: [] } })
  : url.includes('semanticscholar') ? new Response('{"error":"Title match not found"}', { status: 404 })
  : url.includes('arxiv') ? new Response('<feed></feed>')
  : Response.json({ results: [] });

describe('build verification budget (#301)', () => {
  const books = '## Books\n- **First Novel** by Ada Smith\n- **Second Novel** by Ada Smith';

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('caps new lookups and reuses verified records on the next round', async () => {
    const fetchBook = vi.fn(async (url) => Response.json({ docs: [{
      title: new URL(url).searchParams.get('title'), author_name: ['Ada Smith'],
    }] }));
    vi.stubGlobal('fetch', fetchBook);
    const checked = new Map();
    for (const title of ['First Novel', 'Second Novel']) {
      expect(await verifyBibliography('', books, checked, { maxCitations: 1 })).toEqual([]);
      expect(new URL(fetchBook.mock.lastCall[0]).searchParams.get('title')).toBe(title);
    }
    expect(fetchBook).toHaveBeenCalledTimes(2);
    expect(checked.size).toBe(2);
  });

  it('abandons a stalled lookup at the deadline without treating it as a miss', async () => {
    vi.useFakeTimers();
    const fetchBook = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('fetch', fetchBook);
    const checked = new Map();
    const result = verifyBibliography('', books, checked, { timeoutMs: 5 });
    await vi.advanceTimersByTimeAsync(5);
    expect(await result).toEqual([]);
    expect(fetchBook).toHaveBeenCalledTimes(1);
    expect(fetchBook.mock.lastCall[1].signal.aborted).toBe(true);
    expect(checked.size).toBe(0);
  });

  it('checks the second book even when every request for the first stalls', async () => {
    const titles = [];
    vi.stubGlobal('fetch', async (url, { signal }) => {
      const params = new URL(url).searchParams;
      const query = params.get('title') ?? params.get('q') ?? params.get('query.bibliographic') ?? '';
      titles.push(query);
      if (query.startsWith('First Novel')) {
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
      }
      return answerEmpty(url);
    });
    const checked = new Map();
    const missing = await verifyBibliography('', books, checked);
    expect(titles).toContain('Second Novel');
    expect(missing.map((citation) => citation.title)).toEqual(['Second Novel']);
    expect(checked.size).toBe(1);
  }, 12_000);

  it('checks a later book when multiple indexes stall on a research paper', async () => {
    const research = '## Papers\n- **Slow Paper** by Ada Smith';
    const resources = '## Books\n- **Second Novel** by Ada Smith';
    vi.stubGlobal('fetch', async (url, { signal }) => {
      const params = new URL(url).searchParams;
      if ((params.get('title') ?? params.get('q') ?? params.get('query.bibliographic') ?? params.get('filter'))?.replace('title.search:', '').startsWith('Second Novel')) return answerEmpty(url);
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    });
    const missing = await verifyBibliography(research, resources);
    expect(missing.map((citation) => citation.title)).toEqual(['Second Novel']);
  }, 12_000);

  it('verifies more than 16 bibliography entries by default without silent truncation', async () => {
    const manyBooks = '## Books\n' + Array.from({ length: 20 }, (_, i) => `- **Book Number ${i + 1}** by Ada Smith`).join('\n');
    const seen = new Set();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const title = new URL(url).searchParams.get('title');
      seen.add(title);
      return Response.json({ docs: [{ title, author_name: ['Ada Smith'] }] });
    }));
    const checked = new Map();
    const missing = await verifyBibliography('', manyBooks, checked, { concurrency: 4, sleep: async () => {} });
    expect(missing).toEqual([]);
    expect(checked.size).toBe(20);
    expect(seen.has('Book Number 17')).toBe(true);
    expect(seen.has('Book Number 20')).toBe(true);
  });
});

describe('matching (#301)', () => {
  it('lets one side drop or extend a subtitle, not change it', () => {
    expect(titleMatches('The Physics of Glaciers', 'Physics of glaciers')).toBe(true);
    expect(titleMatches('Seven Sketches: An Invitation', 'Seven sketches')).toBe(true);
    expect(titleMatches('Surreal Numbers: Two Students', 'Surreal numbers: two students : a novelette')).toBe(true);
    expect(titleMatches('Optimal Transport: Old and New', 'Optimal Transport: Methods in Economics')).toBe(false);
    expect(titleMatches('Carving Leather', 'How to carve leather')).toBe(false);
  });

  const cite = { title: 'Honeybee Democracy', authors: ['Thomas D. Seeley'], year: 2010 };
  const record = { title: 'Honeybee democracy', authors: ['Thomas Seeley'], years: [2010, 2011], source: 'Open Library' };

  it('verifies on title, one author and any edition within a year', () => {
    expect(judge({ ...cite, year: 2012 }, [record])).toMatchObject({ verdict: 'verified' });
  });
  it('names the wrong field', () => {
    expect(judge({ ...cite, authors: ['Winston'] }, [record])).toMatchObject({ verdict: 'wrong-metadata', field: 'author' });
    expect(judge({ ...cite, year: 1995 }, [record])).toMatchObject({ verdict: 'wrong-metadata', field: 'year' });
  });
  it('reports an unknown title as not found', () => {
    expect(judge({ ...cite, title: 'The Ultimate Guide to Lead Came' }, [record])).toEqual({ verdict: 'not-found' });
  });
  it('does not call a record without authors or years a contradiction', () => {
    expect(judge(cite, [{ ...record, authors: [] }])).toMatchObject({ verdict: 'unchecked' });
    expect(judge(cite, [{ ...record, years: [] }])).toMatchObject({ verdict: 'unchecked' });
  });
});

describe('sources and client (#301)', () => {
  const dirs = [];
  afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
  const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-')); dirs.push(d); return d; };

  const reply = (status, body, headers = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  const empty = (url) => {
    if (url.includes('openlibrary')) return reply(200, { docs: [] });
    if (url.includes('crossref')) return reply(200, { message: { items: [] } });
    if (url.includes('semanticscholar')) return reply(404, { error: 'Title match not found' });
    if (url.includes('arxiv')) return reply(200, '<feed></feed>');
    return reply(200, { results: [] });
  };
  const stub = (answer = empty) => {
    const calls = [];
    return { calls, fetch: async (url, init) => { calls.push({ url, init }); return answer(url); } };
  };
  const client = (s, extra = {}) => createClient({ fetch: s.fetch, sleep: async () => {}, ...extra });
  const paper = { file: 'research.md', kind: 'paper', title: 'Prospect Theory', authors: ['Kahneman'], year: 1979, arxivId: null };

  it('parses each source', () => {
    const [ol] = SOURCES.openlibrary.parse(JSON.stringify({ docs: [{ title: 'A', subtitle: 'B', author_name: ['C'], first_publish_year: 1990, publish_year: [1995] }] }));
    expect(ol).toEqual({ title: 'A: B', authors: ['C'], years: [1990, 1995] });
    const [s2] = SOURCES.semanticscholar.parse(JSON.stringify({ data: [{ title: 'A', year: 2001, authors: [{ name: 'C' }] }] }));
    expect(s2).toEqual({ title: 'A', authors: ['C'], years: [2001] });
    const [oa] = SOURCES.openalex.parse(JSON.stringify({ results: [{ title: 'A', publication_year: 2002, authorships: [{ author: { display_name: 'C' } }] }] }));
    expect(oa).toEqual({ title: 'A', authors: ['C'], years: [2002] });
    const xml = '<feed><title>query</title><entry><title>A &amp;\n B</title><published>2016-12-30T00:00:00Z</published><author><name>C</name></author><arxiv:journal_ref>CUP, 2014</arxiv:journal_ref></entry></feed>';
    expect(SOURCES.arxiv.parse(xml)).toEqual([{ title: 'A & B', authors: ['C'], years: [2016, 2014] }]);
  });

  it('drops a leading article from an Open Library search', () => {
    const urls = SOURCES.openlibrary.urls({ title: 'The Encyclopedia of Braiding', authors: ['Bruce Grant'] });
    expect(urls[0]).toContain('title=Encyclopedia+of+Braiding&author=grant');
    expect(urls.join()).not.toMatch(/=The\+/);
  });

  it('asks Open Library first about a book, then the article indexes (#478), and by arXiv id first when there is one', () => {
    expect(chainFor({ file: 'resources.md', kind: 'book' })).toEqual(['openlibrary', 'crossref', 'openalex']);
    expect(chainFor({ ...paper, arxivId: '1612.09375' })[0]).toBe('arxiv');
    expect(SOURCES.arxiv.urls({ ...paper, arxivId: '1612.09375' })[0]).toContain('id_list=1612.09375');
  });

  it('sends the audit User-Agent and no other header', async () => {
    const s = stub();
    await checkCitation(paper, client(s));
    expect(USER_AGENT).toBe('OpenTutor content audit');
    for (const { url, init } of s.calls) {
      expect(init.headers).toEqual({ 'User-Agent': USER_AGENT });
      expect(url).not.toMatch(/mailto|email|api_key/);
    }
  });

  it('is not found only when every index answered', async () => {
    const s = stub();
    expect(await checkCitation(paper, client(s))).toMatchObject({ verdict: 'not-found' });
    expect(new Set(s.calls.map((c) => new URL(c.url).host)).size).toBe(5);
  });

  it.each([
    '<entry><title>Error</title><summary>Search service unavailable</summary></entry>',
    '<entry><summary>No title</summary></entry>',
    '<entry><title>Incomplete entry</title>',
  ])('treats an invalid arXiv entry as a failed lookup (%s)', async (entry) => {
    const s = stub((url) => url.includes('arxiv') ? reply(200, `<feed>${entry}</feed>`) : empty(url));
    expect(await checkCitation(paper, client(s, { retries: 0 }))).toMatchObject({ verdict: 'unchecked' });
  });

  it('stops at the first full match', async () => {
    const s = stub(() => reply(200, { data: [{ title: 'Prospect theory', year: 1979, authors: [{ name: 'D. Kahneman' }] }] }));
    expect(await checkCitation(paper, client(s))).toMatchObject({ verdict: 'verified', source: 'Semantic Scholar' });
    expect(s.calls).toHaveLength(1);
  });

  it('is unchecked when an index failed, and does not cache the failure', async () => {
    const dir = tmp();
    const s = stub((url) => (url.includes('openalex') ? reply(503, 'down') : empty(url)));
    const result = await checkCitation(paper, client(s, { cacheDir: dir, retries: 1 }));
    expect(result).toMatchObject({ verdict: 'unchecked', errors: ['OpenAlex: HTTP 503'] });
    expect(fs.readdirSync(dir).some((f) => f.startsWith('openalex'))).toBe(false);
  });

  it('does not cache or trust a 200 it cannot read', async () => {
    const dir = tmp();
    const s = stub(() => reply(200, 'Rate exceeded.'));
    await expect(client(s, { cacheDir: dir, retries: 0 }).records('arxiv', 'https://export.arxiv.org/x')).rejects.toThrow('not an arXiv feed');
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('treats a malformed Semantic Scholar success as unknown (#301)', async () => {
    const s = stub((url) => (url.includes('semanticscholar') ? reply(200, { message: 'Rate exceeded' }) : empty(url)));
    expect(await checkCitation(paper, client(s, { retries: 0 }))).toMatchObject({ verdict: 'unchecked' });
  });

  it('treats a malformed Open Library record as unknown (#301)', async () => {
    const book = { ...paper, file: 'resources.md', kind: 'book' };
    const s = stub(() => reply(200, { docs: [{ title: book.title, author_name: { name: 'Kahneman' } }] }));
    expect(await checkCitation(book, client(s, { retries: 0 }))).toMatchObject({ verdict: 'unchecked' });
  });

  it('answers from the cache, offline too', async () => {
    const dir = tmp();
    await checkCitation(paper, client(stub(), { cacheDir: dir }));
    const s = stub();
    expect(await checkCitation(paper, client(s, { cacheDir: dir, offline: true }))).toMatchObject({ verdict: 'not-found' });
    expect(s.calls).toEqual([]);
  });

  it('retries a 429 after the time asked for', async () => {
    const waits = [];
    let n = 0;
    const s = stub(() => (n++ ? reply(200, { docs: [] }) : reply(429, '', { 'retry-after': '7' })));
    const c = createClient({ fetch: s.fetch, sleep: async (ms) => { waits.push(ms); }, now: () => 0 });
    await expect(c.records('openlibrary', 'https://openlibrary.org/a')).resolves.toEqual([]);
    expect(waits).toContain(7000);
  });

  it('spaces requests to one service', async () => {
    const waits = [];
    const c = createClient({ fetch: stub().fetch, sleep: async (ms) => { waits.push(ms); }, now: () => 1000 });
    await c.records('openlibrary', 'https://openlibrary.org/a');
    await c.records('openlibrary', 'https://openlibrary.org/b');
    expect(waits).toEqual([SOURCES.openlibrary.interval]);
  });

  it('leaves alone a service that says to come back much later', async () => {
    const s = stub(() => reply(429, 'budget', { 'retry-after': '28000' }));
    const c = client(s);
    await expect(c.records('openalex', 'https://api.openalex.org/a')).rejects.toThrow('HTTP 429');
    await expect(c.records('openalex', 'https://api.openalex.org/b')).rejects.toThrow('unavailable for this run');
    expect(s.calls).toHaveLength(1);
  });
});

describe('report (#301)', () => {
  const row = (verdict, extra = {}) => ({ slug: 'tea', group: 'crafts', build: 'bulk', file: 'research.md', line: 3, title: 'A | B', authors: [], year: null, verdict, ...extra });
  const results = [row('verified'), row('not-found'), row('wrong-metadata', { field: 'year', found: 'A, 1990' }), row('unchecked', { errors: ['OpenAlex: HTTP 429'] })];

  it('takes rates over what was checked', () => {
    expect(tally(results)).toMatchObject({ total: 4, checked: 3, missing: 1, wrong: 1, unchecked: 1 });
    const md = renderReport(results, [{ slug: 'tea', group: 'crafts', build: 'bulk' }]);
    expect(md).toContain('| crafts | 4 | 3 | 1 | 1 (33%) | 1 (33%) | 67% |');
    expect(md).toContain('| tea/research.md:3 | A \\| B | wrong year |');
  });

  it('replaces only the generated part of a report', () => {
    const first = mergeReport('# Notes\n', 'old');
    const second = mergeReport(`${first}\nHand-written after.\n`, 'new');
    expect(second).toContain('# Notes');
    expect(second).toContain('Hand-written after.');
    expect(second).toContain('new');
    expect(second).not.toContain('old');
  });
});

describe('author surnames (#402 review)', () => {
  const record = (authors) => [{ title: 'The Principles of Psychology', authors, years: [1890], source: 'openlibrary' }];
  const citation = { title: 'The Principles of Psychology', authors: ['William James'], year: 1890 };
  it('does not match a claimed surname against another author\'s given name', () => {
    expect(judge(citation, record(['James Smith'])).verdict).not.toBe('verified');
  });
  it('matches the same surname, in either name order', () => {
    expect(judge(citation, record(['William James'])).verdict).toBe('verified');
    expect(judge(citation, record(['James, William'])).verdict).toBe('verified');
  });
});

// #478: a journal article formatted as a quoted title + "Journal Vol, pages" was checked as a book.
describe('journal articles in resources (#478)', () => {
  const GOTT = '## Books\n\n- **Gott, J. R. (1993). "Implications of the Copernican principle for our future prospects." Nature 363, 315-319**\n';
  const FAKE = '## Books\n\n- **Zorblatt, Q. (1993). "Quantum marmalade theorems for sentient teapots." Nature 363, 315-319**\n';
  const crossref = (title, family, year) => Response.json({ message: { items: [{ title: [title], author: [{ given: 'J. R.', family }], issued: { 'date-parts': [[year]] } }] } });
  const empty = (url) => url.includes('openlibrary') ? Response.json({ docs: [] })
    : url.includes('crossref') ? Response.json({ message: { items: [] } })
    : url.includes('openalex') ? Response.json({ results: [] })
    : url.includes('arxiv.org') ? new Response('<feed></feed>')
    : new Response('{"error":"Title match not found"}', { status: 404 });
  const run = (md, answer, file = 'resources.md') => {
    const urls = [];
    const fetch = async (url) => { urls.push(url); return answer(url); };
    const [c] = parseCitations(md, file);
    return { c, urls, check: () => checkCitation(c, createClient({ fetch, sleep: async () => {}, retries: 0 })) };
  };

  it('cleans the title and treats the entry as an article', () => {
    const [c] = parseCitations(GOTT, 'resources.md');
    expect(c).toMatchObject({ kind: 'paper', article: true, title: 'Implications of the Copernican principle for our future prospects', year: 1993 });
    expect(chainFor(c)[0]).toBe('crossref');
    expect(bibliography('', GOTT)).toHaveLength(1);
  });

  it('reads a DOI as an article', () => {
    const [c] = parseCitations('## Books\n\n- Gott, J. R. (1993). "Implications of the Copernican principle for our future prospects." *Nature* 363, 315-319. doi:10.1038/363315a0\n', 'resources.md');
    expect(c).toMatchObject({ article: true, doi: '10.1038/363315a0' });
  });

  it('verifies the Gott paper against Crossref', async () => {
    const { check, urls } = run(GOTT, (url) => url.includes('crossref') ? crossref('Implications of the Copernican principle for our future prospects', 'Gott', 1993) : empty(url));
    expect((await check()).verdict).toBe('verified');
    expect(urls[0]).toContain('api.crossref.org');
  });

  it('a book not in Open Library passes when an article index has it', async () => {
    const { check } = run('## Books\n\n- **Gott, J. R. (1993). Some Odd Monograph Title Here**\n', (url) => url.includes('crossref') ? crossref('Some Odd Monograph Title Here', 'Gott', 1993) : empty(url));
    expect((await check()).verdict).toBe('verified');
  });

  it('still fails a genuinely invented citation', async () => {
    const { c, check } = run(FAKE, empty);
    expect(c.article).toBe(true);
    expect((await check()).verdict).toBe('not-found');
  });
  it('keeps the arXiv lookup for an article that also carries a DOI', async () => {
    const md = '## Papers\n\n- **Kingma, D. P. & Ba, J. (2014). "Adam: A Method for Stochastic Optimization."** arxiv:1412.6980 doi:10.48550/arXiv.1412.6980\n';
    const { c, check } = run(md, (url) => url.includes('arxiv.org') ? new Response('<feed><entry><title>Adam: A Method for Stochastic Optimization</title><published>2014-12-22T00:00:00Z</published><author><name>Diederik P. Kingma</name></author><author><name>Jimmy Ba</name></author></entry></feed>') : empty(url), 'research.md');
    expect(chainFor(c)[0]).toBe('arxiv');
    expect((await check()).verdict).toBe('verified');
  });

  it('keeps the arXiv title search for a DOI-only article with no arXiv id', async () => {
    const md = '## Papers\n\n- "Adam: A Method for Stochastic Optimization" by Diederik Kingma and Jimmy Ba (2014). doi:10.48550/arXiv.1412.6980\n';
    const { c, check } = run(md, (url) => url.includes('arxiv.org') ? new Response('<feed><entry><title>Adam: A Method for Stochastic Optimization</title><published>2014-12-22T00:00:00Z</published><author><name>Diederik P. Kingma</name></author><author><name>Jimmy Ba</name></author></entry></feed>') : empty(url), 'research.md');
    expect(c.article).toBe(true);
    expect(c.arxivId).toBeNull();
    expect(chainFor(c)).toContain('arxiv');
    expect((await check()).verdict).toBe('verified');
  });

  it('extracts a DOI without Markdown delimiters and with balanced parentheses', () => {
    const doi = (line) => parseCitations(`## Books\n\n${line}\n`, 'resources.md')[0]?.doi;
    expect(doi('- **Corballis, M.C. (2014)** — "Left Brain, Right Brain" — *PLOS Biology*. [https://journals.plos.org/plosbiology/article?id=10.1371/journal.pbio.1001767](https://journals.plos.org/plosbiology/article?id=10.1371/journal.pbio.1001767)')).toBe('10.1371/journal.pbio.1001767');
    expect(doi('- **Smith, A. (1981). "Some Title Here." Brain 3, 1-9** doi:10.1016/0031-9201(81)90046-7.')).toBe('10.1016/0031-9201(81)90046-7');
    expect(doi('- **Smith, A. (1981). "Some Title Here." Brain 3, 1-9** (doi:10.1038/363315a0)')).toBe('10.1038/363315a0');
  });

  it('re-checks a confirmed miss when only the DOI is corrected', async () => {
    const md = (doi) => `## Books\n\n- **Smith, A. (2000). "A Long Testing Title." Nature 3, 1-9** doi:${doi}\n`;
    const good = (url) => url.includes('crossref') && url.includes('10.1234%2Fright')
      ? crossref('A Long Testing Title', 'Smith', 2000) : empty(url);
    vi.stubGlobal('fetch', async (url) => good(url));
    const checked = new Map();
    expect(await verifyBibliography('', md('10.1234/wrong'), checked)).toHaveLength(1);
    expect(await verifyBibliography('', md('10.1234/right'), checked)).toEqual([]);
    vi.unstubAllGlobals();
  });
});
