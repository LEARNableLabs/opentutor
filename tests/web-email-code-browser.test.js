import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { findChromium } from './helpers/chromium.js';

// #354: the emailed-code sign-in on login.html, in a real browser, with /api/account mocked.
const executablePath = findChromium() ?? (fs.existsSync(chromium.executablePath()) ? chromium.executablePath() : undefined);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

describe.skipIf(!executablePath)('sign-in with an emailed code (#354)', () => {
  let server, browser, page, origin, posts;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (pathname === '/learn.html') return res.setHeader('content-type', 'text/html').end('<!doctype html><title>learn</title>');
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
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5000);
  }, 30_000);
  afterEach(async () => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
  afterAll(async () => {
    await page?.close();
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  async function mockAccount(answer) {
    posts = [];
    await page.route('**/api/account', async (route) => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({ json: { available: true, emailCode: true, user: null } });
      const body = request.postDataJSON();
      posts.push(body);
      const [status, json] = answer(body);
      return route.fulfill({ status, json });
    });
  }
  const sent = { message: 'If that address can receive email, a code is on its way.', expiresInMinutes: 60, resendAfterSeconds: 60 };

  it('sends a code, lets the learner fix the address and resend, then returns to the chosen topic with the demo', async () => {
    await mockAccount((body) => {
      if (body.action === 'email-code') return [200, sent];
      if (body.code === '123456') return [200, { user: { id: 'acct-1', name: 'Lee' }, recovery: false }];
      return [400, { code: 'invalid_code', error: 'That code is wrong or has expired. Check the latest email, or send a new code.' }];
    });
    await page.goto(`${origin}/login.html?mode=signup&topic=game-theory&demo=1`);
    await page.getByRole('link', { name: 'Email me a sign-in code instead' }).click();
    await page.waitForURL(/mode=code/);
    await expect.poll(() => page.locator('#auth-submit').textContent()).toBe('Send me a code');
    expect(await page.locator('#password').isVisible()).toBe(false);

    await page.fill('#email', 'typo@example.test');
    await page.click('#auth-submit');
    await page.locator('#email-code').waitFor();
    expect(await page.locator('#code-sent').textContent()).toContain('typo@example.test');
    expect(await page.locator('#code-help').textContent()).toContain('60 minutes');
    expect(await page.locator('#resend-code').isDisabled()).toBe(true);
    expect(await page.locator('#resend-code').textContent()).toMatch(/in \d+s/);
    expect(await page.evaluate(() => document.activeElement.id)).toBe('email-code');

    await page.click('#change-email');
    expect(await page.locator('#email').isVisible()).toBe(true);
    await page.fill('#email', 'lee@example.test');
    await page.click('#auth-submit');
    await page.locator('#email-code').waitFor();
    expect(posts.filter((p) => p.action === 'email-code').map((p) => p.email)).toEqual(['typo@example.test', 'lee@example.test']);

    await page.fill('#email-code', '000000');
    await page.click('#auth-submit');
    await expect.poll(() => page.locator('#auth-status').textContent()).toContain('wrong or has expired');
    expect(await page.inputValue('#email-code')).toBe('');

    await page.fill('#email-code', '123456');
    await page.click('#auth-submit');
    await page.waitForURL(/\/learn\.html/);
    expect(new URL(page.url()).search).toBe('?topic=game-theory&demo=1');
    expect(posts.at(-1)).toEqual({ action: 'email-verify', email: 'lee@example.test', code: '123456' });
  });

  it('re-enables "Send a new code" after the cooldown and sends again', async () => {
    await mockAccount((body) => (body.action === 'email-code' ? [200, { ...sent, resendAfterSeconds: 1 }] : [500, {}]));
    await page.goto(`${origin}/login.html?mode=code`);
    await page.fill('#email', 'lee@example.test');
    await page.click('#auth-submit');
    await page.locator('#email-code').waitFor();
    await expect.poll(() => page.locator('#resend-code').isEnabled(), { timeout: 4000 }).toBe(true);
    await page.click('#resend-code');
    await expect.poll(() => posts.length).toBe(2);
    await expect.poll(() => page.locator('#auth-status').textContent()).toContain('newest email');
  });

  it('asks a new learner for the age statement after the code, then finishes the account', async () => {
    await mockAccount((body) => {
      if (body.action === 'email-code') return [200, sent];
      if (body.action === 'email-verify') return [403, { code: 'age_statement_required', error: 'Please confirm the age statement to finish creating your student account.' }];
      return [200, { user: { id: 'acct-2', name: body.name } }];
    });
    await page.goto(`${origin}/login.html?mode=code&topic=game-theory`);
    await page.fill('#email', 'new@example.test');
    await page.click('#auth-submit');
    await page.fill('#email-code', '123456');
    await page.click('#auth-submit');
    await page.locator('#age-statement').waitFor();
    expect(await page.locator('#email-code').isVisible()).toBe(false);
    expect(await page.locator('#auth-submit').textContent()).toBe('Confirm and continue');
    await page.fill('#name', 'Robin');
    await page.check('#age-statement');
    await page.click('#auth-submit');
    await page.waitForURL(/\/learn\.html\?topic=game-theory$/);
    expect(posts.at(-1)).toEqual({ action: 'refresh', ageStatement: true, name: 'Robin' });
  });

  it('shows no code option where the server has none', async () => {
    await page.route('**/api/account', (route) => route.fulfill({ json: { available: true, emailCode: false, user: null } }));
    await page.goto(`${origin}/login.html?mode=code`);
    await expect.poll(() => page.locator('#auth-submit').textContent()).toBe('Log in');
    expect(await page.locator('#code-link').isVisible()).toBe(false);
    expect(await page.locator('#password').isVisible()).toBe(true);
  });
});
