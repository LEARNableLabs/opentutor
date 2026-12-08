import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChromium } from './helpers/chromium.js';

// #459: what only a browser can show. Skipped where no Chromium is installed
// (set OPENTUTOR_CHROMIUM or CHROME_PATH to one; CI's Playwright browser is found by playwright-core).
const pub = fileURLToPath(new URL('../public/', import.meta.url));
let playwright;
try { playwright = await import('playwright-core'); } catch { /* not installed */ }
const executablePath = findChromium() ?? (() => { try { const p = playwright?.chromium.executablePath(); return p && fs.existsSync(p) ? p : undefined; } catch { return undefined; } })();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };

describe.skipIf(!executablePath)('in a browser (#459)', () => {
  let server, origin, browser;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const file = path.join(pub, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = url.pathname.startsWith('/api/') ? 503 : 404; return res.end('{}'); }
      res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream');
      res.end(fs.readFileSync(file));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    origin = `http://127.0.0.1:${server.address().port}`;
    browser = await playwright.chromium.launch({ executablePath, args: ['--no-sandbox'] });
  }, 90_000);
  afterAll(async () => { await browser?.close(); await new Promise((r) => server?.close(r)); });

  it.each([320, 390, 768, 1024, 1280, 1440])('the headline takes the same height covered and uncovered at %ipx', async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.clock.install();
      await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#curious.is-covered');
      await page.evaluate(async () => { await document.fonts.ready; });
      const h1 = () => page.evaluate(() => document.querySelector('.hero h1').getBoundingClientRect().height);
      const covered = await h1();
      await page.click('#curious');
      // #491: compare the two rendered layouts without waiting out the reveal animation.
      await page.clock.fastForward(700);
      expect(await page.locator('#curious.is-covered').count()).toBe(0);
      expect(await h1()).toBe(covered);
    } finally {
      await page.close();
    }
  });

  it.each([['dark', 'light'], ['light', 'dark']])('a %s system with the stored choice %s paints the stored choice at first paint', async (system, stored) => {
    const context = await browser.newContext({ colorScheme: system });
    await context.addInitScript((value) => localStorage.setItem('theme', value), stored);
    const page = await context.newPage();
    for (const file of ['index.html', 'login.html', 'learn.html', 'privacy.html']) {
      await page.goto(`${origin}/${file}`);
      expect(await page.evaluate(() => document.documentElement.dataset.theme), file).toBe(stored);
      const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const expected = file === 'index.html'
        ? (stored === 'dark' ? 'rgb(12, 13, 13)' : 'rgb(250, 249, 246)')
        : (stored === 'dark' ? 'rgb(29, 25, 22)' : 'rgb(245, 241, 232)');
      expect(bg, file).toBe(expected);
    }
    await context.close();
  });

  it('with nothing stored the page follows the system, and the header toggle cycles', async () => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    const page = await context.newPage();
    await page.goto(`${origin}/login.html`);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(await bg()).toBe('rgb(29, 25, 22)');
    await page.click('#theme-toggle');
    expect(await page.getAttribute('#theme-toggle', 'aria-label')).toBe('Theme: Light');
    expect(await page.textContent('#theme-toggle')).toBe('☀');
    expect(await bg()).toBe('rgb(245, 241, 232)');
    await page.click('#theme-toggle');
    expect(await bg()).toBe('rgb(29, 25, 22)');
    await page.click('#theme-toggle');
    expect(await page.getAttribute('#theme-toggle', 'aria-label')).toBe('Theme: System');
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
    await context.close();
  });
});
