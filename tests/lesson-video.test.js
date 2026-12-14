import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lessonTurn } from '../lib/core/lesson-turn.js';

const watch = 'https://www.youtube.com/watch?v=aircAruvnKk&t=1m2s';
const short = 'https://youtu.be/aircAruvnKk?t=62';
const other = 'https://youtu.be/dQw4w9WgXcQ';
const whole = 'https://www.youtube.com/watch?v=aircAruvnKk';
const diagnostic = 'Why alpha?';
const caption = 'See alpha';

function lesson(resources, visual) {
  let active;
  const generate = vi.fn(async () => ({ text: JSON.stringify({ diagnostic, visual }) }));
  const ctx = {
    state: {
      readKV: () => active,
      compareAndSetLesson: (_key, version, next) => {
        if (active?.turnVersion !== version) return false;
        active = next;
        return true;
      },
      getNextLesson: () => ({ lesson: 1, title: 'Alpha', resources }),
      readCurriculum: () => null,
      readDomainFile: () => null,
      readUser: () => '',
    },
    skills: new Map(),
    getAdapter: () => ({ generate }),
  };
  return { turn: () => lessonTurn(ctx, { topicSlug: 'alpha' }), generate };
}

afterEach(() => vi.unstubAllGlobals());

it('checks a curated watch URL, preserves its start time, and resumes without rechecking (#286)', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  const { turn, generate } = lesson([watch], { kind: 'video', url: watch, caption });
  const expected = { kind: 'video', id: 'aircAruvnKk', start: 62, caption };
  expect((await turn()).body).toMatchObject({ visual: expected, done: false });
  expect((await turn()).body).toMatchObject({ visual: expected, resumed: true });
  const prompt = generate.mock.calls[0][0];
  expect(prompt).toContain(watch.replace('&', '&amp;'));
  expect(prompt).toContain('"kind":"video"');
  expect(fetch).toHaveBeenCalledTimes(1);
  const url = new URL(fetch.mock.calls[0][0]);
  expect(url.origin + url.pathname).toBe('https://www.youtube.com/oembed');
  expect(url.searchParams.get('url')).toBe(whole);
  expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
});

it.each([
  [short, 62], [whole, undefined], [whole + '&t=bogus', undefined], [whole + '#t=1h2s', 3602], [whole + '&t=0s', 0],
])('parses %s with start %s and ignores a planner-supplied timestamp (#286)', async (url, start) => {
  vi.stubGlobal('fetch', async () => new Response());
  const { turn } = lesson([url], { kind: 'video', url, caption, start: 317 });
  const { body } = await turn();
  expect(body.visual).toEqual({ kind: 'video', id: 'aircAruvnKk', caption, ...(start !== undefined && { start }) });
});

it.each([
  ['unlisted', other],
  ['altered timestamp', whole + '&t=31'],
  ['curated lookalike', 'https://www.youtube.com.evil.test/watch?v=aircAruvnKk'],
  ['curated playlist', 'https://www.youtube.com/playlist?list=WL'],
  ['curated embed URL', 'https://www.youtube.com/embed/aircAruvnKk'],
  ['curated Shorts URL', 'https://www.youtube.com/shorts/aircAruvnKk'],
  ['curated credential URL', 'https://ignore@www.youtube.com/watch?v=aircAruvnKk'],
  ['invalid ID', 'https://youtu.be/too-short'],
])('drops a %s URL before contacting YouTube (#286)', async (name, url) => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const resources = name === 'unlisted' || name === 'altered timestamp' ? [whole] : [url];
  const { turn } = lesson(resources, { kind: 'video', url, caption });
  expect(await turn()).toMatchObject({ status: 200, body: { reply: expect.stringContaining(diagnostic) } });
  expect((await turn()).body.visual).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it('skips a gone video and caches the negative result across lessons (#286)', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  for (const url of [other, other + '?t=54s']) {
    const { turn } = lesson([url], { kind: 'video', url, caption });
    const { status, body } = await turn();
    expect(status).toBe(200);
    expect(body.reply).toContain(diagnostic);
    expect(body.visual).toBeUndefined();
  }
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('continues when oEmbed is unreachable and retries on the next lesson (#286)', async () => {
  const url = 'https://youtu.be/9bZkp7q19f0';
  const fetch = vi.fn().mockRejectedValueOnce(new Error('network unavailable')).mockResolvedValueOnce(new Response());
  vi.stubGlobal('fetch', fetch);
  const selection = { kind: 'video', url, caption };
  const { status, body } = await lesson([url], selection).turn();
  expect(status).toBe(200);
  expect(body.reply).toContain(diagnostic);
  expect(body.visual).toBeUndefined();
  expect((await lesson([url], selection).turn()).body.visual).toMatchObject({ id: '9bZkp7q19f0' });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('audits fixture domains with stubbed fetch and reports dead and unchecked URLs (#286)', async () => {
  const { auditVideos } = await import('../scripts/audit-videos.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-video-audit-'));
  try {
    const unavailable = 'https://www.youtube.com/shorts/9bZkp7q19f0';
    for (const [slug, resources] of [['alpha', [watch, other, 'https://example.test/read']], ['beta', [short, other, other, unavailable]]]) {
      fs.mkdirSync(path.join(root, slug));
      fs.writeFileSync(path.join(root, slug, 'curriculum.json'), JSON.stringify({ lessons: [{ resources }] }));
    }
    const statuses = new Map([['aircAruvnKk', 200], ['dQw4w9WgXcQ', 404], ['9bZkp7q19f0', 503]]);
    const fetch = vi.fn(async (input) => {
      const url = new URL(new URL(input).searchParams.get('url'));
      return new Response(null, { status: statuses.get(url.searchParams.get('v')) });
    });
    const report = vi.fn();
    await auditVideos(root, { fetch, report });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(report.mock.calls.flat().join('\n')).toMatch(/alpha[^]*dead[^]*dQw4w9WgXcQ[^]*beta[^]*dead[^]*dQw4w9WgXcQ[^]*unchecked[^]*9bZkp7q19f0/i);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'alpha', 'curriculum.json'))).lessons[0].resources).toContain(other);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
