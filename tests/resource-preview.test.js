import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { classifyResource } from '../public/resource-preview.js';

// #461: lesson resources preview in place, and nothing third-party loads before a click.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const CSP = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).headers[0].headers
  .find((h) => h.key === 'Content-Security-Policy').value;
const CHROME = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find((p) => p && fs.existsSync(p));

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
const RESOURCES = ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://en.wikipedia.org/wiki/Entropy', 'https://example.com/post'];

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
  if (url.pathname === '/api/lesson') return json({ lessonId: 'l1', totalSteps: 3, step: 0, lesson: LESSON, done: false, reply: 'What is entropy?', linkResources: RESOURCES });
  return json({}, 404);
}

describe.skipIf(!CHROME)('previews in a real browser (#461)', () => {
  let server, browser, base;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return api(res, url);
      const file = path.join(PUBLIC, path.normalize(url.pathname));
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)];
      // The shipped policy, so a blocked frame or fetch shows up here.
      res.writeHead(200, { ...(type ? { 'Content-Type': type } : {}), 'Content-Security-Policy': CSP });
      res.end(fs.readFileSync(file));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  }, 30000);
  afterAll(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); });

  it('requests nothing third-party until Preview is pressed, then only what was asked for', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
    const outside = [];
    await page.route((u) => u.hostname !== '127.0.0.1', (route) => {
      const u = new URL(route.request().url());
      outside.push(u.hostname + u.pathname);
      if (u.hostname === 'en.wikipedia.org') {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ title: 'Entropy', extract: 'Entropy is a measure of disorder.' }) });
      }
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>stub</p>' });
    });
    await page.goto(`${base}/learn.html`);
    await page.locator('#welcome-courses button').click();
    await page.locator('.lesson-resources summary').click();
    await page.locator('.lesson-resources .preview-toggle').first().waitFor();
    expect(await page.locator('.lesson-resources .preview-toggle').count()).toBe(2); // the plain link has none
    await page.waitForTimeout(500);
    expect(outside).toEqual([]);

    const [video, wiki] = await page.locator('.lesson-resources .preview-toggle').all();
    await video.click();
    await page.locator('iframe.preview-video').waitFor();
    expect(await page.locator('iframe.preview-video').getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    await wiki.click();
    await page.getByText('Entropy is a measure of disorder.').waitFor();
    await page.waitForTimeout(300);
    expect(outside.some((r) => r.startsWith('www.youtube-nocookie.com/embed/'))).toBe(true);
    expect(outside).toContain('en.wikipedia.org/api/rest_v1/page/summary/Entropy');
    expect(outside.every((r) => /^(www\.youtube-nocookie\.com|en\.wikipedia\.org)\//.test(r))).toBe(true);
    expect(await page.locator('.preview-panel a.preview-open[target=_blank]').count()).toBe(2);

    // Keyboard: the toggle is a button, reports its state, and hiding drops the frame.
    await video.focus();
    await page.keyboard.press('Enter');
    expect(await video.getAttribute('aria-expanded')).toBe('false');
    expect(await page.locator('iframe.preview-video').count()).toBe(0);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    await page.close();
  }, 30000);

  it('keeps the link and says so when the summary cannot load', async () => {
    const page = await browser.newPage();
    await page.route((u) => u.hostname !== '127.0.0.1', (route) => route.abort());
    await page.goto(`${base}/learn.html`);
    await page.locator('#welcome-courses button').click();
    await page.locator('.lesson-resources summary').click();
    await page.locator('.lesson-resources .preview-toggle').nth(1).click();
    await page.getByText('No preview available.').waitFor();
    expect(await page.locator('.lesson-resources a.preview-open').count()).toBe(1);
    await page.close();
  }, 30000);
});
