import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { findChromium } from './helpers/chromium.js';

// #630: Account reads saved teaching preferences when it opens and again when the section
// expands. A read that answers late must not wipe what the learner typed meanwhile, and a read
// that a save overtook must not bring the old values back.
const executablePath = findChromium() ?? (fs.existsSync(chromium.executablePath()) ? chromium.executablePath() : undefined);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
const slug = 'game-theory';
const course = { slug, topic: 'Game Theory', completed: 0, total: 29, next: { day: 1, title: 'Games' } };
const stubs = {
  '/api/account': { available: true, user: { id: 'acct-a', name: 'Aisha' } },
  '/api/progress': { active_topics: [slug] },
  '/api/topics': [course],
  '/api/catalog': [course],
  '/api/topic-build': [],
  '/api/user': { hasProfile: true, onboarded: true, welcome: { name: 'Aisha', courses: [course] } },
  '/api/openrouter': { connected: false, trialLessons: 3, trialLessonsLeft: 3, chat: { remaining: 10 } },
};

describe.skipIf(!executablePath)('saved teaching preferences with delayed reads (#630)', () => {
  let server, browser, page, origin, saved, held;
  let hold = false;
  beforeAll(async () => {
    // The page and the one real endpoint under test: the learner's saved preferences.
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/api/user' && url.searchParams.has('preferences')) {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          if (req.method === 'POST') saved = { ...saved, ...JSON.parse(body) };
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(saved));
        });
        return;
      }
      const pathname = url.pathname.replace(/^\/$/, '/index.html');
      try {
        const content = fs.readFileSync(new URL(`../public${pathname}`, import.meta.url));
        res.setHeader('content-type', types[pathname.split('.').at(-1)] ?? 'application/octet-stream');
        res.end(content);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  }, 30_000);
  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  beforeEach(async (context) => {
    saved = { explanationLength: 'Short', exampleTopics: 'music', notes: 'Use plain language.', onboardingNotes: '' };
    held = [];
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(5000);
    context.onTestFinished(() => page.close());
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/user' && url.searchParams.has('preferences')) {
        // The issue's reproduction: fetch the real answer now, deliver it when the test says.
        const response = await route.fetch();
        if (route.request().method() === 'GET' && hold) {
          await new Promise((release) => held.push(release));
        }
        return route.fulfill({ response });
      }
      return route.fulfill({ json: stubs[url.pathname] ?? {} });
    });
    await page.goto(`${origin}/learn.html`, { waitUntil: 'domcontentloaded' });
    await page.click('#btn-account');
    // The read on open answers normally.
    await page.waitForFunction(() => document.querySelector('#pref-notes').value === 'Use plain language.');
  });

  async function expandWithHeldRead() {
    hold = true;
    const answered = page.waitForResponse((r) => r.url().includes('preferences=1') && r.request().method() === 'GET');
    await page.click('#teaching-preferences summary');
    await expect.poll(() => held.length).toBe(1);
    hold = false;
    return { answered };
  }
  const settle = () => page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));

  it('keeps text typed while the read on expand is pending, and still fills untouched fields', async () => {
    saved.exampleTopics = 'cooking'; // changed on another device; the held read carries it
    const { answered } = await expandWithHeldRead();
    await page.fill('#pref-notes', 'Please use gardening examples.');
    held.shift()();
    await answered;
    await page.waitForFunction(() => document.querySelector('#pref-example-topics').value === 'cooking');
    expect(await page.inputValue('#pref-notes')).toBe('Please use gardening examples.');
    expect(await page.inputValue('#pref-explanation-length')).toBe('Short');

    await page.click('#btn-save-preferences');
    await page.getByText('Teaching preferences saved.').waitFor();
    expect(saved.notes).toBe('Please use gardening examples.');
    expect(await page.inputValue('#pref-notes')).toBe('Please use gardening examples.');
  });

  it('drops a read that a save overtook, so the old values do not come back', async () => {
    const { answered } = await expandWithHeldRead();
    await page.fill('#pref-notes', 'Please use gardening examples.');
    await page.click('#btn-save-preferences');
    await page.getByText('Teaching preferences saved.').waitFor();
    expect(saved.notes).toBe('Please use gardening examples.');
    // The held read was fetched before the save, so it carries the old value.
    held.shift()();
    await answered;
    await settle();
    expect(await page.inputValue('#pref-notes')).toBe('Please use gardening examples.');
  });

  it('keeps an unsaved edit when Account is reopened', async () => {
    await page.click('#teaching-preferences summary');
    await page.fill('#pref-notes', 'Please use gardening examples.');
    await page.click('#close-account');
    const answered = page.waitForResponse((r) => r.url().includes('preferences=1') && r.request().method() === 'GET');
    await page.click('#btn-account');
    await answered;
    await settle();
    expect(await page.inputValue('#pref-notes')).toBe('Please use gardening examples.');
    expect(saved.notes).toBe('Use plain language.');
  });
});
