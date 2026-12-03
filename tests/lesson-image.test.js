import { afterEach, expect, it, vi } from 'vitest';
import { lessonTurn } from '../lib/core/lesson-turn.js';

const file = 'File:Lorenz attractor yb.svg';
const url = 'https://upload.wikimedia.org/wikipedia/commons/5/5b/Lorenz_attractor_yb.svg';
const fileUrl = 'https://commons.wikimedia.org/wiki/File:Lorenz_attractor_yb.svg';
const licenseUrl = 'https://creativecommons.org/licenses/by-sa/3.0/';
const caption = 'Compare the <paths> & starting points';
const diagnostic = 'What makes a system unpredictable?';
const explainer = {
  paragraph: 'Small changes in initial conditions can produce very different paths.',
  keyPoints: ['Initial points are close.', 'Their paths separate.', 'The divergence can be large.'],
};
const metadata = {
  Artist: { value: '<a href="/wiki/User:Wikimol">Wikimol</a> &amp; Dschwen' },
  LicenseShortName: { value: 'CC BY-SA 3.0' },
  LicenseUrl: { value: licenseUrl },
};
const attribution = { artist: 'Wikimol & Dschwen', license: 'CC BY-SA 3.0', licenseUrl, fileUrl };
const expected = { kind: 'image', url, caption, attribution };

function setup(visual, withExplainer = false) {
  let active;
  const generate = vi.fn()
    .mockResolvedValueOnce({ text: JSON.stringify({ diagnostic, visual, ...(withExplainer && { explainer }) }) })
    .mockResolvedValue({ text: '<assessment>{"score":0.8}</assessment>Consider the different paths.' });
  const ctx = {
    state: {
      readKV: (key) => key === 'web_lesson:chaos' ? structuredClone(active) : null,
      compareAndSetLesson: (_key, version, next) => {
        if (active?.turnVersion !== version) return false;
        active = next;
        return true;
      },
      getNextLesson: () => ({ lesson: 1, title: 'Chaos' }),
      readCurriculum: () => null,
      readDomainFile: () => null,
      readUser: () => '',
    },
    skills: new Map(),
    getAdapter: () => ({ generate }),
  };
  return {
    turn: (payload) => lessonTurn(ctx, { topicSlug: 'chaos', ...payload }),
    saved: () => active,
    generate,
  };
}

function pages(page) {
  return Response.json({ query: { pages: [page] } });
}

function commons(overrides = {}) {
  return pages({ title: file, imageinfo: [{ url, mime: 'image/svg+xml', descriptionurl: fileUrl, extmetadata: metadata, ...overrides }] });
}

afterEach(() => vi.unstubAllGlobals());

it('resolves an article lead image for the concept card and resumes with the saved visual (#285)', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(pages({ pageimage: file.slice(5), original: { source: url } }))
    .mockResolvedValueOnce(commons());
  vi.stubGlobal('fetch', fetch);
  const { turn, saved, generate } = setup({ kind: 'image', article: 'Lorenz_system', caption }, true);
  const opened = await turn();
  expect(opened.body.visual).toBeUndefined();
  expect(saved().visual).toEqual(expected);
  expect(saved().plan.visual).toBeUndefined();
  expect((await turn({ answer: 'Starting points' })).body).toMatchObject({ visual: expected, explainer });
  expect((await turn()).body).toMatchObject({ visual: expected, explainer, resumed: true });
  expect(generate.mock.calls[0][0]).toContain('"kind":"image"');
  expect(fetch).toHaveBeenCalledTimes(2);
  const [article, image] = fetch.mock.calls.map(([input, options]) => {
    expect(options).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) });
    return new URL(input);
  });
  expect(article.origin + article.pathname).toBe('https://en.wikipedia.org/w/api.php');
  expect(article.searchParams.get('titles')).toBe('Lorenz_system');
  expect(image.origin + image.pathname).toBe('https://commons.wikimedia.org/w/api.php');
  expect(image.searchParams.get('titles')).toBe(file);
  expect(image.searchParams.get('iiprop')).toContain('extmetadata');
});

it('resolves a named Commons file for the opener and ignores a model-supplied URL and attribution (#285)', async () => {
  const thumbPath = '/wikipedia/commons/thumb/5/5b/Lorenz_attractor_yb.svg/960px-Lorenz_attractor_yb.svg.png';
  const fetch = vi.fn().mockResolvedValue(commons({
    thumburl: 'https://thumb.wikimedia.org' + thumbPath + '?utm_source=commons.wikimedia.org',
  }));
  vi.stubGlobal('fetch', fetch);
  const { turn } = setup({ kind: 'image', file, caption, url: 'https://example.test/image.png', attribution: { artist: 'Fake' } });
  const visual = { ...expected, url: 'https://upload.wikimedia.org' + thumbPath };
  expect((await turn()).body.visual).toEqual(visual);
  expect((await turn()).body.visual).toEqual(visual);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['an off-host image', () => commons({ url: 'https://upload.wikimedia.org.example.test/image.png' })],
  ['a missing licence', () => commons({ extmetadata: { Artist: metadata.Artist } })],
  ['a rejected lookup', () => { throw new Error('upstream down'); }],
  ['an HTTP failure', () => new Response(null, { status: 503 })],
  ['invalid JSON', () => new Response('invalid JSON')],
])('keeps the lesson running without a visual after %s (#285)', async (_name, resolve) => {
  const fetch = vi.fn(async () => resolve());
  vi.stubGlobal('fetch', fetch);
  const { turn, saved } = setup({ kind: 'image', file, caption });
  const { status, body } = await turn();
  expect(status).toBe(200);
  expect(body.reply).toContain(diagnostic);
  expect(body.visual).toBeUndefined();
  expect(saved().visual).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('drops a planner selection that supplies only a URL (#285)', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const { turn } = setup({ kind: 'image', url, caption });
  expect((await turn()).body.visual).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});
