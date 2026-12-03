import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { classifyResource } from '../public/resource-preview.js';
import { findChromium } from './helpers/chromium.js';

// #461: lesson resources preview in place, and nothing third-party loads before a click.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const cspHeaders = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'))
  .headers[0].headers.filter(({ key }) => key.startsWith('Content-Security-Policy')).map(({ key, value }) => [key, value]));
const CHROME = findChromium();

// #468: Listen before document scripts execute, including the theme script in <head>.
async function watchPolicy(page) {
  await page.addInitScript(() => {
    window.cspViolations = [];
    window.addEventListener('securitypolicyviolation', ({ effectiveDirective, blockedURI, disposition }) => {
      window.cspViolations.push({ effectiveDirective, blockedURI, disposition });
    });
  });
}

describe('classifyResource', () => {
  it('turns YouTube forms into the no-cookie embed', () => {
    for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://youtube.com/embed/dQw4w9WgXcQ']) {
      expect(classifyResource(u)).toMatchObject({ kind: 'video', src: expect.stringMatching(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/) });
    }
  });
  it('embeds Vimeo through its player host only', () => {
    expect(classifyResource('https://vimeo.com/123456789').src).toMatch(/^https:\/\/player\.vimeo\.com\/video\/123456789/);
    expect(classifyResource('https://vimeo.com/channels/staffpicks')).toBeNull();
  });
  it('never builds a frame from a hostile id', () => {
    expect(classifyResource('https://www.youtube.com/watch?v="><script>')).toBeNull();
    expect(classifyResource('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(classifyResource('https://evil.example/embed/dQw4w9WgXcQ')).toBeNull();
    expect(classifyResource('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(classifyResource('http://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(classifyResource('javascript:alert(1)')).toBeNull();
  });
  it('knows Wikipedia articles and arXiv abstracts or PDFs, and leaves the rest alone', () => {
    expect(classifyResource('https://en.wikipedia.org/wiki/Entropy')).toEqual({ kind: 'wikipedia', title: 'Entropy' });
    expect(classifyResource('https://en.wikipedia.org/wiki/Special:Random')).toBeNull();
    expect(classifyResource('https://fr.wikipedia.org/wiki/Entropie')).toBeNull();
    expect(classifyResource('https://arxiv.org/abs/1706.03762')).toEqual({ kind: 'arxiv', id: '1706.03762' });
    expect(classifyResource('https://arxiv.org/pdf/1706.03762v5.pdf')).toEqual({ kind: 'arxiv', id: '1706.03762v5' });
    expect(classifyResource('https://example.com/post')).toBeNull();
  });
});

const LESSON = { module: 'Basics', day: 1, title: 'Entropy' };
const RESOURCES = [
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://vimeo.com/123456789',
  'https://en.wikipedia.org/wiki/Entropy', 'https://arxiv.org/abs/1706.03762', 'https://example.com/post',
];

function api(res, url) {
  const json = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (url.pathname === '/api/account') return json({ user: { id: 'acct-1' } });
  if (url.pathname === '/api/progress') return json({ active_topics: ['alpha'], history: [], topics: [] });
  if (url.pathname === '/api/user') {
    if (url.searchParams.has('greeting')) return json({});
    return json({ hasProfile: true, welcome: { name: 'Sam', courses: [{ slug: 'alpha', topic: 'alpha', completed: 0, total: 3, next: { day: 1, title: 'Start' }, inFlight: { step: 0, steps: 3, day: 1, title: 'Entropy' } }] } });
  }
  if (url.pathname === '/api/openrouter') return json({ connected: false, trialLessons: 3, trialLessonsLeft: 3, chat: { remaining: 10 } });
  if (url.pathname === '/api/topic-build') return url.searchParams.has('slug') ? json({}, 404) : json([]);
  if (url.pathname === '/api/topics') return json([]);
  if (url.pathname === '/api/lesson') return json({
    lessonId: 'l1', totalSteps: 3, step: 0, lesson: LESSON, done: false,
    reply: 'What is entropy? \\(\\frac{1}{2}\\)',
    scene: { id: 'moon-phases', stage: 'observe' },
    visual: { kind: 'scene', scene: {
      axes: { x: [-2, 2], y: [-2, 2], grid: true },
      objects: [{ id: 'curve', type: 'curve', expression: 'x^2' }],
      timeline: [{ type: 'create', target: 'curve', caption: 'A parabola' }],
    } },
    linkResources: RESOURCES,
  });
  if (url.pathname === '/api/demo') return json({ reply: 'A good first answer.' });
  return json({}, 404);
}

describe.skipIf(!CHROME)('previews in a real browser (#461)', () => {
  let server, browser, base;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return api(res, url);
      const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(file)];
      // The shipped policy, so a blocked frame or fetch shows up here.
      res.writeHead(200, { ...(type ? { 'Content-Type': type } : {}), ...cspHeaders });
      res.end(fs.readFileSync(file));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  }, 30000);
  afterAll(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); });

  it('has no CSP violations on any public page, including during the demo (#468)', async () => {
    const page = await browser.newPage();
    await watchPolicy(page);
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
    // The lesson fixture signs the learner in. Visit the sign-in form as a guest
    // so its normal redirect does not replace the page before we read its events.
    await page.route('**/api/account', (route) => page.url() === base + '/login.html'
      ? route.fulfill({ json: { user: null } })
      : route.continue());
    const files = fs.readdirSync(PUBLIC, { recursive: true }).filter((file) => file.endsWith('.html'));
    for (const route of ['/', ...files.map((file) => '/' + file)]) {
      const response = await page.goto(base + route);
      expect(response.status(), route).toBe(200);
      expect(page.url(), route).toBe(base + route);
      expect(await page.evaluate(() => document.documentElement.dataset.theme), route).toBe('dark');
      if (route === '/') {
        await page.fill('#demo-answer', 'My first answer');
        await page.locator('#demo-form button[type=submit]').click();
        await page.getByText('A good first answer.').waitFor();
      }
      expect(await page.evaluate(() => window.cspViolations), route).toEqual([]);
    }
    await page.close();
    // It loads every public page in one browser, so its cost grows with each page added: about
    // half a second apiece on a CI runner, past vitest's 5 s default (#469). Like its siblings.
  }, 30000);

  it('blocks inline scripts in Chromium (#468)', async () => {
    const page = await browser.newPage();
    await watchPolicy(page);
    await page.goto(base + '/privacy.html');
    await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.inlineScriptRan = true';
      document.head.append(script);
    });
    expect(await page.evaluate(() => window.inlineScriptRan)).toBeUndefined();
    await page.waitForFunction(() => window.cspViolations.length > 0);
    expect(await page.evaluate(() => window.cspViolations)).toEqual([
      { effectiveDirective: 'script-src-elem', blockedURI: 'inline', disposition: 'enforce' },
    ]);
    await page.close();
  });

  it('requests nothing third-party until Preview is pressed, then only what was asked for', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
    await watchPolicy(page);
    await page.addInitScript(() => {
      window.SpeechRecognition = class {
        start() {
          this.onstart();
          this.onresult({ results: [[{ transcript: 'Dictated answer' }]] });
          this.onend();
        }
      };
    });
    const outside = [];
    await page.route((u) => u.hostname !== '127.0.0.1', (route) => {
      const u = new URL(route.request().url());
      outside.push(u.hostname + u.pathname);
      if (u.hostname === 'en.wikipedia.org') {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({
          title: 'Entropy', extract: 'Entropy is a measure of disorder.', thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/commons/entropy.svg' },
        }) });
      }
      if (u.hostname === 'upload.wikimedia.org') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>' });
      if (u.hostname === 'export.arxiv.org') return route.fulfill({
        contentType: 'application/xml', headers: { 'access-control-allow-origin': '*' },
        body: '<feed><entry><title>Attention is All You Need</title><summary>A paper about attention.</summary></entry></feed>',
      });
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>stub</p>' });
    });
    await page.goto(`${base}/learn.html`);
    await page.locator('#welcome-courses button').click();
    await page.locator('.katex-html .frac-line').waitFor();
    await page.locator('.lesson-scene svg').first().waitFor();
    await page.locator('.moon-activity').waitFor();
    await page.locator('#btn-lesson-voice').click();
    expect(await page.locator('#lesson-input').inputValue()).toBe('Dictated answer');
    await page.locator('.lesson-resources summary').click();
    await page.locator('.lesson-resources .preview-toggle').first().waitFor();
    expect(await page.locator('.lesson-resources .preview-toggle').count()).toBe(4); // the plain link has none
    await page.waitForTimeout(500);
    expect(outside).toEqual([]);

    const [video, vimeo, wiki, arxiv] = await page.locator('.lesson-resources .preview-toggle').all();
    await video.click();
    await page.locator('iframe.preview-video').waitFor();
    expect(await page.locator('iframe.preview-video').getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    await wiki.click();
    await page.getByText('Entropy is a measure of disorder.').waitFor();
    await page.locator('.preview-thumb').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('.preview-thumb')?.naturalWidth > 0);
    await vimeo.click();
    await page.locator('iframe[src^="https://player.vimeo.com"]').waitFor();
    await arxiv.click();
    await page.getByText('A paper about attention.').waitFor();
    expect(outside.some((r) => r.startsWith('www.youtube-nocookie.com/embed/'))).toBe(true);
    expect(outside).toContain('en.wikipedia.org/api/rest_v1/page/summary/Entropy');
    expect(outside).toContain('upload.wikimedia.org/wikipedia/commons/entropy.svg');
    expect(outside).toContain('export.arxiv.org/api/query');
    expect(outside.some((r) => r.startsWith('player.vimeo.com/video/'))).toBe(true);
    expect(outside.every((r) => /^(www\.youtube-nocookie\.com|player\.vimeo\.com|en\.wikipedia\.org|upload\.wikimedia\.org|export\.arxiv\.org)\//.test(r))).toBe(true);
    expect(await page.locator('.preview-panel a.preview-open[target=_blank]').count()).toBe(4);

    // Keyboard: the toggle is a button, reports its state, and hiding drops the frame.
    await video.focus();
    await page.keyboard.press('Enter');
    expect(await video.getAttribute('aria-expanded')).toBe('false');
    expect(await page.locator('iframe[src^="https://www.youtube-nocookie.com"]').count()).toBe(0);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    await page.close();
  }, 30000);

  it('keeps the link and says so when the summary cannot load', async () => {
    const page = await browser.newPage();
    await page.route((u) => u.hostname !== '127.0.0.1', (route) => route.abort());
    await page.goto(`${base}/learn.html`);
    await page.locator('#welcome-courses button').click();
    await page.locator('.lesson-resources summary').click();
    await page.locator('.lesson-resources .preview-toggle').nth(2).click();
    await page.getByText('No preview available.').waitFor();
    expect(await page.locator('.lesson-resources a.preview-open').count()).toBe(1);
    await page.close();
  }, 30000);
});
