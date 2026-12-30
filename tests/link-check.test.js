import { describe, it, expect, vi } from 'vitest';
import { plan, check, extractUrls } from '../lib/core/link-check.js';
import { verifyUrls } from '../lib/core/research.js';

// #293: only evidence of absence removes a link; a blocked or slow site is kept.

const answer = (status, body = '') => async () => ({ ok: status < 400, status, text: async () => body });
const throws = (code) => async () => { throw Object.assign(new Error('x'), { cause: { code } }); };

describe('verify-links', () => {
  it('does not use an HTTP page verdict to remove a Git clone URL', async () => {
    expect(await check('https://github.com/google/or-tools.git', answer(404))).toMatchObject({ status: 'unknown' });
  });
  it('rejects a YouTube slug where an 11-character id belongs, with no network', async () => {
    const never = async () => { throw new Error('fetched'); };
    expect(await check('https://www.youtube.com/watch?v=pantheon-construction', never)).toMatchObject({ status: 'dead' });
    expect(plan('https://youtu.be/dQw4w9WgXcQ').url).toContain('oembed');
  });

  it('checks a playlist-only watch URL over HTTP instead of calling it dead (#331)', async () => {
    const url = 'https://www.youtube.com/watch?list=PLUl4u3cNGP629n_3fX7HmKKgin_rqGzbx';
    expect(plan(url)).toMatchObject({ kind: 'get', url });
    expect(await check(url, answer(200))).toMatchObject({ status: 'ok' });
    // A watch URL with neither a video nor a playlist is still not a video.
    expect(plan('https://www.youtube.com/watch').kind).toBe('dead');
  });

  it('routes DOIs to the handle system and arXiv to its API', () => {
    // The handle system, not Crossref: a Zenodo or arXiv DOI is DataCite's and Crossref answers 404 for it.
    expect(plan('https://doi.org/10.5281/zenodo.1234').url).toBe('https://doi.org/api/handles/10.5281/zenodo.1234');
    expect(plan('https://arxiv.org/pdf/1706.03762.pdf').url).toContain('id_list=1706.03762');
  });

  it('keeps transient and access failures unknown so the audit retries them', async () => {
    for (const status of [401, 403, 429, 500, 503]) {
      expect(await check('https://example.org/a', answer(status))).toEqual({ status: 'unknown', reason: status });
    }
    expect(await check('https://example.org/a', answer(200))).toEqual({ status: 'ok' });
  });

  it.each([[200, 'ok'], [404, 'dead'], [429, 'unknown']])('waits for body cancellation before returning the HTTP %i verdict', async (status, verdict) => {
    let finishCancel;
    const cancellation = new Promise((resolve) => { finishCancel = resolve; });
    let signalCancel;
    const cancelStarted = new Promise((resolve) => { signalCancel = resolve; });
    const body = new ReadableStream({ cancel() { signalCancel('cancelled'); return cancellation; } });
    const result = check('https://example.org/stream', async () => new Response(body, { status }));
    try {
      expect(await Promise.race([cancelStarted, result])).toBe('cancelled');
      await new Promise(setImmediate);
      expect(await Promise.race([result, Promise.resolve('pending')])).toBe('pending');
    } finally {
      finishCancel();
    }
    expect(await result).toMatchObject({ status: verdict });
  });

  it('calls a link dead on 404/410 or an unresolvable host, and nothing else', async () => {
    expect((await check('https://example.org/a', answer(404))).status).toBe('dead');
    expect((await check('https://example.org/a', answer(410))).status).toBe('dead');
    expect((await check('https://example.org/a', throws('ENOTFOUND'))).status).toBe('dead');
    for (const f of [answer(200), answer(403), answer(429), answer(500), throws('ETIMEDOUT')]) {
      expect((await check('https://example.org/a', f)).status).not.toBe('dead');
    }
  });

  it('treats an arXiv API error entry as a missing paper', async () => {
    expect((await check('https://arxiv.org/abs/0000.00000', answer(200, '<entry><title>Error</title></entry>'))).status).toBe('dead');
    expect((await check('https://arxiv.org/abs/1706.03762', answer(200, '<entry><title>Attention</title></entry>'))).status).toBe('ok');
  });
});

it.each([403, 405])('uses HEAD then a ranged GET on HTTP %i, with manual redirects (#312)', async (refusal) => {
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: refusal }))
    .mockResolvedValueOnce(new Response(null, { status: 206 }));
  expect(await check('https://ocw.mit.edu/knots', request, { headFirst: true, redirect: 'manual' })).toEqual({ status: 'ok' });
  expect(request.mock.calls.map(([, options]) => [options.method, options.redirect, options.headers.Range]))
    .toEqual([['HEAD', 'manual', undefined], ['GET', 'manual', 'bytes=0-1023']]);
});

it('keeps non-public resource origins unknown without sending a request (#312)', async () => {
  const urls = ['http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'https://localhost/'];
  const fetchMock = vi.fn(answer(404));
  vi.stubGlobal('fetch', fetchMock);
  try {
    expect(await verifyUrls(urls)).toEqual(urls.map((url) => ({ url, ok: true, status: 'Error' })));
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('bounds the verification batch and returns completed results when the budget expires (#312)', async () => {
  let active = 0;
  let peak = 0;
  const checkUrl = vi.fn(async (url, signal) => {
    expect(signal).toBeInstanceOf(AbortSignal);
    peak = Math.max(peak, ++active);
    if (url.endsWith('/slow')) return new Promise(() => {});
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    return url.endsWith('/dead') ? { status: 'dead', reason: 404 } : { status: 'ok' };
  });
  const urls = ['dead', 'slow', ...Array.from({ length: 40 }, (_, i) => i)].map((path) => `https://ocw.mit.edu/${path}`);
  vi.stubGlobal('fetch', vi.fn(answer(200)));
  vi.useFakeTimers();
  try {
    const complete = verifyUrls([...urls.slice(2), urls[2]], { checkUrl });
    await vi.advanceTimersByTimeAsync(50);
    expect(await complete).toHaveLength(32);
    expect(peak).toBe(8);
    const partial = verifyUrls(urls.slice(0, 2), { checkUrl, timeoutMs: 50 });
    await vi.advanceTimersByTimeAsync(50);
    expect(await partial).toEqual([{ url: urls[0], ok: false, status: 404 }]);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

// #293: the shipped form "(Weather and Climate Blog: https://x/)" was read with the ")" attached,
// answered 404, and the audit would have removed a live link.
it.each([
  ['(Weather and Climate Blog: https://cliffmass.blogspot.com/) — forecasts', 'https://cliffmass.blogspot.com/'],
  ['(see https://example.org/notes.pdf).', 'https://example.org/notes.pdf'],
  ['(free: https://en.wikipedia.org/wiki/Parsing_(linguistics)) text', 'https://en.wikipedia.org/wiki/Parsing_(linguistics)'],
  ['(Smith (2001), https://example.org/a), then more', 'https://example.org/a'],
  // A Markdown link inside parentheses: two wrappers to leave out.
  ['- **LaValle** ([link](https://lavalle.pl/planning/node130.html))', 'https://lavalle.pl/planning/node130.html'],
])('leaves out the parenthesis that closes the surrounding prose (%s)', (text, url) => {
  expect(extractUrls(text)).toEqual([url]);
});

it('keeps a trailing parenthesis that no prose opened', () => {
  expect(extractUrls('See https://example.org/odd) here')).toEqual(['https://example.org/odd)']);
  expect(extractUrls('(a) see https://example.org/odd)')).toEqual(['https://example.org/odd)']);
});

// An explicit destination keeps its punctuation: "/manual!" can be live where "/manual" is not.
it.each([
  ['- [Manual](https://example.test/manual!)', 'https://example.test/manual!'],
  ['- [Manual](https://example.test/manual.).', 'https://example.test/manual.'],
  ['([Manual](https://example.test/manual?)) text', 'https://example.test/manual?'],
  ['(https://example.test/manual;)', 'https://example.test/manual;'],
])('removes only the delimiters around a wrapped destination (%s)', (text, url) => {
  expect(extractUrls(text)).toEqual([url]);
});

// Angle brackets delimit the destination, so every ")" and punctuation mark inside them is the URL's.
it.each([
  ['- [Odd](<https://example.test/odd)>)', 'https://example.test/odd)'],
  ['([Odd](<https://example.test/odd).> "Title")) text', 'https://example.test/odd).'],
  ['(see <https://example.test/odd)>)', 'https://example.test/odd)'],
])('keeps an angle-bracket destination whole (%s)', (text, url) => {
  expect(extractUrls(text)).toEqual([url]);
});

it('still trims prose delimiters when an angle bracket is never closed', () => {
  expect(extractUrls('(a <https://example.org/a) b')).toEqual(['https://example.org/a']);
});

// #683: URLs containing apostrophes, SICI DOI `<...>` segments, or sitting inside bold spans
// must be extracted whole without swallowing closing Markdown emphasis delimiters.
it.each([
  [
    "- 📄 [Hund's Rule \\(LibreTexts\\)](https://chem.libretexts.org/02%3A_Atomic_Structure/2.36%3A_Hund's_Rule) — notes",
    "https://chem.libretexts.org/02%3A_Atomic_Structure/2.36%3A_Hund's_Rule",
  ],
  [
    "Source: https://en.wikipedia.org/wiki/Goodhart's_law",
    "https://en.wikipedia.org/wiki/Goodhart's_law",
  ],
  [
    "- https://www.researchgate.net/publication/318041820_'Narrative_Discourse'_Theory",
    "https://www.researchgate.net/publication/318041820_'Narrative_Discourse'_Theory",
  ],
  [
    "See 'https://example.org/a'.",
    'https://example.org/a',
  ],
  [
    "- 'See https://example.org/a'.",
    'https://example.org/a',
  ],
  [
    "<img src='https://example.org/a'/>",
    'https://example.org/a',
  ],
  [
    "- [Guide](https://example.org/a)'s introduction",
    'https://example.org/a',
  ],
  [
    '- [A ) symbol](https://example.org/a)',
    'https://example.org/a',
  ],
  [
    '1) [Guide](https://example.org/a)',
    'https://example.org/a',
  ],
  [
    "- [Wiki](https://en.wikipedia.org/wiki/Parsing_(linguistics))'s overview",
    'https://en.wikipedia.org/wiki/Parsing_(linguistics)',
  ],
  [
    "(see https://example.org/a)'s notes",
    'https://example.org/a',
  ],
  [
    "('[Guide](https://example.org/a)')",
    'https://example.org/a',
  ],
])('keeps apostrophes inside URLs while respecting enclosing quote and paren boundaries (%s)', (text, url) => {
  expect(extractUrls(text)).toEqual([url]);
});

it('keeps SICI DOI angle-bracket segments whole without swallowing HTML/XML tags or backtracking (#683)', () => {
  const sici = 'https://doi.org/10.1002/(SICI)1234-981X(199707)5:3<305::AID-EURO184>3.0.CO;2-4';
  const letterSici = 'https://doi.org/10.1002/(SICI)1234-981X(199707)5:3<L305::AID-EURO184>3.0.CO;2-4';
  const singleColonSici = 'https://doi.org/10.1002/(SICI)1234-981X(199707)5:3<305:TITLE>2.0.CO;2-X';
  expect(extractUrls(sici)).toEqual([sici]);
  expect(extractUrls(letterSici)).toEqual([letterSici]);
  expect(extractUrls(singleColonSici)).toEqual([singleColonSici]);
  expect(extractUrls(`- **Strathern (1997)** — notes. ${sici}`)).toEqual([sici]);
  expect(plan(sici).url).toBe('https://doi.org/api/handles/10.1002/(SICI)1234-981X(199707)5:3%3C305::AID-EURO184%3E3.0.CO;2-4');
  // HTML/XML tags (including numbered headings and digit-containing namespaces) terminate the URL.
  expect(extractUrls('<p>https://doi.org/10.1002/abc</p>')).toEqual(['https://doi.org/10.1002/abc']);
  expect(extractUrls('https://doi.org/10.1002/abc<br>next')).toEqual(['https://doi.org/10.1002/abc']);
  expect(extractUrls('https://doi.org/10.1000/182<h2>References</h2>')).toEqual(['https://doi.org/10.1000/182']);
  expect(extractUrls('https://doi.org/10.1000/182<svg:path>next')).toEqual(['https://doi.org/10.1000/182']);
  expect(extractUrls('- https://doi.org/10.1000/182<ns0:note>text</ns0:note>')).toEqual(['https://doi.org/10.1000/182']);
  expect(extractUrls('- https://doi.org/10.1000/(SICI)182<ns0:note>text</ns0:note>')).toEqual(['https://doi.org/10.1000/(SICI)182']);
  // Unterminated `<` with many digits/colons must run in linear time.
  const start = performance.now();
  expect(extractUrls(`See https://doi.org/10.1000/a<${'1'.repeat(20000)}`)).toEqual(['https://doi.org/10.1000/a']);
  expect(extractUrls(`See https://doi.org/10.1000/a<${'1:'.repeat(10000)}`)).toEqual(['https://doi.org/10.1000/a']);
  expect(extractUrls(`See https://doi.org/10.1000/(SICI)a<${'1:'.repeat(10000)}`)).toEqual(['https://doi.org/10.1000/(SICI)a']);
  expect(performance.now() - start).toBeLessThan(200);
});

it.each([
  [
    '- **Stanford Encyclopedia of Philosophy, "Prisoner\'s Dilemma", https://plato.stanford.edu/entries/prisoner-dilemma/** — game theory',
    'https://plato.stanford.edu/entries/prisoner-dilemma/',
  ],
  [
    '- **Petigura et al. 2013, https://doi.org/10.1073/pnas.1319909110** — planets.',
    'https://doi.org/10.1073/pnas.1319909110',
  ],
  [
    '- **See [Guide](https://example.test/guide?filter=*)** — notes.',
    'https://example.test/guide?filter=*',
  ],
  [
    '- (See **https://example.test/a**).',
    'https://example.test/a',
  ],
  [
    '- **https://example.test/a**',
    'https://example.test/a',
  ],
  [
    '- _https://example.test/a_',
    'https://example.test/a',
  ],
  [
    '- **([Manual](https://example.test/manual?))**',
    'https://example.test/manual?',
  ],
  [
    '* https://example.test/search?q=*',
    'https://example.test/search?q=*',
  ],
  [
    '- foo_bar https://example.test/a_b_',
    'https://example.test/a_b_',
  ],
  [
    '- café_bar https://example.org/a_',
    'https://example.org/a_',
  ],
  [
    '- A*; https://example.org/search?q=*',
    'https://example.org/search?q=*',
  ],
  [
    '- `*` https://example.org/search?q=*',
    'https://example.org/search?q=*',
  ],
  [
    '| *col | https://example.org/search?q=* |',
    'https://example.org/search?q=*',
  ],
])('strips only unclosed Markdown emphasis around URLs (%s)', (text, url) => {
  expect(extractUrls(text)).toEqual([url]);
});

