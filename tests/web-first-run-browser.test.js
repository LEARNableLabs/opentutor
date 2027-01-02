import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import path from 'node:path';
import { findChromium } from './helpers/chromium.js';
import { tmpRoot } from './helpers/tmp.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { TutorStore } from '../lib/core/store.js';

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
      // A same-origin blank page, to empty the storage between tests.
      if (req.url === '/__blank') return res.setHeader('content-type', 'text/html').end('<!doctype html>');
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
    // One page for the file: opening a renderer costs about half a second on a CI runner, and
    // the 390 px tests were timing out at 5 s on it (#469). Each test gets a clean page instead.
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('dialog', (dialog) => dialog.dismiss());
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      if (!document.cookie.includes('test-speech=1')) return;
      window.SpeechRecognition = class {
        start() { this.onstart(); window.recognition = this; }
        abort() {}
      };
    });
  }, 30_000);
  afterEach(async () => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.emulateMedia({ colorScheme: null, reducedMotion: null });
    await page.context().clearCookies();
    await page.goto(`${origin}/__blank`);
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  });
  afterAll(async () => {
    await page?.close();
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  async function open({ fresh = false, selected = !fresh, path = '/learn.html', routes = {}, speech = false } = {}) {
    let active = selected;
    if (speech) await page.context().addCookies([{ name: 'test-speech', value: '1', url: origin }]);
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
      if (body && typeof body === 'object' && '__status' in body) {
        await route.fulfill({ status: body.__status, json: body.body ?? {} });
      } else {
        await route.fulfill({ json: body });
      }
    });
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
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
  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);

  it('shows the current step visual as an accessible data image and clears it on advance (#533)', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="5"/></svg>';
    const alt = 'A circle illustrates the idea.';
    let requested;
    await open({ routes: {
      '/api/lesson': (request) => {
        const body = request.postDataJSON();
        if (body.visual) {
          requested = body;
          return { svg, alt };
        }
        return body.answer ? question('Second question?', 1, 3) : question('First question?', 0, 3);
      },
    } });
    await start();
    await page.click('#lesson-more-summary');
    await page.getByRole('button', { name: 'Show me', exact: true }).click();
    const image = page.getByRole('img', { name: alt });
    await image.waitFor();
    expect(requested).toEqual({ topicSlug: slug, lessonId: 'L1', step: 0, visual: true });
    expect(await image.getAttribute('src')).toBe('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    expect(await image.evaluate(async (element) => { await element.decode(); return element.naturalWidth; })).toBeGreaterThan(0);
    await submit('#lesson-input', 'An answer');
    await page.getByText('Second question?', { exact: true }).waitFor();
    expect(await image.count()).toBe(0);
  });

  it.each([
    ['image', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWuoAAAAASUVORK5CYII='],
    ['video', 'https://v3b.fal.media/files/alpha.mp4'],
  ])('renders a generated %s with a text alternative (#54)', async (kind, src) => {
    const alt = 'Alpha grows from left to right.';
    await page.route(/^https:\/\/(?:[^/]+\.)?fal\.media\//, (route) => route.abort());
    await open({ routes: {
      '/api/lesson': (request) => request.postDataJSON().visual
        ? { [kind]: src, alt } : question('First question?', 0, 3),
    } });
    await start();
    await page.click('#lesson-more-summary');
    await page.getByRole('button', { name: 'Show me', exact: true }).click();
    const media = await shown(`#lesson-generated-visual ${kind === 'image' ? 'img' : 'video'}`);
    expect(await media.getAttribute('src')).toBe(src);
    if (kind === 'image') {
      expect(await media.getAttribute('alt')).toBe(alt);
      expect(await media.evaluate(async (element) => { await element.decode(); return element.naturalWidth; })).toBeGreaterThan(0);
    } else {
      expect(await media.evaluate(({ muted, loop, playsInline, controls }) => [muted, loop, playsInline, controls]))
        .toEqual([true, true, true, true]);
      const caption = await media.getAttribute('aria-describedby');
      expect(await page.locator(`#${caption}`).textContent()).toBe(alt);
    }
  });

  it('shows the weekly lesson estimate and suggested limit before connecting (#515)', async () => {
    await open();
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('button', { name: 'Manage key' }).click();
    const form = await shown('#connect-banner');
    expect.soft(await form.innerText()).toContain('seven daily lessons cost about $0.03');
    expect(await form.innerText()).toContain('$1 credit limit');
  });

  it.each([
    [0.42, 'OpenRouter key saved. $0.42 remaining on your key’s credit limit.'],
    [0, 'OpenRouter key saved. $0.00 remaining on your key’s credit limit.'],
    [null, 'OpenRouter key saved'],
  ])('shows the reported OpenRouter balance of %s under Account (#515)', async (limitRemaining, expected) => {
    await open({ routes: {
      '/api/openrouter': { connected: true, provider: 'openrouter', limitRemaining, chat: { remaining: null } },
    } });
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    expect(await (await shown('#key-status')).innerText()).toBe(expected);
  });

  it('keeps focus while onboarding and announces the tutor reply (#469)', async () => {
    const pending = Promise.withResolvers();
    try {
      await open({ fresh: true, routes: { '/api/onboard': () => pending.promise } });
      await page.getByRole('button', { name: 'School', exact: true }).click();
      expect.soft(await focused()).toBe('onboarding-input');
      pending.resolve({ reply: 'Which course?', options: ['Game Theory'] });
      await page.getByRole('button', { name: 'Game Theory', exact: true }).waitFor();
      expect(await focused()).toBe('onboarding-input');
      const log = page.getByRole('log', { name: 'Onboarding conversation' });
      expect(await log.textContent()).toContain('Which course?');
      // #517: both speakers need to be distinguishable in the live log.
      expect(await log.ariaSnapshot()).toContain(
        "Tutor: Hi, Aisha! I'm OpenTutor — your overall tutor across subjects, while each course has its own teacher. What brings you here? You: School Tutor: Which course?",
      );
    } finally {
      pending.resolve({ reply: 'Which course?' });
    }
  });

  it('keeps Ask focus when the final allowed reply arrives (#469)', async () => {
    let remaining = 1;
    const pending = Promise.withResolvers();
    try {
      await open({ routes: {
        '/api/openrouter': () => ({ chat: remaining ? { remaining } : { reason: 'chat_limit' } }),
        '/api/chat': () => pending.promise,
      } });
      await page.click('#btn-ask');
      await page.getByRole('textbox', { name: 'Your message' }).fill('A question');
      await page.locator('#chat-input-area').getByRole('button', { name: 'Send' }).click();
      expect.soft(await focused()).toBe('chat-input');
      remaining = 0;
      pending.resolve({ reply: 'Here is the explanation.' });
      const action = await shown('#btn-chat-key');
      expect.soft(await focused()).toBe('btn-chat-key');
      expect(await action.textContent()).toBe('Add a provider key');
      const log = page.getByRole('log', { name: 'Conversation' });
      expect(await log.textContent()).toContain('Here is the explanation.');
      expect(await page.locator('#chat-status[role="status"]').textContent()).toMatch(/run out/);
      expect(await log.ariaSnapshot()).toContain('You: A question Tutor: Here is the explanation.'); // #517
    } finally {
      pending.resolve({ reply: 'Here is the explanation.' });
    }
  });

  it('reports just the selected reply and confirms when it is sent (#514)', async () => {
    const submitted = [];
    await open({ routes: {
      '/api/chat': (req) => {
        if (new URL(req.url()).searchParams.get('action') === 'report') {
          submitted.push(req.postDataJSON());
          return { ok: true };
        }
        return { reply: 'A real tutor reply.' };
      },
    } });
    await page.click('#btn-ask');
    await submit('#chat-input', 'My private question');
    await page.getByRole('button', { name: 'Report this reply', exact: true }).click({ timeout: 3000 });
    await page.getByText('Report sent privately.', { exact: true }).waitFor();
    expect(submitted).toEqual([{ reply: 'A real tutor reply.' }]);
  });

  it('ties invalid signup input to a persistent field error (#469)', async () => {
    await open({ path: '/login.html?mode=signup' });
    await page.getByRole('textbox', { name: 'Email address' }).fill('bad-address');
    await page.getByLabel('Password', { exact: true }).fill('too short');
    await page.getByRole('button', { name: 'Create account' }).click();
    expect.soft(await focused()).toBe('email');
    expect.soft(await page.locator('#email').getAttribute('aria-invalid')).toBe('true');
    expect.soft(await page.locator('#email').getAttribute('aria-describedby')).toBe('email-error');
    expect.soft(await page.locator('#password').getAttribute('aria-describedby')).toContain('password-error');
    expect(await page.locator('#email-error').textContent({ timeout: 1000 })).toMatch(/email/i);
    expect(await page.locator('#password-error').textContent()).toMatch(/12 characters/);
    await page.locator('#email').fill('learner@example.test');
    expect(await page.locator('#email').getAttribute('aria-invalid')).toBeNull();
    expect(await page.locator('#email-error').textContent()).toBe('');
  });

  it('focuses the demo reply, then the first newly shown catalog result (#469)', async () => {
    const topics = Array.from({ length: 30 }, (_, index) => ({ ...course, preview: [], slug: `sample-${index}`, topic: `Course ${index + 1}` }));
    await open({ path: '/', routes: { '/api/demo': { reply: 'Think about both players.' }, '/api/catalog': topics } });
    await page.getByRole('textbox', { name: 'Your answer' }).fill('My strategy');
    await page.locator('#demo-form').getByRole('button', { name: 'Send' }).click();
    const log = page.getByRole('log', { name: 'Demo conversation' });
    const reply = log.getByText('Think about both players.', { exact: true });
    await reply.waitFor();
    expect.soft(await reply.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await log.getAttribute('aria-live')).toBe('polite');
    await page.keyboard.press('Escape');
    const more = page.getByRole('button', { name: 'Show more' });
    const firstHidden = await page.locator('#catalog-list > details').count();
    await more.click();
    const firstNew = page.locator('#catalog-list summary').nth(firstHidden);
    expect.soft(await firstNew.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await page.locator('#catalog-status[role="status"]').textContent()).toBe('30 of 30 courses');
  });

  it('closes the demo on the last allowed reply across topics and keeps it closed after a reload (#632)', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // The sixth reply still asks a question and is not marked final: the server's reported
    // remaining: 0 keeps the exhausted demo closed, reload included.
    let calls = 0;
    const last = 'Good reasoning. So of those 11 positives, how many are real?';
    const demo = () => {
      calls++;
      return { reply: calls === 6 ? last : `Question ${calls}: what next?`, final: false, limit: 6, remaining: Math.max(0, 6 - calls) };
    };
    await open({ path: '/', routes: { '/api/demo': demo } });
    const form = page.locator('#demo-form');
    const send = async (text) => {
      const before = calls;
      await page.getByRole('textbox', { name: 'Your answer' }).fill(text);
      await form.getByRole('button', { name: 'Send' }).click();
      await expect.poll(() => calls).toBe(before + 1);
      await page.getByRole('log', { name: 'Demo conversation' }).getByText(/Question|Good reasoning/).last().waitFor();
    };
    const topicPills = page.locator('.topic-pill[data-demo-topic]');
    const chosenSlugs = [
      await topicPills.nth(0).getAttribute('data-demo-topic'),
      await topicPills.nth(1).getAttribute('data-demo-topic'),
      await topicPills.nth(2).getAttribute('data-demo-topic'),
    ];
    for (const [idx, topic] of chosenSlugs.entries()) {
      if (idx > 0) await page.locator(`.topic-pill[data-demo-topic="${topic}"]`).click();
      await send(`First in ${topic}`);
      await send(`Second in ${topic}`);
    }
    const log = page.getByRole('log', { name: 'Demo conversation' });
    await log.getByText(last).waitFor();
    expect(await form.isHidden()).toBe(true);
    expect(await page.locator('#demo-next').isVisible()).toBe(true);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await log.getByText(last).waitFor();
    expect(await form.isHidden()).toBe(true);
    expect(await page.locator('#demo-next').isVisible()).toBe(true);
    expect(await page.locator('#demo-reset').isHidden()).toBe(true);
    expect(await page.locator('.topic-pill[data-demo-topic]').nth(3).isDisabled()).toBe(true);
    expect(calls).toBe(6);
  });

  it('renders 14 random course pills, card-matched witty intro, editorial serif tutor font, and multi-round declarative demo chat (#695)', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let remaining = 60;
    await open({
      path: '/',
      routes: {
        '/api/demo': () => ({
          reply: 'Sharp instinct — notice how visibility changes every neighbour’s incentive.',
          final: false,
          limit: 60,
          remaining: --remaining,
        }),
      },
    });

    const pills = page.locator('#demo-topic-pills .topic-pill[data-demo-topic]');
    expect(await pills.count()).toBe(14);
    const initialIntro = await page.locator('#demo-intro-text').textContent();
    await pills.nth(1).click();
    const switchedIntro = await page.locator('#demo-intro-text').textContent();
    expect(switchedIntro).not.toBe(initialIntro);

    // Editorial serif typography is applied to #demo-intro-text and tutor demo bubbles.
    const fonts = await page.evaluate(() => ({
      introFont: getComputedStyle(document.getElementById('demo-intro-text')).fontFamily,
      tutorBubbleFont: getComputedStyle(document.getElementById('demo-question-text')).fontFamily,
      introSize: parseFloat(getComputedStyle(document.getElementById('demo-intro-text')).fontSize),
    }));
    expect(fonts.introFont).toMatch(/Garamond|Georgia|serif/i);
    expect(fonts.tutorBubbleFont).toMatch(/Garamond|Georgia|serif/i);
    expect(fonts.introSize).toBeGreaterThanOrEqual(18);

    // Declarative tutor reply without '?' keeps #demo-form open for continued rounds.
    await page.getByRole('textbox', { name: 'Your answer' }).fill('Make turns visible on a shared board.');
    await page.locator('#demo-form button[type="submit"]').click();
    await page.getByText('Sharp instinct — notice how visibility changes', { exact: false }).waitFor();
    expect(await page.locator('#demo-form').isVisible()).toBe(true);
  });

  const catalog = Array.from({ length: 55 }, (_, index) => ({
    ...course, preview: [], slug: `sample-${index}`, topic: `Course ${index + 1}`,
    level: index === 0 ? 'beginner' : 'intermediate',
  }));

  it.each([catalog[0], catalog[30]])('opens and scrolls to $slug from a course link (#519)', async (topic) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open({ path: `/?course=${topic.slug}`, routes: { '/api/catalog': catalog } });
    await page.getByText('55 courses', { exact: false }).filter({ hasText: / of 55 courses/ }).waitFor();
    const card = page.locator('.catalog-card').filter({
      has: page.getByRole('heading', { name: topic.topic, exact: true }),
    });
    expect(await card.count()).toBe(1);
    expect.soft(await card.getAttribute('open')).not.toBeNull();
    const box = await card.locator('summary').boundingBox();
    expect.soft(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
    if (topic === catalog[30]) {
      await page.getByRole('button', { name: 'Show more' }).click();
      expect(await page.locator('.catalog-card').count()).toBe(catalog.length);
      expect(await card.getAttribute('open')).not.toBeNull();
    }
  });

  it('ignores unknown course slugs and keeps the normal catalog (#519)', async () => {
    await open({ path: '/?course=%5Bunknown', routes: { '/api/catalog': catalog } });
    await page.getByText('25 of 55 courses', { exact: true }).waitFor();
    expect(await page.locator('.catalog-card[open]').count()).toBe(0);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  it('copies a clean course URL using the keyboard (#519)', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    try {
      await open({ path: '/?campaign=example#topics', routes: { '/api/catalog': catalog } });
      const card = page.locator('#catalog-first .catalog-card').first();
      await card.locator('summary').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const copy = card.getByRole('button', { name: 'Copy link', exact: true });
      expect(await copy.count()).toBe(1);
      expect(await copy.evaluate((el) => el === document.activeElement)).toBe(true);
      await page.keyboard.press('Enter');
      const feedback = card.getByRole('status');
      await feedback.getByText('Link copied.', { exact: true }).waitFor();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(origin + '/?course=sample-0');

      await page.evaluate(() => {
        navigator.clipboard.writeText = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'));
      });
      await page.keyboard.press('Space');
      await feedback.getByText(/Could not copy/).waitFor();
      expect(await feedback.textContent()).toContain(origin + '/?course=sample-0');
    } finally {
      await page.context().clearPermissions();
    }
  });

  it('returns dictation to the named input with keyboard guidance (#469)', async () => {
    await open({ speech: true });
    await start();
    await page.getByRole('button', { name: 'Dictate your answer' }).click();
    await page.evaluate(() => {
      window.recognition.onresult({ results: [[{ transcript: 'A spoken answer' }]] });
      window.recognition.onend();
    });
    expect.soft(await focused()).toBe('lesson-input');
    expect(await page.getByRole('textbox', { name: 'Your answer' }).inputValue()).toBe('A spoken answer');
    expect(await page.locator('#lesson-voice-status[role="status"]').textContent()).toMatch(/press Enter/i);
  });

  it.each(['light', 'dark'])('meets text contrast in the %s theme during lesson preparation and signup (#469)', async (scheme) => {
    const ratio = (selector) => page.locator(selector).evaluate((el) => {
      const channels = (color) => color.match(/[\d.]+/g).map(Number);
      const luminance = (rgb) => rgb.slice(0, 3).map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
      const foreground = channels(getComputedStyle(el).color);
      let background;
      for (let node = el; node; node = node.parentElement) {
        const color = channels(getComputedStyle(node).backgroundColor);
        if (color[3] !== 0) { background = color; break; }
      }
      const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
      return (lighter + 0.05) / (darker + 0.05);
    });
    const pending = Promise.withResolvers();
    try {
      await open({ routes: { '/api/lesson': () => pending.promise } });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await startButton().click();
      await shown('#lesson-loading');
      expect(await page.locator('html').evaluate((el) => getComputedStyle(el).colorScheme)).toBe('light dark');
      expect(await ratio('#lesson-loading-detail')).toBeGreaterThanOrEqual(4.5);
      pending.resolve(question('First question?', 0, 1));
      await shown('#lesson-input');
      expect(await ratio('#lesson-prompt .lesson-msg')).toBeGreaterThanOrEqual(4.5);
      expect(await ratio('#btn-lesson-answer')).toBeGreaterThanOrEqual(4.5);
      await page.route('**/api/account', (route) => route.fulfill({ json: { available: true, user: null } }));
      await page.goto(origin + '/login.html?mode=signup');
      await page.getByRole('button', { name: 'Create account' }).click();
      await shown('#email-error');
      expect(await ratio('#email-error')).toBeGreaterThanOrEqual(4.5);
      expect(await ratio('#auth-submit')).toBeGreaterThanOrEqual(4.5);
    } finally {
      pending.resolve(question('First question?', 0, 1));
    }
  });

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
    expect(await page.title()).toBe('OpenTutor — Create your account');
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
    expect(await focused()).toBe('lesson-prompt');
    const first = await page.textContent('#lesson-progress');
    await submit('#lesson-input', 'My answer');
    await page.getByText('Second question?', { exact: true }).waitFor();
    expect(await focused()).toBe('lesson-prompt');
    const second = await page.textContent('#lesson-progress');
    await page.click('#lesson-more-summary');
    await page.click('#btn-lesson-deeper');
    await page.getByText('Deeper question?', { exact: true }).waitFor();
    expect(await focused()).toBe('lesson-prompt');
    const deeper = await page.textContent('#lesson-progress');
    await submit('#lesson-input', 'Try this');
    await page.getByText('Try again with this clue.', { exact: true }).waitFor();
    expect(await focused()).toBe('lesson-prompt');
    const retry = await page.textContent('#lesson-progress');
    expect([first, second, deeper, retry]).toEqual(['Step 1', 'Step 2', 'Step 2', 'Step 2']);
  });

  // #616: the shared lesson turn answers the page, so the reload restores what the server saved.
  it.each([
    ['a step advance', 'Telling time from the sky', '<assessment>{"score":0.9}</assessment>Right, the sky keeps time.\n\nWhat is a shadow clock?', 'What is a shadow clock?'],
    ['a retry', 'The Moon never moves.', '<assessment>{"score":0.1,"clue":"Look at what moves across the sky each day."}</assessment>', 'Look at what moves across the sky each day.'],
  ])('restores collapsed Earlier turns after reload and Continue, following %s (#616)', async (_case, answer, tutorReply, shownAfter) => {
    const root = tmpRoot('ot-616-');
    const dir = path.join(root, 'skills/tutor/domains', slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
      topic: 'Game Theory', lessons: [{ lesson: 1, title: 'Games', status: 'pending', concepts: ['shadow clocks'] }],
    }));
    const state = new TutorStore(root);
    const plan = {
      retrieval: 'What is celestial timekeeping?', diagnostic: 'What is a shadow clock?',
      followUp: 'Calculate the shadow angle.', application: 'How would you apply it?',
    };
    const generate = async (system) => ({
      text: system.includes('## Lesson Planner') ? JSON.stringify(plan) : tutorReply,
    });
    const ctx = { state, skills: new Map(), getAdapter: async () => ({ generate }) };
    let inFlight = false;
    try {
      await open({ routes: {
        '/api/lesson': async (request) => {
          const { status, body } = await lessonTurn(ctx, { ...request.postDataJSON(), topicSlug: slug });
          inFlight = !body.done;
          return status === 200 ? body : { __status: status, body };
        },
        '/api/user': () => ({ hasProfile: true, onboarded: true, welcome: {
          name: 'Aisha', courses: [inFlight ? { ...course, inFlight: { day: 1, step: 1, title: 'Games' } } : course],
        } }),
      } });
      await start();
      await page.getByText('What is celestial timekeeping?', { exact: false }).first().waitFor();
      await submit('#lesson-input', answer);
      await page.locator('#lesson-prompt').getByText(shownAfter, { exact: false }).waitFor();
      expect(await page.locator('#lesson-history').isVisible()).toBe(true);

      await page.reload({ waitUntil: 'domcontentloaded' });
      expect(await startButton().textContent({ timeout: 3000 })).toBe('▶ Continue');
      await start();
      await page.locator('#lesson-prompt').getByText(shownAfter, { exact: false }).waitFor();
      const history = page.locator('#lesson-history');
      expect(await history.isVisible()).toBe(true);
      expect(await history.evaluate((el) => el.open)).toBe(false);
      await history.locator('summary').click();
      const turns = await page.locator('#lesson-conversation').ariaSnapshot();
      expect(turns).toContain('Tutor:');
      expect(turns).toContain('What is celestial timekeeping?');
      expect(turns).toContain(`You: ${answer}`);
    } finally {
      state.close();
    }
  });

  it('describes Go deeper while the turn is pending', async () => {
    const pending = Promise.withResolvers();
    try {
      await open({ routes: { '/api/lesson': (request) => request.postDataJSON().answer
        ? pending.promise : question('First question?', 0, 3) } });
      await start();
      await page.click('#lesson-more-summary');
      await page.click('#btn-lesson-deeper');
      expect.soft(await focused()).toBe('lesson-status');
      expect.soft(await page.textContent('#lesson-status')).toBe('Opening a deeper question…');
      expect(await page.textContent('#companion-says')).toMatch(/deeper/i);
    } finally {
      pending.resolve(question('Deeper question?', 0, 4));
    }
  });

  it('keeps the recovery instructions and action together after a failed lesson answer (#469)', async () => {
    const recovery = Promise.withResolvers();
    try {
      await open();
      await page.route('**/api/lesson', (route) => {
        const body = route.request().postDataJSON();
        if (body.recover) return recovery.promise.then((data) => route.fulfill({ json: data }));
        if (body.answer) return route.fulfill({ status: 503, json: { error: 'Try again when connected.' } });
        return route.fallback();
      });
      await start();
      await submit('#lesson-input', 'My answer');
      const action = page.getByRole('button', { name: 'Check answer' });
      await action.waitFor();
      expect.soft(await focused()).toBe('btn-lesson-recover');
      expect(await action.getAttribute('aria-describedby')).toBe('lesson-status');
      await action.click();
      expect.soft(await focused()).toBe('lesson-status');
      expect(await page.locator('#lesson-status[role="status"]').textContent()).toBe('Checking saved lesson…');
      recovery.resolve({ recovery: 'ready' });
      await page.waitForFunction(() => document.querySelector('#lesson-status').textContent.includes('send it again'));
      expect(await focused()).toBe('lesson-input');
      expect(await page.locator('#lesson-input').inputValue()).toBe('My answer');
    } finally {
      recovery.resolve({ recovery: 'ready' });
    }
  });

  it('exposes the interrupted tutor preview described by the recovery status (#517)', async () => {
    await open();
    await page.route('**/api/lesson', (route) => {
      const { answer, recover } = route.request().postDataJSON();
      if (recover) return route.fulfill({ json: { recovery: 'ready' } });
      if (!answer) return route.fallback();
      return route.fulfill({
        contentType: 'text/event-stream',
        body: 'event: token\ndata: "Here is the start of the reply."\n\n',
      });
    });
    await start();
    await submit('#lesson-input', 'My answer');
    const recovery = page.getByRole('button', { name: 'Check answer' });
    await recovery.waitFor();
    expect(await page.locator('#lesson-status').textContent()).toContain('The preview below is incomplete.');
    const preview = page.locator('#lesson-preview');
    expect(await preview.isVisible()).toBe(true);
    expect.soft(await preview.ariaSnapshot()).toContain('Here is the start of the reply.');
    await recovery.click();
    await preview.waitFor({ state: 'hidden' });
    expect(await preview.getAttribute('aria-hidden')).toBe('true');
  });

  it('identifies the speakers in the lesson prompt and expanded history (#517)', async () => {
    await open({ routes: { '/api/lesson': (request) => request.postDataJSON().answer
      ? question('Second question?', 1, 3)
      : question('First question?', 0, 3) } });
    await start();
    expect.soft(await page.locator('#lesson-prompt').ariaSnapshot()).toContain('Tutor: First question?');
    await submit('#lesson-input', 'My answer');
    await page.getByText('Second question?', { exact: true }).waitFor();
    await page.locator('#lesson-history summary').click();
    expect(await page.locator('#lesson-conversation').ariaSnapshot()).toContain('Tutor: First question? You: My answer');
  });

  it('leaves an all-skip lesson without a completion celebration', async () => {
    await open({ routes: { '/api/lesson': (request) => request.postDataJSON().answer
      ? question('All questions were skipped.', 1, 1, { done: true, skipped: true })
      : question('First question?', 0, 1) } });
    await start();
    await page.click('#lesson-more-summary');
    await page.click('#btn-lesson-skip');
    await page.getByText('All questions were skipped.', { exact: true }).waitFor();
    expect(await focused()).toBe('lesson-prompt');
    expect(await page.locator('#lesson-prompt').getAttribute('aria-atomic')).toBe('true');
    expect(await page.locator('.lesson-celebration').count()).toBe(0);
    expect(await page.locator('#stats-line').isVisible()).toBe(false);
  });

  it('stops announcing the whole closing reply when the streak arrives late (#497)', async () => {
    await open({ routes: {
      '/api/lesson': (request) => request.postDataJSON().answer
        ? question('Well done.', 1, 1, { done: true })
        : question('First question?', 0, 1),
      '/api/progress': () => ({ active_topics: [slug], streak: 3 }),
    } });
    await start();
    await submit('#lesson-input', 'My answer');
    await page.getByText('3 days in a row', { exact: false }).waitFor();
    expect(await page.locator('#lesson-prompt').getAttribute('aria-atomic')).toBe('false');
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
    await page.click('#lesson-more-summary');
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
      expect.soft(await focused()).toBe('lesson-loading');
      expect(message).toMatch(/Preparing your lesson.*can take a few seconds/s);
      await page.clock.runFor(5000);
      expect(await page.locator('#lesson-loading-detail[role="status"]').textContent()).toMatch(/Still planning/);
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

  it('never flashes first-lesson copy while saved progress is still loading (#562)', async () => {
    const cases = [
      {
        name: 'fresh account',
        progress: { active_topics: [], topics: [], history: [], streak: 0 },
        user: { hasProfile: false, onboarded: false, welcome: { name: 'Ada', courses: [] } },
        check: async () => {
          await shown('#onboarding-overlay');
        },
      },
      {
        name: 'unfinished lesson',
        progress: { active_topics: [slug], topics: [{ slug, completed: 0, total: 5, scheduledReviews: 0 }], history: [], streak: 0 },
        user: {
          hasProfile: true,
          onboarded: true,
          welcome: {
            name: 'Ada',
            courses: [{ slug, topic: 'Game Theory', completed: 0, total: 5, inFlight: { day: 1, step: 1, title: 'Cooperation' } }],
          },
        },
        check: async () => {
          await shown('#welcome-courses .primary');
          expect(await page.textContent('#welcome-courses .primary')).toBe('▶ Continue');
          expect(await page.textContent('#welcome-courses')).toContain('step 2 in lesson 1');
          expect(await page.textContent('#btn-next')).toBe('Continue lesson');
        },
      },
      {
        name: 'completed lesson',
        progress: { active_topics: [slug], topics: [{ slug, completed: 1, total: 5, scheduledReviews: 0 }], history: [{ topic: slug, day: 1 }], streak: 1 },
        user: {
          hasProfile: true,
          onboarded: true,
          welcome: {
            name: 'Ada',
            courses: [{ slug, topic: 'Game Theory', completed: 1, total: 5, next: { day: 2, title: 'Equilibrium' } }],
          },
        },
        check: async () => {
          await shown('#welcome-courses .primary');
          expect(await page.textContent('#welcome-courses .primary')).toBe('▶ Next lesson');
          expect(await page.textContent('#btn-next')).toBe('Next lesson');
        },
      },
      {
        name: 'unfinished lesson plus due review',
        progress: { active_topics: [slug], topics: [{ slug, completed: 1, total: 5, scheduledReviews: 2 }], history: [{ topic: slug, day: 1 }], streak: 1 },
        user: {
          hasProfile: true,
          onboarded: true,
          welcome: {
            name: 'Ada',
            courses: [{ slug, topic: 'Game Theory', completed: 1, total: 5, inFlight: { day: 2, step: 1, title: 'Equilibrium' } }],
          },
        },
        check: async () => {
          await shown('#welcome-courses .primary');
          expect(await page.textContent('#welcome-courses .primary')).toBe('▶ Continue');
          expect(await page.locator('#btn-review').isVisible()).toBe(true);
          expect(await page.locator('#btn-review').isDisabled()).toBe(true);
          expect(await page.getAttribute('#btn-review', 'title')).toMatch(/Continue your lesson/i);
        },
      },
    ];

    for (const c of cases) {
      let releaseUser;
      const userGate = new Promise((resolve) => { releaseUser = resolve; });
      let userRequested;
      const gotUserReq = new Promise((resolve) => { userRequested = resolve; });
      await open({
        routes: {
          '/api/progress': c.progress,
          '/api/user': async () => {
            userRequested();
            await userGate;
            return c.user;
          },
        },
      });
      await gotUserReq;
      // While /api/user is in flight, no first-lesson copy or premature Next/Review actions appear.
      expect(await page.textContent('#empty-title'), c.name).toBe('Loading your progress…');
      expect(await page.locator('#btn-next').isVisible(), c.name).toBe(false);
      expect(await page.locator('#btn-review').isVisible(), c.name).toBe(false);
      releaseUser();
      await c.check();
    }
  });

  it('reveals Next immediately on explicit course switch and avoids first-lesson copy if /api/user fails (#562)', async () => {
    const second = { slug: 'bayesian-thinking', topic: 'Bayesian Thinking', completed: 0, total: 10, next: { day: 1, title: 'Priors' } };
    let releaseUser;
    const userGate = new Promise((resolve) => { releaseUser = resolve; });
    await open({
      routes: {
        '/api/progress': { active_topics: [slug, second.slug], topics: [{ slug, completed: 0, total: 5 }, { slug: second.slug, completed: 0, total: 10 }], history: [], streak: 0 },
        '/api/topics': [course, second],
        '/api/user': async () => {
          await userGate;
          return { __status: 500, body: { error: 'unavailable' } };
        },
      },
    });
    await page.locator('#active-topic option[value="bayesian-thinking"]').waitFor({ state: 'attached' });
    expect(await page.textContent('#empty-title')).toBe('Loading your progress…');
    expect(await page.locator('#btn-next').isVisible()).toBe(false);

    // Explicit course selection while /api/user is pending should immediately reveal Next.
    await page.getByRole('button', { name: 'Courses', exact: true }).click();
    await page.locator('#active-topic').selectOption(second.slug);
    await shown('#btn-next');
    expect(await page.locator('#btn-next').isVisible()).toBe(true);
    releaseUser();

    // Fresh load where /api/user fails must show neutral copy, never first-lesson copy.
    await open({
      routes: {
        '/api/progress': { active_topics: [slug], topics: [{ slug, completed: 0, total: 5 }], history: [], streak: 0 },
        '/api/user': { __status: 500, body: { error: 'unavailable' } },
      },
    });
    await shown('#btn-next');
    expect(await page.textContent('#empty-title')).toBe('Ready to learn?');
  });

  it('supports Surprise me, level pills, and collapsible Quiet Studio sidebar (Phase 3)', async () => {
    const courses = [
      { slug: 'game-theory', topic: 'Game Theory', level: 'intermediate', completed: 2, total: 10 },
      { slug: 'bread-chemistry', topic: 'Bread Chemistry', level: 'beginner', completed: 0, total: 12 },
      { slug: 'kessler-syndrome', topic: 'Kessler Syndrome', level: 'advanced', completed: 0, total: 8 },
    ];
    await page.setViewportSize({ width: 1200, height: 800 });
    try {
      await open({
        routes: {
          '/api/progress': { active_topics: ['game-theory'], topics: [{ slug: 'game-theory', completed: 2, total: 10 }], history: [], streak: 2 },
          '/api/topics': courses,
        },
      });
      await page.locator('#sidebar-courses .sidebar-course-btn').first().waitFor();
      expect(await page.locator('#sidebar-courses .sidebar-course-btn').textContent()).toContain('Game Theory');
      await page.locator('#btn-sidebar-toggle').click();
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('sidebar-collapsed'))).toBe(true);
      await page.locator('#btn-sidebar-toggle').click();
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('sidebar-collapsed'))).toBe(false);

      await page.getByRole('button', { name: 'Courses', exact: true }).click();
      await page.locator('#topic-level-filter button[data-level="beginner"]').click();
      expect(await page.locator('#topic-list').textContent()).toContain('Bread Chemistry');
      expect(await page.locator('#topic-list').textContent()).not.toContain('Kessler Syndrome');

      await page.locator('#btn-surprise-course').click();
      expect(await page.locator('#topic-results-status').textContent()).toMatch(/Shuffled for curiosity/i);
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });

  it('keeps answering primary, Hint visible, and groups Show me / Skip / Go deeper under an accessible More menu on mobile (#561)', async () => {
    await open({ routes: {
      '/api/lesson': (request) => request.postDataJSON().answer
        ? question('Nice reasoning.', 1, 2, { done: true })
        : question('What makes cooperation stick?', 0, 2, { askConfidence: true }),
    } });
    await start();

    // Primary order: answer input & Send appear before optional confidence, Hint, and More.
    const order = await page.evaluate(() => {
      const ids = ['lesson-input', 'btn-lesson-answer', 'confidence', 'btn-lesson-hint', 'lesson-more'];
      const rects = ids.map((id) => document.getElementById(id).getBoundingClientRect().top);
      return rects;
    });
    expect(order[0]).toBeLessThanOrEqual(order[1] + 5);
    expect(order[1]).toBeLessThan(order[2]);
    expect(order[2]).toBeLessThan(order[3]);

    // Hint is immediately visible; More starts closed hiding Show me / Skip / Go deeper.
    expect(await page.locator('#btn-lesson-hint').isVisible()).toBe(true);
    expect(await page.locator('#lesson-more').evaluate((el) => el.open)).toBe(false);
    expect(await page.locator('#btn-lesson-visual').isVisible()).toBe(false);
    expect(await page.locator('#btn-lesson-skip').isVisible()).toBe(false);
    expect(await page.locator('#btn-lesson-deeper').isVisible()).toBe(false);

    // Keyboard users can open More, see all 3 actions, dismiss with Escape, and answer.
    await page.locator('#lesson-more-summary').focus();
    await page.keyboard.press('Enter');
    expect(await page.locator('#lesson-more').evaluate((el) => el.open)).toBe(true);
    expect(await page.locator('#btn-lesson-visual').isVisible()).toBe(true);
    expect(await page.locator('#btn-lesson-skip').isVisible()).toBe(true);
    expect(await page.locator('#btn-lesson-deeper').isVisible()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await page.locator('#lesson-more').evaluate((el) => el.open)).toBe(false);
    expect(await focused()).toBe('lesson-more-summary');

    await submit('#lesson-input', 'Repeated interaction builds trust');
    await page.getByText('Nice reasoning.', { exact: true }).waitFor();
  });

  it('shows Main Tutor thread, Workstreams sidebar, and active thread header on desktop and mobile (Chat Step 1)', async () => {
    const courses = [
      { slug: 'game-theory', topic: 'Game Theory', level: 'intermediate', completed: 2, total: 10 },
      { slug: 'bread-chemistry', topic: 'Bread Chemistry', level: 'beginner', completed: 0, total: 12 },
    ];
    await page.setViewportSize({ width: 1200, height: 800 });
    try {
      await open({
        routes: {
          '/api/progress': { active_topics: ['game-theory', 'bread-chemistry'], topics: [{ slug: 'game-theory', completed: 2, total: 10 }, { slug: 'bread-chemistry', completed: 0, total: 12 }], history: [], streak: 2 },
          '/api/topics': courses,
          '/api/lesson': () => question('First bread question?', 0, 3),
        },
      });
      await page.locator('#sidebar-courses .sidebar-course-btn').first().waitFor();
      expect(await page.locator('#btn-ask').textContent()).toContain('✦ Tutor');
      expect(await page.locator('#sidebar-courses .sidebar-courses-label').textContent()).toBe('Workstreams');
      expect(await page.locator('#btn-new-workstream').isVisible()).toBe(true);
      expect(await page.locator('#thread-header').isVisible()).toBe(true);
      expect(await page.locator('#thread-title').textContent()).toBe('Game Theory');

      // Open Main Tutor thread, then switch directly to Bread Chemistry workstream.
      await page.click('#btn-ask');
      expect(await page.locator('#chat-title').textContent()).toBe('✦ Tutor');
      await page.locator('#sidebar-courses .sidebar-course-btn[data-slug="bread-chemistry"]').click();
      await page.getByText('First bread question?', { exact: true }).waitFor();
      expect(await page.locator('#thread-title').textContent()).toBe('Bread Chemistry');
      expect(await page.locator('#view-chat').evaluate((el) => el.open)).toBe(false);
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }

    // Verify compact mobile header and thread header at 390px.
    expect(await page.locator('#btn-ask').isVisible()).toBe(true);
    expect(await page.locator('.sidebar-tutor-sub').isVisible()).toBe(false);
    expect(await page.locator('#thread-header').isVisible()).toBe(true);
    expect(await page.locator('#btn-thread-tutor').isVisible()).toBe(false);
  });

  it('orders earlier turns chronologically above the current prompt with a sticky composer on desktop (Chat Step 2)', async () => {
    await page.setViewportSize({ width: 1200, height: 800 });
    try {
      await open({ routes: {
        '/api/lesson': (request) => request.postDataJSON().answer
          ? question('Second question?', 1, 3)
          : question('First question?', 0, 3),
      } });
      await start();
      await submit('#lesson-input', 'My first answer');
      await page.getByText('Second question?', { exact: true }).waitFor();

      const layout = await page.evaluate(() => {
        const historyTop = document.getElementById('lesson-history').getBoundingClientRect().top;
        const promptTop = document.getElementById('lesson-prompt').getBoundingClientRect().top;
        const inputTop = document.getElementById('lesson-input-area').getBoundingClientRect().top;
        const position = getComputedStyle(document.getElementById('lesson-input-area')).position;
        return { historyTop, promptTop, inputTop, position };
      });
      expect(layout.historyTop).toBeLessThan(layout.promptTop);
      expect(layout.promptTop).toBeLessThan(layout.inputTop);
      expect(layout.position).toBe('sticky');
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });

  it('persists Main Tutor chat in the same tab and offers one-tap workstream cards (Chat Step 3)', async () => {
    const routes = {
      '/api/progress': { active_topics: ['game-theory'], topics: [{ slug: 'game-theory', completed: 2, total: 10, due: 0 }], history: [], streak: 2 },
      '/api/chat': () => ({ reply: 'Try starting with Nash equilibrium today.' }),
      '/api/lesson': () => question('Ready for Nash equilibrium?', 0, 3),
    };
    await open({ routes });
    await page.click('#btn-ask');
    expect(await page.locator('.chat-workstream-card[data-slug="game-theory"]').textContent()).toContain('Open Game Theory');
    await submit('#chat-input', 'What should I study today?');
    await page.getByText('Try starting with Nash equilibrium today.', { exact: true }).waitFor();

    // Reloading in the same tab restores #chat and the Main Tutor history without another /api/chat call.
    await page.reload();
    await page.getByText('Try starting with Nash equilibrium today.', { exact: true }).waitFor();

    // Clicking the workstream action card jumps straight into the Game Theory lesson.
    await page.locator('.chat-workstream-card[data-slug="game-theory"]').click();
    await page.getByText('Ready for Nash equilibrium?', { exact: true }).waitFor();
    expect(await page.locator('#view-chat').evaluate((el) => el.open)).toBe(false);
  });

  it('provides a mobile slide-over Threads drawer to switch between Main Tutor and workstreams (Chat Step 4)', async () => {
    await open({
      routes: {
        '/api/progress': { active_topics: ['game-theory', 'bread-chemistry'], topics: [{ slug: 'game-theory', completed: 2, total: 10 }, { slug: 'bread-chemistry', completed: 1, total: 12 }], history: [], streak: 2 },
        '/api/lesson': () => question('Why does gluten form?', 0, 3),
      },
    });
    await page.locator('#btn-mobile-threads').waitFor();
    expect(await page.locator('#btn-mobile-threads').isVisible()).toBe(true);

    // Open mobile Threads drawer, verify Tutor + workstreams, dismiss with Escape.
    await page.click('#btn-mobile-threads');
    expect(await page.locator('#view-threads').evaluate((el) => el.open)).toBe(true);
    expect(await page.locator('#btn-drawer-tutor').isVisible()).toBe(true);
    expect(await page.locator('#drawer-courses .sidebar-course-btn[data-slug="bread-chemistry"]').isVisible()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await page.locator('#view-threads').evaluate((el) => el.open)).toBe(false);
    expect(await focused()).toBe('btn-mobile-threads');

    // Reopen drawer and switch directly to Bread Chemistry workstream.
    await page.click('#btn-mobile-threads');
    await page.locator('#drawer-courses .sidebar-course-btn[data-slug="bread-chemistry"]').click();
    await page.getByText('Why does gluten form?', { exact: true }).waitFor();
    expect(await page.locator('#view-threads').evaluate((el) => el.open)).toBe(false);
    expect(await page.locator('#thread-title').textContent()).toBe('Bread Chemistry');
  });

  it('grows the multi-line lesson composer with Shift+Enter and runs one-tap Tutor debrief after completion (#685)', async () => {
    const chatRequests = [];
    let chatAttempts = 0;
    await open({
      routes: {
        '/api/lesson': (request) => {
          const body = request.postDataJSON();
          if (body?.answer) return { lessonId: 'l1', step: 0, totalSteps: 1, done: true, reply: 'Strong equilibrium reasoning.' };
          return { ...question('Why is defection dominant?', 0, 1), teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } };
        },
        '/api/chat': (request) => {
          chatRequests.push(request.postDataJSON());
          chatAttempts += 1;
          if (chatAttempts === 1) return { __status: 500, body: { error: 'Temporary outage' } };
          return { reply: 'Great — we will dial up the challenge next lesson.' };
        },
      },
    });
    await start();

    const beforeHeight = await page.locator('#lesson-input').evaluate((el) => el.getBoundingClientRect().height);
    await page.locator('#lesson-input').click();
    await page.keyboard.type('First point about payoffs.');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('Second point about best responses.');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('Third line of reasoning.');
    const afterHeight = await page.locator('#lesson-input').evaluate((el) => el.getBoundingClientRect().height);
    expect(afterHeight).toBeGreaterThan(beforeHeight);
    expect(await page.locator('#lesson-input').inputValue()).toContain('\n');

    await page.keyboard.press('Enter');
    await page.getByText('Strong equilibrium reasoning.', { exact: true }).waitFor();
    expect(await page.locator('.lesson-celebration button.primary').textContent()).toBe('Next lesson');

    await page.locator('.lesson-debrief-btn').click();
    await page.locator('#chat-debrief-prompts .chat-debrief-chip').first().waitFor();
    expect(await page.locator('#chat-context').textContent()).toContain('Just finished Game Theory');
    expect(await page.locator('#chat-context').textContent()).toContain('Dr. Elena Rostova');
    expect(await page.locator('#chat-debrief-prompts .chat-debrief-chip').count()).toBe(3);

    // An unsent draft in #chat-input stays intact, and a 5xx debrief failure restores the starter chips.
    await page.locator('#chat-input').fill('Draft note to keep');
    await page.locator('#chat-debrief-prompts .chat-debrief-chip').first().click();
    await page.getByText('Error: Temporary outage', { exact: true }).waitFor();
    expect(await page.locator('#chat-input').inputValue()).toBe('Draft note to keep');
    expect(await page.locator('#chat-debrief-prompts').isHidden()).toBe(false);

    // Retrying succeeds, preserves the draft, and keeps starter chips hidden when reopening Check in with Tutor.
    await page.locator('#chat-debrief-prompts .chat-debrief-chip').first().click();
    await page.getByText('Great — we will dial up the challenge next lesson.', { exact: true }).waitFor();
    expect(await page.locator('#chat-input').inputValue()).toBe('Draft note to keep');
    expect(chatRequests).toHaveLength(2);
    expect(chatRequests[1].history.at(-1).content).toContain('Just finished Game Theory');
    expect(chatRequests[1].history.at(-1).content).toContain('Dr. Elena Rostova');
    expect(await page.locator('#chat-debrief-prompts').isHidden()).toBe(true);

    await page.keyboard.press('Escape');
    await page.locator('.lesson-debrief-btn').click();
    expect(await page.locator('#chat-debrief-prompts').isHidden()).toBe(true);
  });

  it('shows welcome card progress, live char counter, earlier-turns count, and final-course Tutor handoff (#687)', async () => {
    let step = 0;
    await open({
      routes: {
        '/api/user': {
          hasProfile: true,
          onboarded: true,
          welcome: {
            name: 'Aisha',
            courses: [{ slug, topic: 'Game Theory', completed: 5, total: 10, next: { day: 6, title: 'Signaling' }, inFlight: null }],
          },
        },
        '/api/lesson': (request) => {
          const body = request.postDataJSON();
          if (body?.answer && step === 0) {
            step = 1;
            return { ...question('Last course question?', 1, 2), done: false };
          }
          if (body?.answer) {
            return { lessonId: 'l1', step: 1, totalSteps: 2, done: true, nextTopics: [], reply: 'Course complete!' };
          }
          return { ...question('First question?', 0, 2), teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } };
        },
      },
    });

    await shown('#welcome-courses li[data-progress="50"]');
    expect(await page.locator('#welcome-courses li').first().evaluate((el) => el.style.getPropertyValue('--course-progress'))).toBe('50%');

    await start();
    expect(await page.locator('#lesson-history-summary').textContent()).toBe('Earlier turns');

    // Live character counter stays hidden below 80%, warns at >=80%, and highlights over limit.
    await page.locator('#lesson-input').fill('x'.repeat(3500));
    expect(await page.locator('#lesson-char-count').isVisible()).toBe(true);
    expect(await page.locator('#lesson-char-count').textContent()).toBe('3,500 / 4,000');

    await page.locator('#lesson-input').fill('x'.repeat(4005));
    expect(await page.locator('#lesson-char-count').evaluate((el) => el.classList.contains('is-over-limit'))).toBe(true);

    // Submitting a normal answer advances, clears the counter, and updates Earlier turns count.
    await submit('#lesson-input', 'Signals must be costly to fake.');
    await page.getByText('Last course question?', { exact: true }).waitFor();
    expect(await page.locator('#lesson-char-count').isHidden()).toBe(true);
    expect(await page.locator('#lesson-history-summary').textContent()).toBe('Earlier turns (2)');

    // Final-course completion with empty nextTopics offers Check in with Tutor.
    await submit('#lesson-input', 'Separating equilibrium holds.');
    await page.getByText('Course complete!', { exact: true }).waitFor();
    await page.locator('.lesson-debrief-btn').click();
    await page.locator('#chat-debrief-prompts .chat-debrief-chip').first().waitFor();
    expect(await page.locator('#chat-context').textContent()).toContain('Just finished Game Theory');
  });

  it('renders Concept Cards with watchOut, styled callouts/spoilers, and closing Memory Cards with SM-2 intervals (#693)', async () => {
    let step = 0;
    const explainer = {
      paragraph: 'A Nash equilibrium holds when no player improves their payoff by switching alone.',
      keyPoints: [
        'Hold other choices fixed.',
        'Check unilateral switches for every player.',
        'Stability does not guarantee joint optimality.',
      ],
      watchOut: 'Mutual stability can still trap both players in a worse outcome.',
    };
    await open({
      routes: {
        '/api/lesson': (request) => {
          const body = request.postDataJSON();
          if (body?.answer && step === 0) {
            step = 1;
            return {
              ...question(
                'Good instinct.\n\n:::key Core test\nNo player wants to move alone.\n:::\n\nQuick check: ||both defect|| is stable.\n\nHow does that apply to two competing cafes?',
                1,
                2,
              ),
              explainer,
            };
          }
          if (body?.answer) {
            return {
              lessonId: 'l1',
              step: 2,
              totalSteps: 2,
              done: true,
              lesson: { day: 1, title: 'Nash Equilibrium', module: 'Foundations', concepts: ['Nash equilibrium', 'best response'] },
              reply: 'You nailed the unilateral-switch test.',
              memoryCard: {
                title: 'Nash Equilibrium',
                concepts: ['Nash equilibrium', 'best response'],
                ...explainer,
              },
              retention: (() => {
                const offsetDate = (days) => {
                  const dt = new Date();
                  dt.setDate(dt.getDate() + days);
                  const pad = (n) => String(n).padStart(2, '0');
                  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
                };
                return [
                  { concept: 'Nash equilibrium', status: 'learning', interval: 3, nextReview: offsetDate(3), reps: 2, streak: 2, quality: 'easy' },
                  { concept: 'best response', status: 'new', interval: 1, nextReview: offsetDate(1), reps: 0, streak: 0 },
                  { concept: 'dominant strategy', status: 'learning', interval: 3, nextReview: offsetDate(-2), reps: 1, streak: 1 },
                ];
              })(),
            };
          }
          return question('Two firms set prices at once. When is an outcome stable?', 0, 2);
        },
      },
    });

    await start();
    await submit('#lesson-input', 'When neither firm gains by changing alone.');

    // Concept Card, callout block, and spoiler reveal render inside the tutor turn.
    await page.locator('.lesson-explainer .lesson-card-eyebrow').waitFor();
    expect(await page.locator('.lesson-explainer .lesson-card-eyebrow').textContent()).toBe('Concept card');
    expect(await page.locator('.lesson-explainer .lesson-card-watchout').textContent()).toContain('Mutual stability can still trap both players');
    expect(await page.locator('.md-callout-key .md-callout-title').textContent()).toBe('Core test');
    await page.locator('.md-answer summary').click();
    expect(await page.locator('.md-answer').evaluate((el) => el.open)).toBe(true);

    // Completing the lesson displays the Memory Card with SM-2 review intervals and Key takeaway above Lesson complete.
    await submit('#lesson-input', 'Both cafes cut prices because cutting alone grabs foot traffic.');
    await page.locator('.lesson-memory-card').waitFor();
    expect(await page.locator('.memory-card-badge').textContent()).toBe('Schedule updated');
    const pills = await page.locator('.memory-retention-row').allTextContents();
    expect(pills).toEqual(['Nash equilibriumNext in 3 days', 'best responseReview tomorrow', 'dominant strategyDue now']);
    expect(await page.locator('.memory-card-details').evaluate((el) => el.open)).toBe(true);
    expect(await page.locator('.memory-card-body').textContent()).toContain(explainer.paragraph);
  });

  it('launches targeted concept reviews from the home Memory Deck and calibrates intervals with 1-tap recall buttons (#697)', async () => {
    const offsetDate = (days) => {
      const dt = new Date();
      dt.setDate(dt.getDate() + days);
      const pad = (n) => String(n).padStart(2, '0');
      return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    };
    const seenRequests = [];
    await open({
      routes: {
        '/api/progress': () => ({
          active_topics: ['game-theory'],
          history: [{ topic: 'game-theory', at: new Date().toISOString() }],
          streak: 2,
          lessonsThisWeek: 3,
          memoryDeck: {
            total: 4,
            due: 2,
            mastered: 1,
            dueCards: [
              { topicSlug: 'game-theory', topic: 'Game Theory', concept: 'Pareto efficiency', interval: 3, nextReview: offsetDate(-1), reps: 2, streak: 2 },
              { topicSlug: 'game-theory', topic: 'Game Theory', concept: 'Nash equilibrium', interval: 1, nextReview: offsetDate(0), reps: 1, streak: 1 },
            ],
          },
          topics: [{ slug: 'game-theory', topic: 'Game Theory', completed: 2, total: 5, percent: 40, scheduledReviews: 2 }],
        }),
        '/api/lesson': (request) => {
          const body = request.postDataJSON();
          seenRequests.push(body);
          if (body?.rateRecall) {
            const { concept, rating } = body.rateRecall;
            if (rating === 'easy') {
              return { ok: true, retention: { concept, status: 'learning', interval: 5, nextReview: offsetDate(5), reps: 2, streak: 2, rating } };
            }
            return { ok: true, retention: { concept, status: 'relearning', interval: 1, nextReview: offsetDate(1), reps: 2, streak: 0, rating } };
          }
          if (body?.answer) {
            return {
              lessonId: 'rev-1',
              step: 1,
              totalSteps: 1,
              done: true,
              lesson: { day: 1, title: 'Review: Pareto efficiency', module: 'Foundations', concepts: ['Pareto efficiency'], review: true },
              reply: 'Clear transfer — Pareto efficiency asks whether anyone can gain without hurting someone else.',
              retention: [
                { concept: 'Pareto efficiency', status: 'learning', interval: 3, nextReview: offsetDate(3), reps: 2, streak: 2, quality: 'easy' },
              ],
            };
          }
          return {
            ...question('Two traders can swap goods so both gain. Is the current allocation Pareto efficient?', 0, 1),
            lessonId: 'rev-1',
            lesson: { day: 1, title: 'Review: Pareto efficiency', module: 'Foundations', concepts: ['Pareto efficiency'], review: true },
          };
        },
      },
    });

    await page.locator('#memory-deck .memory-deck-card').first().waitFor();
    expect(await page.locator('#memory-deck .memory-deck-summary').textContent()).toBe('2 cards due · 1 mastered · 4 total');
    await page.locator('#memory-deck .memory-deck-card').first().click();

    await shown('#lesson-input');
    expect(seenRequests[0]).toMatchObject({ topicSlug: 'game-theory', review: true, reviewConcept: 'Pareto efficiency' });

    await submit('#lesson-input', 'No, because both traders can improve without making anyone worse off.');
    await page.locator('.lesson-memory-card').waitFor();
    expect(await page.locator('.memory-concept-due').textContent()).toBe('Next in 3 days');

    // Tap Easy -> updates interval badge to 5 days and marks Easy pressed.
    const easyBtn = page.locator('.memory-rating-btn[data-rating="easy"]');
    await easyBtn.click();
    await page.locator('.memory-concept-due', { hasText: 'Next in 5 days' }).waitFor();
    expect(await easyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(await page.locator('.memory-card-badge').textContent()).toBe('Schedule calibrated');

    // Switch to Again -> updates interval badge to Revisit tomorrow and flips pressed state.
    const againBtn = page.locator('.memory-rating-btn[data-rating="again"]');
    await againBtn.click();
    await page.locator('.memory-concept-due', { hasText: 'Revisit tomorrow' }).waitFor();
    expect(await againBtn.getAttribute('aria-pressed')).toBe('true');
    expect(await easyBtn.getAttribute('aria-pressed')).toBe('false');
    expect(seenRequests.filter((r) => r.rateRecall)).toEqual([
      { topicSlug: 'game-theory', rateRecall: { concept: 'Pareto efficiency', rating: 'easy', lessonId: 'rev-1' } },
      { topicSlug: 'game-theory', rateRecall: { concept: 'Pareto efficiency', rating: 'again', lessonId: 'rev-1' } },
    ]);
  });

  it('renders interactive parameterized code-video scenes and multi-node dashboards in Chromium (#699)', async () => {
    const paramScene = {
      axes: { x: [-4, 4], y: [-4, 4], grid: true },
      params: [{ name: 'a', label: 'Amplitude', min: 0.5, max: 3, step: 0.5, value: 1 }],
      objects: [{ id: 'wave', type: 'curve', expression: 'a*sin(x+t)' }],
      timeline: [
        { type: 'create', target: 'wave', caption: 'Drag Amplitude to see the wave stretch.' },
        { type: 'highlight', target: 'wave', caption: 'Higher amplitude doubles the crest height.' },
      ],
    };
    const dashboard = {
      title: 'Thermostat Feedback Loop',
      subtitle: 'Click nodes or switch states to trace the loop.',
      nodes: [
        { id: 'sensor', label: 'Sensor', role: 'input', summary: 'Reads current room temperature.', metric: '21.0 °C', x: 16, y: 50 },
        { id: 'controller', label: 'Controller', role: 'decision', summary: 'Computes the gap from setpoint.', metric: '0.0 °C', x: 50, y: 26 },
        { id: 'heater', label: 'Heater', role: 'process', summary: 'Supplies heat proportional to error.', metric: '12%', x: 84, y: 50 },
      ],
      edges: [
        { from: 'sensor', to: 'controller', label: 'reading', polarity: 'neutral' },
        { from: 'controller', to: 'heater', label: 'drive', polarity: 'positive' },
        { from: 'heater', to: 'sensor', label: 'warmth', polarity: 'negative' },
      ],
      views: [
        {
          id: 'steady',
          label: 'Steady state',
          caption: 'Room is on target; heater idles.',
          activeNodes: ['sensor', 'controller'],
          activeEdges: ['sensor->controller'],
          metrics: { sensor: '21.0 °C', heater: '12%' },
          kpis: [{ label: 'Error', value: '0.0 °C' }],
        },
        {
          id: 'cold',
          label: 'Cold draft',
          caption: 'Room cools; controller ramps heater power.',
          activeNodes: ['sensor', 'controller', 'heater'],
          activeEdges: ['sensor->controller', 'controller->heater'],
          metrics: { sensor: '17.0 °C', heater: '92%' },
          kpis: [{ label: 'Error', value: '+4.0 °C' }],
        },
      ],
    };

    let step = 0;
    await open({
      routes: {
        '/api/lesson': (request) => {
          const body = request.postDataJSON();
          if (body?.answer && step === 0) {
            step = 1;
            return {
              ...question('Now trace what happens when a cold draft hits the room.', 1, 2),
              explainer: {
                paragraph: 'Negative feedback measures error and drives the actuator to cancel it.',
                keyPoints: ['Sensor detects drift.', 'Controller computes error.', 'Heater restores setpoint.'],
              },
              visual: { kind: 'dashboard', dashboard },
            };
          }
          return {
            ...question('How does changing amplitude reshape a sine wave?', 0, 2),
            visual: { kind: 'scene', scene: paramScene },
          };
        },
      },
    });

    await start();
    // Opener renders the interactive code-video scene with slider and scrubber controls.
    await page.locator('.lesson-scene .scene-param-slider').waitFor();
    const curveBefore = await page.locator('.lesson-scene .scene-curve').getAttribute('d');
    await page.locator('.lesson-scene .scene-param-slider').evaluate((el) => {
      el.value = '3';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const curveAfter = await page.locator('.lesson-scene .scene-curve').getAttribute('d');
    expect(curveAfter).not.toBe(curveBefore);
    expect(await page.locator('.lesson-scene .scene-param-value').textContent()).toBe('3.0');
    await page.locator('.lesson-scene .scene-dot').nth(1).click();
    expect(await page.locator('.lesson-scene figcaption').textContent()).toContain('Higher amplitude');

    // Advancing reveals the Concept Card with the interactive multi-node dashboard.
    await submit('#lesson-input', 'Amplitude scales the vertical height of every crest and trough.');
    await page.locator('.lesson-dashboard .dashboard-node[data-node-id="heater"]').waitFor();
    expect(await page.locator('.lesson-dashboard .dashboard-kpi-value').textContent()).toBe('0.0 °C');

    // Keyboard Enter selects Heater and preserves focus on the node instead of dropping to document.body.
    const heaterNode = page.locator('.lesson-dashboard .dashboard-node[data-node-id="heater"]');
    await heaterNode.focus();
    await page.keyboard.press('Enter');
    expect(await page.locator('.lesson-dashboard .dashboard-inspector-name').textContent()).toBe('Heater');
    expect(await page.locator('.lesson-dashboard .dashboard-inspector-summary').textContent()).toContain('Supplies heat');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-node-id'))).toBe('heater');

    // Activating an inspector link chip jumps to the connected node and moves focus cleanly to it.
    await page.locator('.lesson-dashboard .dashboard-link-chip', { hasText: 'Sensor' }).click();
    expect(await page.locator('.lesson-dashboard .dashboard-inspector-name').textContent()).toBe('Sensor');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-node-id'))).toBe('sensor');

    // Switch scenario tab to Cold draft -> KPI, caption, and node metric update live.
    await page.locator('.lesson-dashboard .dashboard-view-btn[data-view-id="cold"]').click();
    expect(await page.locator('.lesson-dashboard .dashboard-kpi-value').textContent()).toBe('+4.0 °C');
    expect(await page.locator('.lesson-dashboard .dashboard-caption').textContent()).toContain('ramps heater power');
    expect(await page.locator('.lesson-dashboard .dashboard-node[data-node-id="heater"] .dashboard-node-metric').textContent()).toBe('92%');
  });

  it('closes Tutor, Courses, and Account menus when clicking outside the window, without closing on inside drags (#701)', async () => {
    await open();
    await page.setViewportSize({ width: 1024, height: 800 });

    const clickOutside = async (selector) => {
      const box = await page.locator(selector).boundingBox();
      expect(box).not.toBeNull();
      // Click on the left backdrop for centered modals, or the top backdrop for full-width bottom sheets (#view-chat).
      const x = box.x >= 16 ? Math.floor(box.x / 2) : Math.floor(box.x + box.width / 2);
      const y = box.x >= 16 ? Math.floor(box.y + box.height / 2) : Math.floor(box.y / 2);
      await page.mouse.click(x, y);
    };

    // Courses modal: dragging from inside to outside keeps it open; clicking outside closes it.
    await page.click('#btn-topics');
    await page.waitForFunction(() => document.querySelector('#view-topics')?.open === true);
    const topicsBox = await page.locator('#view-topics').boundingBox();
    await page.mouse.move(topicsBox.x + 40, topicsBox.y + 40);
    await page.mouse.down();
    await page.mouse.move(Math.max(4, topicsBox.x / 2), topicsBox.y + 40);
    await page.mouse.up();
    expect(await page.locator('#view-topics').evaluate((el) => el.open)).toBe(true);
    await clickOutside('#view-topics');
    await page.waitForFunction(() => document.querySelector('#view-topics')?.open === false);

    // Account modal: clicking outside closes it.
    await page.click('#btn-account');
    await page.waitForFunction(() => document.querySelector('#view-account')?.open === true);
    await clickOutside('#view-account');
    await page.waitForFunction(() => document.querySelector('#view-account')?.open === false);

    // Tutor modal (< 1150px): clicking outside closes it.
    await page.click('#btn-ask');
    await page.waitForFunction(() => document.querySelector('#view-chat')?.open === true);
    await clickOutside('#view-chat');
    await page.waitForFunction(() => document.querySelector('#view-chat')?.open === false);

    // Wide desktop (>= 1150px): non-modal Tutor closes when clicking empty background outside it,
    // while keeping interactive lesson controls usable.
    await page.setViewportSize({ width: 1440, height: 900 });
    await start();
    await page.click('#btn-ask');
    await page.waitForFunction(() => document.querySelector('#view-chat')?.open === true && !document.querySelector('#view-chat')?.matches(':modal'));
    await page.click('#lesson-input');
    expect(await page.locator('#view-chat').evaluate((el) => el.open)).toBe(true);
    // Click empty background area on the left main stage outside #view-chat and outside interactive controls.
    const mainBox = await page.locator('main').boundingBox();
    await page.mouse.click(mainBox.x + 12, mainBox.y + mainBox.height - 20);
    await page.waitForFunction(() => document.querySelector('#view-chat')?.open === false);
  });

  it('plays, scrubs, and resets an inline chat mini-video and supports Show me interactive scenes (#705)', async () => {
    const waveScene = {
      axes: { x: [-4, 4], y: [-3.5, 3.5], grid: true },
      params: [
        { name: 'a', label: 'Amplitude', min: 0.5, max: 3, step: 0.5, value: 1 },
        { name: 'k', label: 'Frequency', min: 0.5, max: 2, step: 0.5, value: 1 },
      ],
      objects: [
        { id: 'wave', type: 'curve', expression: 'a*sin(k*x + t*6.28)' },
        { id: 'ref', type: 'curve', expression: 'sin(x)' },
        { id: 'peak', type: 'point', at: [1.57, 1] },
      ],
      timeline: [
        { type: 'create', target: 'wave', caption: 'Watch how the active wave compares to the baseline sine.' },
        { type: 'move', target: 'peak', by: [1, 0], caption: 'The crest shifts right as phase advances.' },
        { type: 'highlight', target: 'wave', caption: 'Drag amplitude and frequency to test your intuition.' },
      ],
    };
    await open({
      routes: {
        '/api/lesson': (request) => {
          const body = request.postDataJSON();
          if (body.visual) return { scene: waveScene, alt: waveScene.timeline[0].caption };
          return { ...question('How does doubling frequency change the wave?', 0, 3), visual: { kind: 'scene', scene: waveScene } };
        },
      },
    });
    await start();

    const sceneCard = await shown('#lesson-prompt .lesson-msg.tutor .lesson-scene');
    expect(await sceneCard.locator('.scene-badge').textContent()).toBe('Mini video · Interactive');
    expect(await sceneCard.locator('.scene-timecode').textContent()).toBe('0:00 / 0:07');
    expect(await sceneCard.getAttribute('data-playing')).toBe('false');

    // Click the stage to start playing, then pause.
    await sceneCard.locator('.scene-stage').click();
    expect(await sceneCard.getAttribute('data-playing')).toBe('true');
    await sceneCard.locator('.scene-stage').click();
    expect(await sceneCard.getAttribute('data-playing')).toBe('false');

    // Click near the end of the progress track to scrub to the final step.
    const trackBox = await sceneCard.locator('.scene-progress-track').boundingBox();
    await page.mouse.click(trackBox.x + trackBox.width * 0.9, trackBox.y + trackBox.height / 2);
    expect(await sceneCard.locator('figcaption').textContent()).toContain('Drag amplitude and frequency');

    // Drag slider -> curve changes and Reset restores exact original path.
    const wavePath = sceneCard.locator('path.scene-curve').first();
    const originalD = await wavePath.getAttribute('d');
    const resetBtn = sceneCard.locator('.scene-params-reset');
    expect(await resetBtn.isDisabled()).toBe(true);
    const slider = sceneCard.locator('.scene-param-slider').first();
    await slider.fill('2.5');
    await slider.dispatchEvent('input');
    expect(await resetBtn.isDisabled()).toBe(false);
    expect(await wavePath.getAttribute('d')).not.toBe(originalD);
    await resetBtn.click();
    expect(await resetBtn.isDisabled()).toBe(true);
    expect(await wavePath.getAttribute('d')).toBe(originalD);

    // Clicking "Show me" renders an interactive scene right in #lesson-generated-visual.
    await page.click('#lesson-more-summary');
    await page.getByRole('button', { name: 'Show me', exact: true }).click();
    const onDemand = await shown('#lesson-generated-visual .lesson-scene');
    expect(await onDemand.locator('.scene-badge').textContent()).toBe('Mini video · Interactive');
  });

  it('transitions the landing intro chat effortlessly into Focus Mode on input, box, or pill click and exits via Esc, close, or backdrop (#707)', async () => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await open({
      path: '/',
      routes: {
        '/api/demo': { reply: 'Smart move — how would you spot a free-rider?', final: false, limit: 60, remaining: 59 },
      },
    });
    const isFocused = () => page.evaluate(() => document.getElementById('demo-stage')?.classList.contains('is-focused'));

    // Starts calm on the landing page with Focus Mode off.
    expect(await isFocused()).toBe(false);
    expect(await page.locator('#demo-focus-close').isHidden()).toBe(true);

    // 1. Clicking into the writing bar opens Focus Mode effortlessly while keeping cursor focus,
    // makes background regions inert, and wraps Tab/Shift+Tab inside the dialog.
    await page.locator('#demo-answer').click();
    expect(await isFocused()).toBe(true);
    expect(await page.locator('#demo-focus-close').isVisible()).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('demo-answer');
    expect(await page.evaluate(() => document.querySelector('.site-header')?.inert)).toBe(true);

    // Shift+Tab from the first dialog control wraps to the last focusable inside #demo-stage.
    await page.locator('#demo-reset').focus();
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.getElementById('demo-stage')?.contains(document.activeElement))).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.classList.contains('topic-pill-shuffle'))).toBe(true);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('demo-reset');

    // Escape exits Focus Mode cleanly, restores background inert state, and restores focus to #demo-answer without re-opening.
    await page.keyboard.press('Escape');
    expect(await isFocused()).toBe(false);
    expect(await page.locator('#demo-focus-close').isHidden()).toBe(true);
    expect(await page.evaluate(() => document.querySelector('.site-header')?.inert)).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('demo-answer');

    // Clicking #demo-answer again while already focused re-opens Focus Mode effortlessly.
    await page.locator('#demo-answer').click();
    expect(await isFocused()).toBe(true);
    await page.keyboard.press('Escape');
    expect(await isFocused()).toBe(false);

    // 2. Clicking a course pill opens Focus Mode and switches to that topic.
    const secondPill = page.locator('#demo-topic-pills .topic-pill[data-demo-topic]').nth(1);
    const beforeTitle = await page.locator('#demo-topic-title').textContent();
    await secondPill.click();
    expect(await isFocused()).toBe(true);
    expect(await page.locator('#demo-topic-title').textContent()).not.toBe(beforeTitle);

    // Dragging from inside the focus window onto the backdrop keeps it open; clicking backdrop closes it.
    const stageBox = await page.locator('#demo-stage').boundingBox();
    expect(stageBox).not.toBeNull();
    await page.mouse.move(stageBox.x + 60, stageBox.y + 80);
    await page.mouse.down();
    await page.mouse.move(Math.max(8, stageBox.x / 2), stageBox.y + 80);
    await page.mouse.up();
    expect(await isFocused()).toBe(true);
    await page.mouse.click(Math.max(8, stageBox.x / 2), stageBox.y + 80);
    expect(await isFocused()).toBe(false);

    // 3. Clicking the conversation box opens Focus Mode; close button exits it and restores focus.
    await page.locator('#demo-question').click();
    expect(await isFocused()).toBe(true);
    await page.locator('#demo-focus-close').click();
    expect(await isFocused()).toBe(false);
  });

  it('steps through interactive Worked Examples inside Concept Cards safely and transfers focus at the final step (#709)', async () => {
    const workedExample = {
      title: 'Checking a 2×2 café pricing game',
      steps: [
        { label: 'Setup', body: 'Both cafés price at $4 and earn $200 each; undercutting alone earns $260.' },
        { label: 'Unilateral switch', body: 'If Café A cuts to $3 while Café B stays at $4, A gains $60.' },
        { label: 'Conclusion', body: '<b>($4, $4)</b> is unstable — both end up at $3.' },
      ],
    };
    await open({
      routes: {
        '/api/lesson': () => ({
          ...question('Why can mutual restraint collapse?', 1, 3),
          explainer: {
            paragraph: 'A Nash equilibrium holds when no player improves by moving alone.',
            keyPoints: ['Each player treats others as fixed.', 'Stability differs from joint optimum.', 'Check unilateral switches one by one.'],
            watchOut: 'Stable does not mean best for both players.',
            quote: { text: 'Equilibrium requires no profitable deviation.', source: { title: 'Nash equilibrium', url: 'https://en.wikipedia.org/wiki/Nash_equilibrium' } },
            workedExample,
          },
        }),
      },
    });
    await start();

    const card = await shown('#lesson-prompt .lesson-worked-example');
    expect(await card.locator('.worked-example-counter').textContent()).toBe('1 / 3');
    expect(await card.locator('.worked-example-step:not([hidden])').count()).toBe(1);

    const nextBtn = card.locator('.worked-example-next');
    const toggleBtn = card.locator('.worked-example-toggle');
    expect(await nextBtn.textContent()).toBe('Reveal step 2');
    expect(await toggleBtn.textContent()).toBe('Show all');

    await nextBtn.click();
    expect(await card.locator('.worked-example-counter').textContent()).toBe('2 / 3');
    expect(await card.locator('.worked-example-step:not([hidden])').count()).toBe(2);
    expect(await nextBtn.textContent()).toBe('Reveal step 3');

    // Final reveal hides Next, transfers focus to Reset, and renders markup as plain text.
    await nextBtn.focus();
    await nextBtn.click();
    expect(await card.locator('.worked-example-counter').textContent()).toBe('3 / 3');
    expect(await nextBtn.isHidden()).toBe(true);
    expect(await toggleBtn.textContent()).toBe('Reset');
    expect(await page.evaluate(() => document.activeElement?.className)).toBe('worked-example-toggle');
    expect(await card.locator('.worked-example-step-body').nth(2).textContent()).toContain('<b>($4, $4)</b>');
    expect(await card.locator('b').count()).toBe(0);

    // Reset collapses back to step 1, and Show all expands all 3 steps at once.
    await toggleBtn.click();
    expect(await card.locator('.worked-example-counter').textContent()).toBe('1 / 3');
    expect(await card.locator('.worked-example-step:not([hidden])').count()).toBe(1);
    await toggleBtn.click();
    expect(await card.locator('.worked-example-counter').textContent()).toBe('3 / 3');
    expect(await card.locator('.worked-example-step:not([hidden])').count()).toBe(3);
  });

  it('harmonizes landing metadata typography to sans-serif and clarifies Tutor vs. Course Teachers (#711)', async () => {
    await open({
      path: '/',
      routes: {
        '/api/catalog': [{ ...course, category: 'Strategy', level: 'Beginner', lessons: 12, preview: [] }],
      },
    });
    await shown('#catalog-list .catalog-meta');
    const fonts = await page.evaluate(() => {
      const read = (sel) => {
        const el = document.querySelector(sel);
        return el ? getComputedStyle(el).fontFamily : null;
      };
      return {
        heading: read('.hero h1'),
        chatMeta: read('.chat-bar-meta'),
        stepNum: read('.step-num'),
        catalogMeta: read('#catalog-list .catalog-meta'),
      };
    });
    expect(fonts.heading).toMatch(/Garamond|Georgia|serif/i);
    for (const uiFont of [fonts.chatMeta, fonts.stepNum, fonts.catalogMeta]) {
      expect(typeof uiFont).toBe('string');
      expect(uiFont).not.toMatch(/mono|courier|menlo|consolas/i);
    }

    await open({
      routes: {
        '/api/lesson': question('Pick your move.', 0, 3, {
          done: false,
          teacher: { name: 'Elena', fullName: 'Elena Vance', role: 'Game Theory teacher', style: 'crisp strategist who turns abstract ideas into concrete decisions' },
        }),
      },
    });
    await start();
    const sub = await shown('#thread-subtitle');
    expect(await sub.textContent()).toContain('with Elena Vance');
    expect(await sub.getAttribute('title')).toContain('crisp strategist');
  });

  it('enters calm Focus Mode on lesson start, supports Zen toggle with Esc, and returns Home via one tap (#713)', async () => {
    await page.setViewportSize({ width: 1200, height: 800 });
    try {
      await open({
        routes: {
          '/api/lesson': () => question('Focus question?', 0, 3, { done: false }),
        },
      });
      await startButton().waitFor();
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('lesson-focus'))).toBe(false);
      expect(await page.locator('#btn-lesson-home').isVisible()).toBe(false);

      await start();
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('lesson-focus'))).toBe(true);
      expect(await page.locator('#btn-lesson-home').isVisible()).toBe(true);
      expect(await page.locator('#btn-lesson-focus').isVisible()).toBe(true);
      expect(await page.locator('#btn-lesson-focus').getAttribute('aria-pressed')).toBe('false');

      // Toggle Zen focus on, then exit cleanly with Escape.
      await page.click('#btn-lesson-focus');
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('focus-zen'))).toBe(true);
      expect(await page.locator('#btn-lesson-focus').getAttribute('aria-pressed')).toBe('true');
      expect(await page.locator('#btn-lesson-focus').textContent()).toBe('Exit focus');
      await page.keyboard.press('Escape');
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('focus-zen'))).toBe(false);
      expect(await page.locator('#btn-lesson-focus').getAttribute('aria-pressed')).toBe('false');

      // One-tap Home return preserves unfinished state and updates welcome CTA to Continue.
      await page.click('#btn-lesson-home');
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('lesson-focus'))).toBe(false);
      expect(await page.locator('#lesson-area').isVisible()).toBe(false);
      expect(await page.locator('#empty-state').isVisible()).toBe(true);
      expect(await page.locator('#welcome-courses li[data-slug="game-theory"] button').textContent()).toBe('▶ Continue');
      expect(await page.locator('#btn-lesson-home').isVisible()).toBe(false);

      // Re-entering seamlessly restores Focus Mode.
      await page.locator('#welcome-courses li[data-slug="game-theory"] button').click();
      await shown('#lesson-input');
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('lesson-focus'))).toBe(true);
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });

  it('keeps Home visible when returning Home mid-answer and ignores the late reply (#713)', async () => {
    const pending = Promise.withResolvers();
    try {
      await open({
        routes: {
          '/api/lesson': (req) => {
            const body = req.postDataJSON();
            if (body?.answer) return pending.promise;
            return question('First focus question?', 0, 3, { done: false });
          },
        },
      });
      await start();
      await submit('#lesson-input', 'My pending answer');
      await page.click('#btn-lesson-home');
      expect(await page.locator('#empty-state').isVisible()).toBe(true);
      expect(await page.locator('#lesson-area').isVisible()).toBe(false);

      // Even after the late answer response resolves, Home stays visible and lesson stays hidden.
      pending.resolve(question('Late second question?', 1, 3, { done: false }));
      await page.waitForTimeout(150);
      expect(await page.locator('#empty-state').isVisible()).toBe(true);
      expect(await page.locator('#lesson-area').isVisible()).toBe(false);
      expect(await page.locator('#app').evaluate((el) => el.classList.contains('lesson-focus'))).toBe(false);
    } finally {
      pending.resolve(question('Late second question?', 1, 3, { done: false }));
    }
  });

  it('renders an inline interactive sandbox with live formula recalculation, presets, Reset focus transfer, and Show me support (#715)', async () => {
    const compoundSandbox = {
      title: 'Compound growth explorer',
      subtitle: 'Slide rate or years to see how compounding pulls ahead of simple interest.',
      inputs: [
        { name: 'principal', label: 'Starting amount', min: 100, max: 1000, step: 100, value: 1000, unit: '$' },
        { name: 'rate', label: 'Annual return', min: 1, max: 15, step: 1, value: 10, unit: '%' },
        { name: 'years', label: 'Time horizon', min: 1, max: 30, step: 1, value: 10, unit: 'yrs' },
      ],
      outputs: [
        { label: 'Compound value', expression: 'principal * (1 + rate / 100) ^ years', unit: '$', precision: 0, highlight: true },
        { label: 'Simple interest', expression: 'principal * (1 + (rate / 100) * years)', unit: '$', precision: 0 },
      ],
      presets: [
        { label: 'Short run', values: { rate: 5, years: 5 } },
        { label: 'Long run', values: { rate: 10, years: 20 } },
      ],
    };

    await open({
      routes: {
        '/api/lesson': (req) => {
          const body = req.postDataJSON();
          if (body?.visual) return { sandbox: compoundSandbox, alt: 'Compound growth explorer' };
          return question('Why does doubling the horizon more than double compound gains?', 0, 3, {
            done: false,
            visual: { kind: 'sandbox', sandbox: compoundSandbox },
          });
        },
      },
    });
    await start();

    const card = await shown('#lesson-prompt .lesson-sandbox');
    const values = card.locator('.sandbox-output-value');
    expect(await values.nth(0).textContent()).toBe('$2,594');
    expect(await values.nth(1).textContent()).toBe('$2,000');

    // Clicking a preset updates all sliders, recomputes outputs, marks aria-pressed, and enables Reset.
    const longRun = card.locator('.sandbox-preset-btn', { hasText: 'Long run' });
    await longRun.click();
    expect(await longRun.getAttribute('aria-pressed')).toBe('true');
    expect(await values.nth(0).textContent()).toBe('$6,727');
    expect(await values.nth(1).textContent()).toBe('$3,000');
    const resetBtn = card.locator('.sandbox-reset-btn');
    expect(await resetBtn.isDisabled()).toBe(false);

    // Dragging a slider updates live outputs and clears preset match.
    await card.locator('input[name="rate"]').fill('12');
    await card.locator('input[name="rate"]').dispatchEvent('input');
    expect(await longRun.getAttribute('aria-pressed')).toBe('false');
    expect(await values.nth(0).textContent()).toBe('$9,646');

    // Activating Reset restores defaults and moves focus off the now-disabled Reset button to the first slider.
    await resetBtn.focus();
    await resetBtn.click();
    expect(await resetBtn.isDisabled()).toBe(true);
    expect(await values.nth(0).textContent()).toBe('$2,594');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('name'))).toBe('principal');

    // Formula disclosure shows expressions cleanly as plain text.
    await card.locator('.sandbox-formulas summary').click();
    expect(await card.locator('.sandbox-formula-list').textContent()).toContain('principal * (1 + rate / 100) ^ years');

    // On-demand Show me also mounts a sandbox inside #lesson-generated-visual.
    await page.click('#lesson-more-summary');
    await page.getByRole('button', { name: 'Show me', exact: true }).click();
    await shown('#lesson-generated-visual .lesson-sandbox');
    expect(await page.locator('#lesson-generated-visual .sandbox-output-value').first().textContent()).toBe('$2,594');
  });
});






