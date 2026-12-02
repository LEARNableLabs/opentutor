import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// #193: the learner's pages at phone sizes. Layout, scrolling, history and touch need a real
// browser, so this runs the shipped public/ files in headless Chrome with mobile emulation,
// against canned API answers. Skipped where Chrome isn't installed. Not a real phone: the
// keyboard is only a shorter viewport.
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const CHROME = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));

const LONG = Array.from({ length: 14 }, (_, i) => `Paragraph ${i + 1}: what you should do depends on what the other player does.`).join('\n\n');
const LESSON = { module: 'Basics', day: 1, title: 'What is a game?' };
const course = (slug, inFlight) => ({ slug, topic: slug, completed: 0, total: 3, next: { day: 1, title: 'Start' }, inFlight });
let held; // the reply being held back: call it to finish the stream
let onboarded = true;
let scheduledReviews = 0;
let chatRequest;

function api(req, res, url, body) {
  const json = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (url.pathname === '/api/account') return json({ user: { id: 'acct-1' } });
  // The picker's own default is the first course; the unfinished one is the second.
  if (url.pathname === '/api/progress') return json({
    active_topics: ['alpha', 'beta'], history: [], topics: [{ slug: 'alpha', scheduledReviews }],
  });
  if (url.pathname === '/api/user') {
    if (url.searchParams.has('greeting')) return json({});
    if (!onboarded) return json({ hasProfile: false, onboarded: false });
    return json({ hasProfile: true, welcome: { name: 'Sam', courses: [course('beta', { step: 0, steps: 3, day: 1, title: 'What is a game?' }), course('alpha', null)] } });
  }
  if (url.pathname === '/api/openrouter') return json({ connected: false, trialLessons: 3, trialLessonsLeft: 3, chat: { remaining: 10 } });
  if (url.pathname === '/api/topic-build') return url.searchParams.has('slug') ? json({}, 404) : json([]);
  if (url.pathname === '/api/topics') return json([course('alpha', null)]);
  if (url.pathname === '/api/add-topic') return json({ status: 'existing', slug: 'alpha' });
  if (url.pathname === '/api/chat') {
    chatRequest = JSON.parse(body);
    held = () => json({ reply: LONG });
    return;
  }
  if (url.pathname === '/api/lesson') {
    const request = JSON.parse(body);
    const review = { ...LESSON, title: 'Review: payoffs', review: true };
    if (request.review && request.topicSlug === 'alpha') return json({
      lessonId: 'r1', totalSteps: 1, step: 0, lesson: review,
      reply: 'What are payoffs?', note: 'This review helps you remember payoffs.',
    });
    if (request.lessonId === 'r1') {
      scheduledReviews--;
      return json({ lessonId: 'r1', lesson: review, done: true, reply: 'Good recall.' });
    }
    const turn = { lessonId: 'l1', totalSteps: 3, lesson: LESSON, done: false };
    if (request.answer === undefined) return json({ ...turn, step: 0, reply: 'What makes a situation a game?' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`event: token\ndata: ${JSON.stringify(LONG)}\n\n`);
    held = () => res.end(`event: done\ndata: ${JSON.stringify({ ...turn, step: request.step + 1, reply: LONG })}\n\n`);
    return;
  }
  return json({}, 404);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!CHROME)('the learner journey on a phone (#193, emulated)', () => {
  let server, chrome, ws, base, profile;
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve) => { pending.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 100; i++) { if (await run(expression).catch(() => false)) return; await wait(50); }
    throw new Error(`timed out: ${expression}`);
  };
  const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  const open = async (width = 390, height = 664) => {
    await size(width, height);
    await send('Page.navigate', { url: 'about:blank' });
    await run('1');
    await send('Page.navigate', { url: `${base}/learn.html` });
    await until(onboarded
      ? `location.pathname === '/learn.html' && !!document.querySelector('#welcome-courses button') && !document.querySelector('#key-status').classList.contains('hidden')`
      : `!!document.querySelector('#onboarding-chat')?.children.length`);
    await run('localStorage.clear()');
  };
  const click = (selector) => run(`document.querySelector('${selector}').click()`);
  const top = (selector) => run(`document.querySelector('${selector}').getBoundingClientRect().top`);
  const startLesson = async () => {
    await click('#welcome-courses button');
    await until(`!document.querySelector('#lesson-input-area').classList.contains('hidden') && document.querySelector('#lesson-loading').classList.contains('hidden')`);
  };
  const answer = async () => {
    held = null;
    await run(`document.querySelector('#lesson-input').value = 'Choices that depend on each other'`);
    await click('#btn-lesson-answer');
    await until(`document.querySelector('#lesson-preview').textContent.includes('Paragraph 14')`);
  };
  const finishReply = async () => {
    held();
    await until(`!document.querySelector('#lesson-input').disabled && !document.querySelector('#lesson-preview').textContent`);
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (url.pathname.startsWith('/api/')) return api(req, res, url, body);
        const file = path.join(PUBLIC, path.normalize(url.pathname));
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
        const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)];
        res.writeHead(200, type ? { 'Content-Type': type } : {});
        res.end(fs.readFileSync(file));
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-chrome-'));
    chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
    let page;
    for (let i = 0; i < 200 && !page; i++) {
      await wait(50);
      try {
        const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
        page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
      } catch { /* still starting */ }
    }
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = ({ data }) => { const m = JSON.parse(data); pending.get(m.id)?.(m); };
    await send('Page.enable');
    await size(390, 664);
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }, 30000);

  afterAll(async () => {
    ws?.close();
    if (chrome && chrome.exitCode === null) {
      const gone = new Promise((r) => chrome.once('exit', r));
      chrome.kill();
      await gone;
    }
    server?.closeAllConnections();
    server?.close();
    if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('names the unfinished course beside a button that says it continues', async () => {
    await open();
    await until(`document.querySelector('#active-topic').value === 'beta'`);
    expect(await run(`document.querySelector('#btn-next').textContent`)).toBe('Continue lesson');
    await run(`(() => { const p = document.querySelector('#active-topic'); p.value = 'alpha'; p.dispatchEvent(new Event('change')); })()`);
    expect(await run(`document.querySelector('#btn-next').textContent`)).toBe('Next lesson');
  });

  // #357: the action shares the phone's wrapping controls and keeps Continue first.
  it('shows due work beside Continue and refreshes the count after each review', async () => {
    scheduledReviews = 2;
    try {
      await open(320);
      const label = await run(`document.querySelector('#btn-review')?.textContent`);
      expect(label).toBe('Review 2 concepts');
      expect(await run(`document.querySelector('#btn-next').textContent`)).toBe('Continue lesson');
      expect(await top('#btn-next')).toBeLessThanOrEqual(await top('#btn-review'));
      expect(await run(`document.documentElement.scrollWidth`)).toBe(320);
      for (const remaining of [1, 0]) {
        await click('#btn-review');
        await until(`document.querySelector('#lesson-note').textContent.includes('remember payoffs')`);
        await run(`document.querySelector('#lesson-input').value = 'The outcomes players value'`);
        await click('#btn-lesson-answer');
        await until(remaining
          ? `document.querySelector('#btn-review').textContent === 'Review 1 concept'`
          : `document.querySelector('#btn-review').classList.contains('hidden')`);
      }
    } finally {
      scheduledReviews = 0;
    }
  });

  // #460: an Ask detour must leave the question, answer, and reading position in place.
  it.each([[390, 844], [1440, 900]])('keeps the lesson in place when asking at %i×%i (#460)', async (width, height) => {
    await open(width, height);
    await startLesson();
    await run(`document.querySelector('#lesson-input').value = 'My unfinished answer'`);
    const place = await top('#lesson-prompt');
    await click(':is(#btn-ask, [data-view="chat"])');
    expect(await run(`!!document.querySelector('#lesson-prompt').getClientRects().length`)).toBe(true);
    expect(await run('location.hash')).toBe('#chat');
    expect(await run(`document.querySelector('#view-chat').matches(':modal')`)).toBe(width < 500);
    expect(await run(`!!document.querySelector('#key-form').getClientRects().length`)).toBe(false);
    await until(`!document.querySelector('#btn-send').disabled`);
    held = chatRequest = null;
    await run(`document.querySelector('#chat-input').value = 'Could you give an example?'`);
    await click('#btn-send');
    await until(`document.querySelector('#btn-send').disabled`);
    for (let i = 0; i < 100 && !held; i++) await wait(20);
    expect(chatRequest?.message).toBe('Could you give an example?');
    expect(chatRequest?.history.at(-1).content).toMatch(/beta.*What is a game\?.*Step 1 of 3.*What makes a situation a game\?/is);
    held();
    await run('history.back()');
    await until(`!document.querySelector('#view-chat').open`);
    expect(await run(`document.activeElement.id`)).toBe('btn-ask');
    expect(await run(`document.querySelector('#lesson-input').value`)).toBe('My unfinished answer');
    expect(await top('#lesson-prompt')).toBe(place);
  });

  // #460: Back and reload restore a panel URL while the lesson stays mounted.
  it('keeps the Courses overlay on reload and goes back to the learner screen', async () => {
    await open();
    await click('#btn-topics');
    await until(`location.hash === '#topics' && document.querySelector('#view-topics').open`);
    await send('Page.reload');
    await until(`document.querySelector('#view-topics')?.open && document.activeElement.id === 'courses-title'`);
    await run('history.back()');
    await until(`location.pathname === '/learn.html' && !location.hash && !document.querySelector('#view-topics').open`);
    await run('history.forward()');
    await until(`location.hash === '#topics' && document.querySelector('#view-topics').open`);
  });

  it('returns focus to the next lesson after choosing a course from Account', async () => {
    await open();
    await click('#btn-account');
    await click('#btn-manage-key');
    await click('#btn-connect-browse');
    await until(`!!document.querySelector('.topic-card[data-slug="alpha"]')`);
    await click('.topic-card[data-slug="alpha"]');
    await until(`document.querySelector('#active-topic').value === 'alpha' && location.hash !== '#topics' && !document.querySelector('#view-topics').open`);
    expect(await run(`({
      hash: location.hash,
      accountOpen: document.querySelector('#view-account').open,
      focus: document.activeElement.id,
    })`)).toEqual({ hash: '', accountOpen: false, focus: 'btn-next' });
  });

  it('stops lesson dictation when resizing turns Ask into a modal', async () => {
    const { result: { identifier } } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.SpeechRecognition = class {
        start() { window.testRecognition = this; this.aborted = false; }
        abort() { this.aborted = true; }
      };
    ` });
    try {
      await open(1440, 900);
      await startLesson();
      await click('#btn-ask');
      expect(await run(`document.querySelector('#view-chat').matches(':modal')`)).toBe(false);
      await click('#btn-lesson-voice');
      expect(await run(`document.querySelector('#btn-lesson-voice').getAttribute('aria-pressed')`)).toBe('true');
      await run(`testRecognition.onresult({ results: [[{ transcript: 'Draft answer' }]] })`);
      await size(390, 844);
      await until(`document.querySelector('#view-chat').matches(':modal')`);
      await run(`testRecognition.onresult({ results: [[{ transcript: 'Late words' }]] })`);
      expect(await run(`({
        aborted: testRecognition.aborted,
        pressed: document.querySelector('#btn-lesson-voice').getAttribute('aria-pressed'),
        draft: document.querySelector('#lesson-input').value,
      })`)).toEqual({ aborted: true, pressed: 'false', draft: 'Draft answer' });
    } finally {
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      await run('localStorage.clear()');
    }
  });

  it('keeps the line being read in place when a streamed reply completes', async () => {
    await open();
    await startLesson();
    await answer();
    await run(`scrollBy({ top: document.querySelector('#lesson-preview').getBoundingClientRect().top - 20, behavior: 'instant' })`);
    await finishReply();
    expect(Math.abs((await top('#lesson-prompt')) - 20)).toBeLessThanOrEqual(2);
  });

  it('shows a long reply from its first line to a student who was at the answer box', async () => {
    await open();
    await startLesson();
    await answer();
    await finishReply();
    // Read to the end of the long question, answer it, and wait at the box.
    await run(`document.querySelector('#lesson-input').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await answer();
    await finishReply();
    const at = await top('#lesson-prompt');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(100);
  });

  it('opens a long chat reply at its first line, and leaves a student who scrolled back alone', async () => {
    await open(390, 839);
    await click('#btn-ask');
    await until(`!document.querySelector('#btn-send').disabled`);
    const ask = async () => {
      held = null;
      await run(`document.querySelector('#chat-input').value = 'Why?'`);
      await click('#btn-send');
      for (let i = 0; i < 100 && !held; i++) await wait(20);
    };
    const replied = () => until(`!document.querySelector('#btn-send').disabled`);
    await ask();
    held();
    await replied();
    const first = await run(`(() => { const box = document.querySelector('#chat-messages'); return [...box.querySelectorAll('.assistant')].at(-1).getBoundingClientRect().top - box.getBoundingClientRect().top; })()`);
    expect(Math.abs(first)).toBeLessThanOrEqual(2);
    await ask();
    await run(`document.querySelector('#chat-messages').scrollTop = 40`);
    held();
    await replied();
    expect(await run(`document.querySelector('#chat-messages').scrollTop`)).toBe(40);
  });

  it.each([[390, 664], [375, 548], [390, 360], [839, 352], [206, 420]])('keeps the Ask composer reachable at %i×%i', async (width, height) => {
    await open(width, height);
    await click('#btn-ask');
    await until(`document.querySelector('#view-chat').open && !document.querySelector('#view-account').open`);
    for (const field of ['#chat-input', '#btn-send']) {
      expect(await run(`(() => { const e = document.querySelector('${field}'); e.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id; })()`)).toBe(field.slice(1));
    }
  });

  it('gives every control of the lesson a 44px touch target', async () => {
    await open();
    await startLesson();
    const small = await run(`[...document.querySelectorAll('.brand, button, input, select, summary')]
      .map((e) => [e.id || e.textContent.trim(), e.getBoundingClientRect()])
      .filter(([, r]) => r.width && (r.height < 44 || r.width < 44)).map(([name, r]) => name + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))`);
    expect(small).toEqual([]);
  });

  it('keeps the answer field usable at 200% zoom', async () => {
    await open(206, 420);
    await startLesson();
    expect(await run(`document.querySelector('#lesson-input').getBoundingClientRect().width`)).toBeGreaterThanOrEqual(140);
    expect(await run('document.documentElement.scrollWidth - innerWidth')).toBe(0);
  });

  // #460: the home has one lead action until the learner explicitly chooses a course.
  it('leads with Continue and shows the next action for a course chosen in the switcher', async () => {
    await open();
    expect(await run(`document.querySelector('#welcome-courses .primary').textContent`)).toBe('▶ Continue');
    expect(await run(`!!document.querySelector('#btn-next').getClientRects().length`)).toBe(false);
    await click('#btn-topics');
    await run(`(() => {
      const picker = document.querySelector('#active-topic');
      picker.value = 'alpha';
      picker.dispatchEvent(new Event('change'));
    })()`);
    await until(`!document.querySelector('#view-topics').open`);
    expect(await run(`document.querySelector('#selected-course').textContent`)).toBe('Alpha');
    expect(await run(`!!document.querySelector('#btn-next').getClientRects().length`)).toBe(true);
    expect(await run(`document.activeElement.id`)).toBe('btn-next');
  });

  // #365: the same visible outline should follow keyboard focus from the action into the field.
  it('draws a keyboard focus outline around the lesson answer field', async () => {
    await open();
    await startLesson();
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const focus = await run(`(() => {
      const input = document.querySelector('#lesson-input');
      const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(input);
      return [document.activeElement === input, outlineStyle, outlineWidth, outlineOffset];
    })()`);
    expect(focus).toEqual([true, 'solid', '2px', '3px']);
  });

  // #365: the existing loading label remains visible with a stationary indicator.
  it('stops the loading spinner when reduced motion is requested', async () => {
    await open();
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try {
      expect(await run(`getComputedStyle(document.querySelector('.spinner')).animationName`)).toBe('none');
    } finally {
      await send('Emulation.setEmulatedMedia', { features: [] });
    }
  });

  // #25: headless Chrome has the Web Speech API; deleting it stands in for a browser without it.
  it('shows the microphone buttons only where the browser can recognise speech', async () => {
    const shown = () => run(`['#btn-lesson-voice', '#btn-chat-voice'].map((s) => getComputedStyle(document.querySelector(s)).display !== 'none')`);
    await open();
    await startLesson();
    expect(await run(`!!(window.SpeechRecognition || window.webkitSpeechRecognition)`)).toBe(true);
    expect(await shown()).toEqual([true, true]);
    const { result } = await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.SpeechRecognition; delete window.webkitSpeechRecognition;' });
    try {
      await open();
      await startLesson();
      expect(await run(`!!(window.SpeechRecognition || window.webkitSpeechRecognition)`)).toBe(false);
      expect(await shown()).toEqual([false, false]);
    } finally {
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: result.identifier });
    }
  });

  // #365: an enlarged hero heading must leave the demo in the viewport's scroll column.
  it('keeps the public demo reachable at 200% text size', async () => {
    await size(390, 664);
    await send('Page.navigate', { url: `${base}/index.html` });
    await until("location.pathname === '/index.html' && !document.querySelector('#demo-form').hidden && document.fonts.status === 'loaded'");
    const layout = await run(`(() => {
      document.documentElement.style.fontSize = '200%';
      const field = document.querySelector('#demo-form input');
      field.scrollIntoView({ behavior: 'instant' });
      const rect = field.getBoundingClientRect();
      return [document.documentElement.clientWidth, document.documentElement.scrollWidth, getComputedStyle(field).fontSize,
        rect.top >= 0 && rect.bottom <= innerHeight && rect.right <= document.documentElement.clientWidth];
    })()`);
    expect(layout).toEqual([390, 390, '32px', true]);
  });

  it('keeps the onboarding question and answer field together above a keyboard', async () => {
    onboarded = false;
    try {
      await open(390, 360);
      const box = await run(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect();
        const m = document.querySelector('#onboarding-modal');
        return { question: r('#onboarding-chat .chat-msg').top, input: r('#onboarding-input').bottom, send: r('#btn-onboard-send').bottom, height: innerHeight, hidden: m.scrollHeight - m.clientHeight }; })()`);
      expect(box.hidden).toBe(0); // the whole dialog fits: nothing to scroll between reading and answering
      expect(box.question).toBeGreaterThanOrEqual(0);
      expect(box.input).toBeLessThanOrEqual(box.height);
      expect(box.send).toBeLessThanOrEqual(box.height);
    } finally {
      onboarded = true;
    }
  });
});
