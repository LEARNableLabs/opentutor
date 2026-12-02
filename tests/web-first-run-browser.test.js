import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { findChromium } from './helpers/chromium.js';

const executablePath = findChromium() ?? (fs.existsSync(chromium.executablePath()) ? chromium.executablePath() : undefined);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' };
const slug = 'game-theory';
const course = { slug, topic: 'Game Theory', completed: 0, total: 29, next: { day: 1, title: 'Games' } };
const question = (reply, step, totalSteps, extra) => ({
  reply, step, totalSteps, lesson: { module: 'Basics', day: 1, title: 'Games' }, lessonId: 'L1', ...extra,
});

describe.skipIf(!executablePath)('first-run learner experience at 390 px (#464)', () => {
  let server, browser, page, origin;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const pathname = new URL(req.url, 'http://localhost').pathname.replace(/^\/$/, '/index.html');
      const file = new URL(`../public${pathname}`, import.meta.url);
      try {
        const content = fs.readFileSync(file);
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
  afterEach(async () => { await page?.close(); });
  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  async function open({ fresh = false, selected = !fresh, path = '/learn.html', routes = {} } = {}) {
    let active = selected;
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('dialog', (dialog) => dialog.dismiss());
    page.setDefaultTimeout(5000);
    const defaults = {
      '/api/account': { available: true, user: path.includes('login') ? null : { id: 'acct-a', name: 'Aisha' } },
      '/api/progress': () => ({ active_topics: active ? [slug] : [] }),
      '/api/topics': [course],
      '/api/catalog': [course],
      '/api/topic-build': [],
      '/api/user': () => ({ hasProfile: !fresh, onboarded: active, welcome: { name: 'Aisha', courses: active ? [course] : [] } }),
      '/api/openrouter': { connected: false, trialLessons: 3, trialLessonsLeft: 3, chat: { remaining: 10 } },
      '/api/add-topic': () => {
        active = true;
        return { slug, status: 'existing', lessonCount: 29 };
      },
      '/api/lesson': question('First question?', 0, 3, { done: false }),
    };
    await page.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const response = routes[pathname] ?? defaults[pathname] ?? {};
      const body = typeof response === 'function' ? await response(route.request()) : response;
      await route.fulfill({ json: body });
    });
    await page.goto(origin + path);
  }

  async function shown(selector) {
    const element = page.locator(selector);
    await element.waitFor({ timeout: 3000 });
    return element;
  }
  const startButton = () => page.locator('#welcome-courses .primary');
  async function start() {
    await startButton().click({ timeout: 3000 });
    await shown('#lesson-input');
  }
  async function submit(selector, text) {
    await page.locator(selector).fill(text);
    await page.locator(selector).press('Enter');
  }

  it('uses the signup name in the first onboarding question', async () => {
    await open({ fresh: true });
    await shown('#onboarding-overlay');
    expect(await page.textContent('#onboarding-chat')).toMatch(/Hi, Aisha!.*[Ww]hat brings you here/);
  });

  it('welcomes a new account arriving with a selected course', async () => {
    await open({ fresh: true, selected: true });
    await shown('#welcome');
    expect(await page.textContent('#empty-title')).toBe('Welcome, Aisha.');
  });

  it('titles the signup tab for account creation', async () => {
    await open({ path: '/login.html?mode=signup' });
    expect(await page.title()).toBe('Create your account · OpenTutor');
  });

  it('keeps the step label stable when a retry or deeper question changes the plan', async () => {
    await open({ routes: { '/api/lesson': (request) => {
      const { answer } = request.postDataJSON();
      if (answer === 'go deeper') return question('Deeper question?', 1, 4, { revision: 'deeper' });
      if (answer === 'Try this') return question('Try again with this clue.', 1, 4, { revision: 'retry' });
      if (answer) return question('Second question?', 1, 2);
      return question('First question?', 0, 3);
    } } });
    await start();
    const first = await page.textContent('#lesson-progress');
    await submit('#lesson-input', 'My answer');
    await page.getByText('Second question?', { exact: true }).waitFor();
    const second = await page.textContent('#lesson-progress');
    await page.click('#btn-lesson-deeper');
    await page.getByText('Deeper question?', { exact: true }).waitFor();
    const deeper = await page.textContent('#lesson-progress');
    await submit('#lesson-input', 'Try this');
    await page.getByText('Try again with this clue.', { exact: true }).waitFor();
    const retry = await page.textContent('#lesson-progress');
    expect([first, second, deeper, retry]).toEqual(['Step 1', 'Step 2', 'Step 2', 'Step 2']);
  });

  it('describes Go deeper while the turn is pending', async () => {
    const pending = Promise.withResolvers();
    try {
      await open({ routes: { '/api/lesson': (request) => request.postDataJSON().answer
        ? pending.promise : question('First question?', 0, 3) } });
      await start();
      await page.click('#btn-lesson-deeper');
      expect.soft(await page.textContent('#lesson-status')).toBe('Opening a deeper question…');
      expect(await page.textContent('#companion-says')).toMatch(/deeper/i);
    } finally {
      pending.resolve(question('Deeper question?', 0, 4));
    }
  });

  it('leaves an all-skip lesson without a completion celebration', async () => {
    await open({ routes: { '/api/lesson': (request) => request.postDataJSON().answer
      ? question('All questions were skipped.', 1, 1, { done: true, skipped: true })
      : question('First question?', 0, 1) } });
    await start();
    await page.click('#btn-lesson-skip');
    await page.getByText('All questions were skipped.', { exact: true }).waitFor();
    expect(await page.locator('.lesson-celebration').count()).toBe(0);
    expect(await page.locator('#stats-line').isVisible()).toBe(false);
  });

  it('puts the previous question away when Go deeper replaces it', async () => {
    await open({ routes: { '/api/lesson': (request) => {
      const { answer } = request.postDataJSON();
      if (answer === 'go deeper') return question('Deeper question?', 1, 4);
      if (answer) return question('Second question?', 1, 3);
      return question('First question?', 0, 3);
    } } });
    await start();
    await submit('#lesson-input', 'My answer');
    await page.getByText('Second question?', { exact: true }).waitFor();
    await page.click('#lesson-history summary');
    await page.click('#btn-lesson-deeper');
    await page.getByText('Deeper question?', { exact: true }).waitFor();
    expect(await page.locator('#lesson-history').evaluate((el) => el.open)).toBe(false);
    expect(await page.getByText('Second question?', { exact: true }).isVisible()).toBe(false);
  });

  it('explains when free lessons are used and how to start more after zero', async () => {
    let left = 1;
    await open({ routes: {
      '/api/openrouter': () => ({ connected: false, trialLessons: 3, trialLessonsLeft: left, chat: { remaining: 10 } }),
      '/api/lesson': () => { left = 0; return question('First question?', 0, 3); },
    } });
    await page.click('#btn-account');
    await shown('#key-status');
    expect.soft(await page.textContent('#key-status')).toMatch(/1 of 3 free lessons left.*preparing a new lesson.*before you answer/i);
    await page.click('#close-account');
    await start();
    await page.waitForFunction(() => document.querySelector('#key-notice-text').textContent.includes('run out'));
    expect(await page.textContent('#key-notice-text')).toMatch(/Connect OpenRouter or add a provider key.*next lesson/i);
  });

  it('gives a time expectation while the real lesson request is pending', async () => {
    const pending = Promise.withResolvers();
    try {
      await open({ routes: { '/api/lesson': () => pending.promise } });
      await page.clock.install();
      await startButton().click({ timeout: 3000 });
      await shown('#lesson-loading');
      const message = await page.locator('#lesson-loading').innerText();
      expect(message).toMatch(/Preparing your lesson.*can take a few seconds/s);
      await page.clock.runFor(5000);
      expect(await page.textContent('#lesson-loading-detail')).toMatch(/Still planning/);
    } finally {
      pending.resolve(question('First question?', 0, 3));
    }
  });

  it('updates the Learn guidance when the learner picks a course', async () => {
    await open({ fresh: true });
    await (await shown('#btn-onboard-browse')).click();
    await page.locator('.topic-card[data-slug="game-theory"]').click();
    await shown('#selected-course');
    expect(await page.textContent('#empty-title')).toBe('Ready for your first lesson?');
    expect(await page.locator('#empty-hint').isVisible()).toBe(false);
  });

  it('waits for the learner to close the tour before opening the first lesson', async () => {
    const inertAtStart = [];
    await open({ fresh: true, routes: {
      '/api/onboard': { reply: 'Good choice. Your first lesson is ready.', confirmedTopic: slug },
      '/api/lesson': async () => {
        inertAtStart.push(await page.locator('#app').evaluate((el) => el.inert));
        return question('First question?', 0, 3);
      },
    } });
    await shown('#onboarding-overlay');
    await submit('#onboarding-input', 'Game Theory');
    await shown('#onboarding-tour');
    const tourText = await page.textContent('#onboarding-chat');
    await page.click('#btn-tour-start');
    await shown('#lesson-input');
    expect.soft(inertAtStart).toEqual([false]);
    expect(tourText).not.toMatch(/first lesson is ready/i);
  });

  it('confirms account deletion in the page before sending the delete request', async () => {
    const deletions = [];
    await open({ routes: {
      '/api/account': (request) => {
        if (request.method() === 'GET') return { user: { id: 'acct-a' } };
        deletions.push(request.postDataJSON());
        return {};
      },
    } });
    await page.click('#btn-account');
    await page.click('#btn-delete-account');
    const dialog = page.locator('#delete-account-confirmation');
    expect(await dialog.isVisible()).toBe(true);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await dialog.isVisible()).toBe(false);
    expect(deletions).toEqual([]);
    await page.click('#btn-delete-account');
    await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
    const request = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/api/account'));
    await dialog.getByRole('button', { name: 'Delete my account' }).click();
    await request;
    await page.waitForURL('**/?deleted=1');
    expect(deletions).toEqual([{ action: 'delete', confirm: 'DELETE' }]);
  });

  it('styles Share progress like the adjacent Account controls', async () => {
    await open();
    await page.click('#btn-account');
    const share = await shown('#parent-sharing-link');
    const style = (selector) => page.locator(selector).evaluate((el) => {
      const css = getComputedStyle(el);
      return [css.color, css.backgroundColor, css.borderRadius, css.paddingInline];
    });
    expect(await share.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none');
    expect(await style('#parent-sharing-link')).toEqual(await style('#btn-signout'));
  });

  it('explains what the optional confidence rating is used for', async () => {
    await open({ routes: { '/api/lesson': question('Apply this.', 2, 3, { askConfidence: true }) } });
    await start();
    await shown('#confidence');
    expect(await page.textContent('#confidence')).toMatch(/compare.*confidence.*how well you answered/i);
  });
});
