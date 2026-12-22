import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { TutorStore } from '../../lib/core/store.js';
import { listen, password, startProvider, students } from './provider.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const data = await mkdtemp(join(tmpdir(), 'opentutor-journey-'));
process.env.OPENTUTOR_DATA_DIR = data;
const sessions = [];
const serverLog = [];
const browserErrors = [];
const game = 'game-theory';
const radio = 'amateur-radio';
const economics = 'behavioral-economics';
const auction = 'auction-theory';
const actionTimeout = 20_000;
let provider;
let server;
let browser;
let origin;

async function startServer() {
  const probe = createServer();
  const port = await listen(probe, 'localhost');
  await new Promise((done) => probe.close(done));
  origin = `http://localhost:${port}`;
  // #296: an allowlist of environment variables keeps developer credentials and hosted services out of CI.
  server = spawn(process.execPath, ['platforms/web/server.js'], {
    cwd: root,
    env: {
      OPENTUTOR_PORT: String(port),
      OPENTUTOR_DATA_DIR: data,
      OPENTUTOR_LLM: 'openai',
      OPENTUTOR_TRIAL_LESSONS: '3',
      OPENAI_API_KEY: 'journey-model-fixture',
      OPENAI_BASE_URL: `${provider.origin}/v1`,
      SUPABASE_URL: provider.origin,
      SUPABASE_SECRET_KEY: 'journey-auth-fixture',
    },
  });
  let started;
  const ready = new Promise((done) => { started = done; });
  createInterface({ input: server.stdout }).on('line', (line) => {
    serverLog.push(line);
    if (line.includes('running at')) started();
  });
  server.stderr.on('data', (chunk) => serverLog.push(chunk.toString().trimEnd()));
  const startup = AbortSignal.timeout(30_000);
  await Promise.race([
    ready,
    once(server, 'exit', { signal: startup }).then(([code]) => { throw new Error(`Server exited before startup (${code})`); }),
  ]);
}

async function signIn(student) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const session = { context, name: student.name };
  sessions.push(session);
  context.setDefaultTimeout(actionTimeout);
  await context.route((url) => url.origin !== origin, (route) => route.abort());
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  session.page = page;
  page.on('pageerror', (error) => browserErrors.push(`${student.name}: ${error.message}`));
  await page.goto(`${origin}/login.html`, { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(student.email);
  await page.locator('#password').fill(password);
  await page.locator('#auth-submit').click();
  // #467: a fresh identity with no student record is asked to confirm the age statement first,
  // as a real first sign-in would be; answer it and submit again.
  const learn = page.waitForURL('**/learn.html', { waitUntil: 'domcontentloaded' }).then(() => 'learn');
  const age = page.locator('#age-statement').waitFor({ state: 'visible' }).then(() => 'age');
  if ((await Promise.race([learn, age])) === 'age') {
    await page.locator('#age-statement').check();
    await page.locator('#auth-submit').click();
    await learn;
  }
  return page;
}

const visible = (page, selector) => page.locator(selector).waitFor({ state: 'visible' });
const focused = (page) => page.evaluate(() => document.activeElement.id);
const lesson = (page, text) => page.locator('#lesson-meta').filter({ hasText: text }).waitFor();
const welcome = (page, course) => page.locator('#welcome-courses li').filter({ hasText: course });
const continueButton = (page) => welcome(page, 'Game Theory').getByRole('button', { name: /Continue/ });
const modelCalls = (kind) => provider.calls.filter((call) => call.kind === kind).length;
const profile = (page) => page.request.get(`${origin}/api/user`).then(async (response) => {
  assert.equal(response.status(), 200);
  return response.json();
});

async function onboard(page, name) {
  await visible(page, '#onboarding-overlay');
  // #469: the log announces the question while focus stays on the named composer.
  assert.equal(await focused(page), 'onboarding-input');
  assert.match(await page.locator('#onboarding-opening').innerText(), /What brings you here/);
  await page.getByRole('dialog', { name: 'Getting started' }).getByRole('textbox', { name: 'Your answer' })
    .fill(`My name is ${name}. I want to learn about strategy.`);
  await page.locator('#btn-onboard-send').click();
  const option = page.locator('#onboarding-options').getByRole('button', { name: 'Game Theory' });
  await option.waitFor();
  assert.equal(await focused(page), 'onboarding-input');
  assert.match(await page.getByRole('log', { name: 'Onboarding conversation' }).innerText(), /Which course would you like to start/);
  await option.click();
  await visible(page, '#btn-tour-start');
  assert.equal(await focused(page), 'btn-tour-start');
  await page.locator('#btn-tour-start').click();
  await lesson(page, /What makes a situation a 'game'\?/);
  await visible(page, '#lesson-input');
  assert.equal(await focused(page), 'lesson-prompt');
  assert.equal(await page.locator('#active-topic').inputValue(), game);
  assert.match(await page.locator('#lesson-prompt').innerText(), /What is the first thing/);
}

async function pickCourse(page, slug) {
  await page.getByRole('button', { name: 'Courses', exact: true }).click();
  await page.locator(`button.topic-card[data-slug="${slug}"]`).click();
  await page.locator('#view-topics').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#active-topic').inputValue(), slug);
}

// #460: the enrolled-course picker lives in the Courses dialog.
async function switchCourse(page, slug) {
  await page.locator('#btn-topics').click();
  const picker = page.locator('#active-topic');
  if (await picker.inputValue() === slug) await page.locator('#close-topics').click();
  else await picker.selectOption(slug);
  await page.locator('#view-topics').waitFor({ state: 'hidden' });
}

async function resume(page, reply) {
  await continueButton(page).click();
  await page.locator('#lesson-note').filter({ hasText: 'Picking up where you left off.' }).waitFor();
  assert.equal(await page.locator('#lesson-prompt').innerText(), reply);
}

async function switchQuickly(page) {
  const olderReady = Promise.withResolvers();
  const newerRendered = Promise.withResolvers();
  const lessonRoute = '**/api/lesson';
  const handle = async (route) => {
    if (route.request().postDataJSON()?.topicSlug !== radio) return route.fallback();
    // #296: hold the real older response until the newer lesson renders, regardless of runner speed.
    try {
      const response = await route.fetch({ timeout: actionTimeout });
      olderReady.resolve(response.status());
      await newerRendered.promise;
      await route.fulfill({ response });
    } catch (error) {
      olderReady.resolve(error);
      await route.abort().catch(() => {});
    }
  };
  await page.route(lessonRoute, handle);
  try {
    await switchCourse(page, radio);
    await page.locator('#btn-next').click();
    assert.equal(await focused(page), 'lesson-loading');
    assert.match(await page.getByRole('status').and(page.locator('#lesson-loading-detail')).innerText(), /planning your questions/i);
    assert.equal(await Promise.race([
      olderReady.promise, page.waitForTimeout(actionTimeout).then(() => 'older response timed out'),
    ]), 200);
    await switchCourse(page, economics);
    await page.locator('#btn-next').click();
    await lesson(page, /perfectly rational shopper/);
    const late = page.waitForResponse((response) => response.url().endsWith('/api/lesson')
      && response.request().postDataJSON()?.topicSlug === radio);
    newerRendered.resolve();
    const response = await late;
    assert.match(await response.text(), /event: done/);
    // Let Chrome deliver the completed stream to the app before checking the rendered choice.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await page.locator('#active-topic').inputValue(), economics);
    assert.match(await page.locator('#lesson-meta').innerText(), /perfectly rational shopper/);
  } finally {
    newerRendered.resolve();
    await page.unroute(lessonRoute, handle);
  }
}

async function journey() {
  const alice = await signIn(students[0]);
  await onboard(alice, 'Alice');
  await alice.locator('#lesson-input').fill('The players choose strategies.');
  await alice.locator('#btn-lesson-answer').click();
  const feedback = alice.locator('#lesson-prompt').filter({ hasText: 'That is a useful observation.' });
  await feedback.waitFor();
  assert.equal(await focused(alice), 'lesson-prompt');
  assert.equal(await feedback.getAttribute('aria-live'), 'polite');
  const reply = await feedback.innerText();
  assert.match(reply, /How would you apply that idea/);
  assert.equal(modelCalls('answer'), 1);
  assert.ok(provider.calls.find(({ kind, stream }) => kind === 'answer' && stream));

  await alice.reload({ waitUntil: 'domcontentloaded' });
  await resume(alice, reply);
  assert.equal(modelCalls('plan'), 1);
  assert.equal(modelCalls('answer'), 1);
  assert.equal((await profile(alice)).welcome.name, 'Alice');
  console.log('Alice onboarded, answered over SSE, and resumed the same question without replanning or regrading.');

  // #296: check what the real chat route passes to the provider, then render its reply in Ask.
  await alice.locator('#btn-ask').click();
  await alice.locator('#chat-input').fill('What should I focus on next?');
  const chat = alice.waitForResponse((response) => response.url().endsWith('/api/chat') && response.request().method() === 'POST');
  await alice.locator('#btn-send').click();
  const chatted = await chat;
  assert.equal(chatted.status(), 200);
  await alice.locator('#chat-messages').getByText('Alice, continue with Game Theory.').waitFor();
  assert.equal(modelCalls('chat'), 1);
  await alice.locator('#close-chat').click();
  await alice.locator('#view-chat').waitFor({ state: 'hidden' });
  console.log('Ask received Alice’s profile and active course and showed the tailored reply.');

  await pickCourse(alice, radio);
  await pickCourse(alice, economics);
  await pickCourse(alice, auction);
  await switchQuickly(alice);
  assert.equal(modelCalls('plan'), 3);
  console.log('The newer course stayed on screen when the older real lesson response arrived late.');

  await switchCourse(alice, auction);
  await alice.locator('#btn-next').click();
  await visible(alice, '#key-notice');
  await alice.locator('#key-notice-text').filter({ hasText: /used your 3 free lessons/ }).waitFor();
  assert.equal(modelCalls('plan'), 3);
  await alice.reload({ waitUntil: 'domcontentloaded' });
  await resume(alice, reply);
  assert.equal(modelCalls('plan'), 3);
  console.log('The trial refused a fourth new lesson before calling the provider, and Continue still worked.');

  const bob = await signIn(students[1]);
  await onboard(bob, 'Bob');
  const bobProfile = await profile(bob);
  assert.equal(bobProfile.welcome.name, 'Bob');
  assert.match(bobProfile.profile, /My name is Bob/);
  assert.doesNotMatch(bobProfile.profile, /My name is Alice/);
  assert.deepEqual(bobProfile.welcome.courses.map(({ slug, inFlight }) => [slug, inFlight.step]), [[game, 0]]);
  const aliceProfile = await profile(alice);
  assert.equal(aliceProfile.welcome.name, 'Alice');
  assert.match(aliceProfile.profile, /My name is Alice/);
  assert.doesNotMatch(aliceProfile.profile, /My name is Bob/);
  assert.equal(aliceProfile.welcome.courses.length, 4);
  assert.equal(aliceProfile.welcome.courses.find(({ slug }) => slug === game).inFlight.step, 1);
  assert.equal(modelCalls('plan'), 4);
  console.log('Bob had his own profile, courses, question and trial allowance in a separate Chrome context.');

  await pickCourse(bob, radio);
  // #296: a corrupt SQLite row must survive until the real lesson route replaces it atomically.
  const store = new TutorStore(root);
  try {
    store.forStudent(`acct-${students[1].id}`).writeKV(`web_lesson:${radio}`, '{damaged lesson');
  } finally {
    store.close();
  }
  await bob.evaluate(() => localStorage.setItem('opentutor-lesson-drafts', '{damaged draft'));
  await bob.reload({ waitUntil: 'domcontentloaded' });
  await welcome(bob, 'Amateur radio').getByRole('button', { name: /Start/ }).click();
  await lesson(bob, /How do radio waves actually travel through space/);
  await visible(bob, '#lesson-input');
  assert.equal(modelCalls('plan'), 5);
  await bob.reload({ waitUntil: 'domcontentloaded' });
  await welcome(bob, 'Amateur radio').getByRole('button', { name: /Continue/ }).click();
  await visible(bob, '#lesson-note');
  assert.equal(modelCalls('plan'), 5);
  console.log('Bob recovered from a corrupt browser draft and saved lesson row, then resumed the replacement.');
}

async function saveDiagnostics() {
  const parent = join(root, '.test-data', 'journey');
  await mkdir(parent, { recursive: true });
  const output = await mkdtemp(join(parent, 'failure-'));
  const results = await Promise.allSettled([
    writeFile(join(output, 'server.log'), [...serverLog, ...(provider?.failures ?? []), ...browserErrors].join('\n')),
    ...sessions.flatMap(({ context, name, page }) => [
      context.tracing.stop({ path: join(output, `${name}-trace.zip`) }),
      ...(page ? [page.screenshot({ path: join(output, `${name}.png`), timeout: 5_000 })] : []),
    ]),
  ]);
  for (const result of results) if (result.status === 'rejected') console.error(result.reason);
  console.error(`Journey diagnostics: ${output}`);
}

try {
  provider = await startProvider();
  await startServer();
  browser = await chromium.launch({
    channel: 'chrome',
    executablePath: process.env.OPENTUTOR_JOURNEY_CHROME,
    args: ['--disable-background-networking'],
    env: { ...process.env, XDG_CONFIG_HOME: join(data, 'chrome-config'), XDG_CACHE_HOME: join(data, 'chrome-cache') },
  });
  await journey();
  assert.deepEqual(provider.failures, []);
  assert.deepEqual(browserErrors, []);
  console.log('Browser journey passed.');
} catch (error) {
  process.exitCode = 1;
  console.error(error);
  await saveDiagnostics();
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
  if (provider) {
    provider.server.closeAllConnections();
    await new Promise((done) => provider.server.close(done));
  }
  await rm(data, { recursive: true, force: true });
}
