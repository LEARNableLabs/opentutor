import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { browserSource, learnScripts, readStylesheet, trackLearnerPanels } from './helpers/browser-scripts.js';

// Runs the real frontend against a DOM double. `window` is the global, as in a
// browser, so app.js's fetch wrapper is the fetch every call goes through.
function frontend(route, search = '', options = {}) {
  const html = fs.readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
  const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  let focused = null;
  const timers = [];
  const element = (classes = '') => {
    const names = new Set(classes.split(' '));
    const listeners = new Map();
    const attributes = new Map();
    return {
      value: '', textContent: '', innerHTML: '', disabled: false, dataset: {}, style: {}, children: [],
      classList: { add: (v) => names.add(v), remove: (v) => names.delete(v), contains: (v) => names.has(v), toggle: (v, force) => (force ? names.add(v) : names.delete(v)) },
      addEventListener: (name, fn) => listeners.set(name, fn),
      setAttribute: (name, value) => attributes.set(name, value),
      getAttribute: (name) => attributes.get(name) ?? null,
      click() { return listeners.get('click')?.(); },
      dispatch(name, event = { preventDefault() {} }) { return listeners.get(name)?.(event); },
      focus() { focused = this; },
      appendChild(child) { child.parent = this; this.children.push(child); },
      prepend(child) { child.parent = this; this.children.unshift(child); },
      replaceWith(other) { this.parent.children[this.parent.children.indexOf(this)] = other; },
      replaceChildren(...nodes) { this.children = nodes; },
      remove() { if (!this.parent) return; const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); },
      querySelector() { return null; }, querySelectorAll() { return []; },
      matches: () => false, // no layout in a double, so no chat bubble to fit (#305)
    };
  };
  const nodes = new Map([...html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)].map(([tag, id]) => [`#${id}`, element(tag.match(/class="([^"]+)"/)?.[1])]));
  const picker = nodes.get('#active-topic');
  Object.defineProperty(picker, 'options', { get: () => picker.children });
  const $ = (s) => nodes.get(s);
  const root = element();
  root.getAttribute = (name) => root.dataset[name.slice(5)] ?? null;
  root.setAttribute = (name, value) => { root.dataset[name.slice(5)] = value; };
  root.removeAttribute = (name) => { delete root.dataset[name.slice(5)]; };
  const calls = [];
  const base = {
    '/api/account': [200, { user: { id: 'acct-1' } }],
    '/api/progress': [200, { active_topics: [] }],
    '/api/topic-build': [200, []],
    '/api/user': [200, { hasProfile: true }],
    '/api/openrouter': [200, { connected: false, trialLessons: 3, trialLessonsLeft: 3, limitRemaining: null, chat: { remaining: 10 } }],
  };
  const context = vm.createContext({
    document: {
      documentElement: root, querySelector: $, createElement: (tag) => ({ ...element(), tagName: tag?.toUpperCase() }), querySelectorAll: () => [],
      get activeElement() { return focused; },
      set activeElement(element) { focused = element; },
    },
    localStorage: options.storage ?? { getItem: () => null, removeItem() {} }, sessionStorage: { removeItem() {} },
    location: { search, hash: options.hash ?? '', pathname: '/learn.html', assign: vi.fn(), replace: vi.fn(), reload: vi.fn() },
    history: { replaceState: vi.fn() },
    Response, Headers, URL, URLSearchParams, TextDecoder, AbortController, console, setTimeout: (fn) => (timers.push(fn), 0), clearTimeout() {},
    ResizeObserver: class { observe() {} },
    fetch: async (url, init = {}) => {
      calls.push({ url, init });
      const answer = await (route(url, init) || base[url] || [200, {}]); // a route may answer later
      if (answer instanceof Response) return answer; // e.g. a stream
      const [status, body] = answer;
      return new Response(JSON.stringify(body), { status });
    },
  });
  context.window = context;
  trackLearnerPanels($);
  learnScripts(html, context);
  vm.runInContext(browserSource(source), context);
  // Timers wait until a test runs them, as a browser runs them after the current task.
  return { $, calls, context, focused: () => focused, runTimers: () => timers.splice(0).forEach((fn) => fn()) };
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(setImmediate); };

const trialChatStatus = (remaining, reason) => [200, {
  connected: false, trialLessons: 3, trialLessonsLeft: 3, limitRemaining: null, chat: { remaining, reason },
}];

it.each([
  [0, 'chat_limit', 'free chat turns'],
  [2, 'daily_limit', 'today'],
  [null, 'reconnect', 'key'],
])('restores Learn and disables an unavailable Ask composer before typing (%s, %s) (#462)', async (remaining, reason, text) => {
  const { $, calls, context } = frontend((url) => url === '/api/openrouter' ? trialChatStatus(remaining, reason) : null, '', { hash: '#chat' });
  await settle();
  expect($('#view-chat').open).toBe(false);
  expect(context.history.replaceState).toHaveBeenCalledWith(null, '', '/learn.html');
  await $('#btn-ask').click();
  await settle();
  expect($('#chat-status').textContent).toContain(text);
  expect($('#chat-input').disabled).toBe(true);
  expect($('#btn-chat-voice').disabled).toBe(true);
  expect($('#btn-chat-key').classList.contains('hidden')).toBe(false);
  $('#chat-input').value = 'Why?';
  await $('#btn-send').click();
  expect(calls.some(({ url }) => url === '/api/chat')).toBe(false);
  expect($('#chat-messages').children).toHaveLength(0);
});

it('shows the last free chat turn and disables Ask as soon as it is spent (#462)', async () => {
  let remaining = 1;
  const { $ } = frontend((url) => {
    if (url === '/api/openrouter') return trialChatStatus(remaining, remaining ? undefined : 'chat_limit');
    if (url === '/api/chat') { remaining--; return [200, { reply: 'Here is why.' }]; }
    return null;
  });
  await settle();
  await $('#btn-ask').click();
  await settle();
  expect($('#chat-status').textContent).toBe('1 free chat turn left.');
  expect($('#chat-input').disabled).toBe(false);
  $('#chat-input').value = 'Why?';
  await $('#btn-send').click();
  await settle();
  expect($('#chat-status').textContent).toContain('free chat turns');
  expect($('#chat-input').disabled).toBe(true);
  expect($('#chat-messages').children.some((n) => n.innerHTML.includes('Here is why.'))).toBe(true);
});

it('rechecks a saved key on reopening Ask and preserves the draft if the key was revoked (#462)', async () => {
  const connected = { connected: true, provider: 'openrouter', chat: { remaining: null } };
  let keyStatus = [200, connected];
  const { $, calls } = frontend((url) => url === '/api/openrouter' ? keyStatus : null);
  await settle();
  await $('#btn-ask').click();
  await settle();
  expect($('#chat-input').disabled).toBe(false);
  $('#chat-input').value = 'My saved draft';
  $('#close-chat').click();

  const before = calls.filter(({ url }) => url === '/api/openrouter').length;
  let finishLookup;
  keyStatus = new Promise((resolve) => { finishLookup = resolve; });
  $('#btn-ask').click();
  expect(calls.filter(({ url }) => url === '/api/openrouter')).toHaveLength(before + 1);
  expect($('#chat-status').textContent).toContain('Checking');
  expect($('#chat-input').disabled).toBe(true);
  expect($('#btn-chat-voice').disabled).toBe(true);
  expect($('#btn-send').disabled).toBe(true);

  finishLookup([200, { ...connected, chat: { remaining: null, reason: 'reconnect' } }]);
  await settle();
  expect($('#chat-status').textContent).toBe('Your provider key needs to be updated.');
  expect($('#btn-chat-key').textContent).toBe('Manage key');
  expect($('#chat-input').disabled).toBe(true);
  expect($('#chat-input').value).toBe('My saved draft');
  await $('#btn-send').click();
  expect(calls.some(({ url }) => url === '/api/chat')).toBe(false);
});

it.each([true, false])('loads the workspace and allows sign-out when storage throws (including reads: %s) (#323)', async (blockReads) => {
  const blocked = () => { throw new DOMException('Storage is blocked', 'SecurityError'); };
  const { $, calls, context } = frontend((url, init) => {
    if (url === '/api/account' && init.method === 'POST') return [200, {}];
    return null;
  }, '', { storage: { getItem: blockReads ? blocked : () => null, setItem: blocked, removeItem: blocked } });
  await settle();
  expect(calls.map((c) => c.url)).toEqual(expect.arrayContaining(['/api/user', '/api/openrouter']));
  await $('#btn-signout').click();
  expect(context.location.assign).toHaveBeenCalledWith('/');
});

it('shows a self-signup account how many free lessons it has left', async () => {
  const { $ } = frontend((url) => (url === '/api/openrouter' ? [200, { connected: false, trialLessons: 3, trialLessonsLeft: 2, limitRemaining: null }] : null));
  await settle();
  expect($('#key-status').textContent).toBe('2 of 3 free lessons left. Preparing a new lesson uses one free lesson before you answer.');
  expect($('#key-status').classList.contains('hidden')).toBe(false);
});

it('turns any 402 into the connect banner, in the server\'s words, and shows the error instead of "undefined"', async () => {
  const refusal = { error: 'Chatting with OpenTutor needs your OpenRouter account.', connect: true, reason: 'chat' };
  const { $ } = frontend((url) => (url === '/api/chat' ? [402, refusal] : null));
  await settle();
  $('#chat-input').value = 'hi';
  await $('#btn-send').click();
  await settle();
  expect($('#connect-banner').classList.contains('hidden')).toBe(false);
  expect($('#connect-message').textContent).toBe(refusal.error);
  expect($('#chat-messages').children.some((n) => String(n.innerHTML + n.textContent).includes('undefined'))).toBe(false);
});

// #180: a spent daily trial budget reaches the page as the connect prompt, from either lesson path.
const DAILY = { error: 'Free lessons are used up for today. Connect OpenRouter, add a provider key, or come back tomorrow.', connect: true, reason: 'daily_limit' };
it.each([
  ['a 402', () => new Response(JSON.stringify(DAILY), { status: 402 })],
  ['one SSE error event', () => new Response(`event: error\ndata: ${JSON.stringify(DAILY)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })],
])('shows the daily trial limit in the connect banner when a lesson gets %s', async (_case, reply) => {
  const { $ } = frontend((url) => (url === '/api/lesson' ? reply() : null));
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();
  expect($('#connect-banner').classList.contains('hidden')).toBe(false);
  expect($('#connect-message').textContent).toBe(DAILY.error);
});

it('sends the student to OpenRouter, and finishes the connection when they come back', async () => {
  const { $, calls, context } = frontend((url, init) => {
    if (url !== '/api/openrouter' || init.method !== 'POST') return null;
    return JSON.parse(init.body).action === 'start'
      ? [200, { url: 'https://openrouter.ai/auth?code_challenge=x' }]
      : [200, { connected: true, freeTier: false, limitRemaining: null }];
  }, '?code=abc123');
  await settle();
  const connect = calls.find((c) => c.url === '/api/openrouter' && c.init.method === 'POST');
  expect(JSON.parse(connect.init.body)).toEqual({ action: 'connect', code: 'abc123' });
  expect(context.history.replaceState).toHaveBeenCalledWith(null, '', '/learn.html');
  await $('#btn-connect').click();
  await settle();
  expect($('#btn-connect').disabled).toBe(false);
  expect(context.location.assign).toHaveBeenCalledWith('https://openrouter.ai/auth?code_challenge=x');
});

it('tells the student when OpenRouter cannot be reached', async () => {
  const { $ } = frontend((url, init) => {
    if (url === '/api/openrouter' && init.method === 'POST') throw new Error('offline');
    return null;
  });
  await settle();
  await $('#btn-connect').click();
  await settle();
  expect($('#connect-message').textContent).toBe('Could not reach OpenRouter. Please try again.');
  expect($('#btn-connect').disabled).toBe(false);
});

it.each(['not-a-shipped-topic', 'INVALID', ''])('consumes unrecognized topic link %j without starting a build (#323)', async (topic) => {
  const catalog = [{ slug: 'game-theory', topic: 'Game theory', total: 29, level: 'All levels', preview: [] }];
  const { calls, context } = frontend((url) => (url === '/api/catalog' ? [200, catalog] : null), `?topic=${topic}`);
  await settle();
  expect(calls.some((c) => c.url === '/api/add-topic')).toBe(false);
  expect(context.history.replaceState).toHaveBeenCalledWith(null, '', '/learn.html');
});

it('pre-selects the linked topic once and restores the latest topic on reload (#323)', async () => {
  const catalog = [{ slug: 'game-theory', topic: 'Game theory', total: 29, level: 'All levels', preview: [] }];
  const adding = deferred();
  const route = (url) => {
    if (url === '/api/catalog') return [200, catalog];
    if (url === '/api/add-topic') return adding.promise;
    if (url === '/api/progress') return [200, { active_topics: ['game-theory', 'other'], history: [{ topic: 'other' }] }];
    return null;
  };
  const { $, calls, context } = frontend(route, '?topic=game-theory&view=latest', { hash: '#learn' });
  await settle();
  const addTopic = calls.find((c) => c.url === '/api/add-topic');
  expect(addTopic).toBeTruthy();
  expect(JSON.parse(addTopic.init.body)).toEqual({ topic: 'game-theory', level: 'intermediate', bySlug: true });
  expect(context.history.replaceState).not.toHaveBeenCalled();
  adding.resolve([200, { slug: 'game-theory', status: 'existing', lessonCount: 29 }]);
  await settle();
  expect($('#active-topic').value).toBe('game-theory');
  expect(context.history.replaceState).toHaveBeenCalledWith(null, '', '/learn.html?view=latest#learn');
  const reload = frontend(route, new URL(context.history.replaceState.mock.calls[0][2], 'http://localhost').search);
  await settle();
  expect(reload.$('#active-topic').value).toBe('other');
  expect(reload.calls.some((c) => c.url === '/api/add-topic')).toBe(false);
});

it('a review reminder link selects one of the student\'s own courses without building anything (#593)', async () => {
  const route = (url) => {
    if (url === '/api/catalog') return [200, [{ slug: 'game-theory', topic: 'Game theory', total: 29, level: 'All levels', preview: [] }]];
    if (url === '/api/progress') return [200, { active_topics: ['game-theory', 'my-sourdough'], history: [{ topic: 'game-theory' }] }];
    return null;
  };
  const { $, calls, context } = frontend(route, '?topic=my-sourdough');
  await settle();
  expect($('#active-topic').value).toBe('my-sourdough');
  expect(calls.some((c) => c.url === '/api/add-topic')).toBe(false);
  expect(context.history.replaceState).toHaveBeenCalledWith(null, '', '/learn.html');
});

it('keeps a signed-in student on the page during a sign-in outage, and sends only an ended session to login', async () => {
  const unavailable = [503, { error: 'Sign-in is temporarily unavailable.' }];
  for (const account of [
    () => unavailable,
    (init) => (init.method === 'POST' ? unavailable : [200, { user: null }]),
  ]) {
    const { $, context } = frontend((url, init) => (url === '/api/account' ? account(init) : null));
    await settle();
    expect(context.location.replace).not.toHaveBeenCalled();
    expect($('#empty-state').textContent).toMatch(/refresh/i);
  }
  const { context } = frontend((url, init) => {
    if (url !== '/api/account') return null;
    return init.method === 'POST' ? [401, { error: 'Your session expired.' }] : [200, { user: null }];
  }, '?topic=game-theory');
  await settle();
  expect(context.location.replace).toHaveBeenCalledWith('/login.html?topic=game-theory');
  expect(context.history.replaceState).not.toHaveBeenCalled();
});

it('reports an outage when a mid-session refresh fails, instead of sending the student to login', async () => {
  const { $, context } = frontend((url, init) => {
    if (url === '/api/chat') return [401, { error: 'Please sign in again.' }];
    if (url === '/api/account' && init.method === 'POST') return [503, { error: 'Sign-in is temporarily unavailable. Please try again.' }];
    return null;
  });
  await settle();
  $('#chat-input').value = 'hi';
  await $('#btn-send').click();
  await settle();
  expect(context.location.assign).not.toHaveBeenCalled();
  expect($('#chat-messages').children.some((n) => String(n.innerHTML + n.textContent).includes('temporarily unavailable'))).toBe(true);
});

it('never mistakes an error response for data: no onboarding for a returning student, no empty topic list', async () => {
  const outage = [503, { error: 'Sign-in is temporarily unavailable. Please try again.' }];
  const user = frontend((url, init) => {
    if (url === '/api/user') return [401, { error: 'Please sign in again.' }];
    return url === '/api/account' && init.method === 'POST' ? outage : null;
  });
  await settle();
  expect(user.$('#onboarding-overlay').classList.contains('hidden')).toBe(true);
  const progress = frontend((url) => (url === '/api/progress' ? outage : null));
  await settle();
  expect(progress.$('#empty-state').textContent).toMatch(/refresh/i);
  expect(progress.calls.some((c) => c.url === '/api/user')).toBe(false);
});

// #155: a student with topics has been onboarded, whatever their profile says.
// The overlay used to come back on every visit and spend their free messages.
it.each([
  [{ hasProfile: false, onboarded: true }, 'stays hidden for a student who already has topics', true],
  [{ hasProfile: false, onboarded: false }, 'opens for a new student', false],
])('onboarding with %j %s', async (user, _case, hidden) => {
  const { $ } = frontend((url) => (url === '/api/user' ? [200, user] : null));
  await settle();
  expect($('#onboarding-overlay').classList.contains('hidden')).toBe(hidden);
});

// #167: the onboarding dialog is modal, so the page behind it is inert while it is open.
it('makes the page behind the onboarding dialog inert until the dialog closes', async () => {
  const { $ } = frontend((url) => (url === '/api/user' ? [200, { hasProfile: false, onboarded: false }] : url === '/api/topics' ? [200, []] : null));
  await settle();
  expect($('#onboarding-overlay').classList.contains('hidden')).toBe(false);
  expect($('#app').inert).toBe(true);
  await $('#btn-onboard-browse').click();
  expect($('#onboarding-overlay').classList.contains('hidden')).toBe(true);
  expect($('#app').inert).toBe(false);
});

it('focuses the first question after the onboarding tour closes (#460, #464)', async () => {
  const start = { reply: 'Why?', lesson: { module: 'M', day: 1, title: 'T' }, step: 0, totalSteps: 3 };
  const { $, focused } = frontend((url) => ({
    '/api/user': [200, { hasProfile: false, onboarded: false }],
    '/api/onboard': [200, { reply: 'Game theory it is.', confirmedTopic: 'game-theory' }],
    '/api/add-topic': [200, { slug: 'game-theory', status: 'existing', lessonCount: 29 }],
    '/api/topics': [200, []],
    '/api/lesson': [200, start],
  })[url] || null);
  await settle();
  $('#onboarding-input').value = 'Game theory, please';
  await $('#btn-onboard-send').click();
  await settle();
  // #272: a short tour of the learner tools waits for the student, focused on its one button.
  expect(focused()).toBe($('#btn-tour-start'));
  await $('#btn-tour-start').click();
  await settle();
  expect($('#onboarding-overlay').classList.contains('hidden')).toBe(true);
  expect($('#app').inert).toBe(false);
  expect(focused()).toBe($('#lesson-prompt'));
});

it('keeps an over-long answer or message in its box and says why, instead of sending it', async () => {
  const start = { reply: 'Why?', lesson: { module: 'M', day: 1, title: 'T' }, step: 0, totalSteps: 4 };
  const { $, calls } = frontend((url) => (url === '/api/lesson' ? [200, start] : null));
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();
  const long = 'x'.repeat(4001);
  $('#lesson-input').value = long;
  await $('#btn-lesson-answer').click();
  $('#onboarding-input').value = long;
  await $('#btn-onboard-send').click();
  await settle();
  expect(calls.filter((c) => c.url === '/api/lesson')).toHaveLength(1); // the start, not the answer
  expect(calls.some((c) => c.url === '/api/onboard')).toBe(false);
  expect([$('#lesson-input').value, $('#onboarding-input').value]).toEqual([long, long]);
  expect($('#lesson-status').textContent).toContain('4,000 characters');
  expect($('#onboarding-chat').children.some((n) => String(n.innerHTML + n.textContent).includes('4,000 characters'))).toBe(true);
});

// #159: a reload resumes the lesson in progress; the page says so and shows where it was.
it('shows a resumed lesson\'s last tutor message, with a note that it picked up where it left off', async () => {
  const resumed = { reply: 'So what would change if the payoffs did?', lesson: { module: 'M', day: 1, title: 'T' }, step: 1, totalSteps: 3, done: false, resumed: true };
  const { $ } = frontend((url) => (url === '/api/lesson' ? [200, resumed] : null));
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();
  expect($('#lesson-note').textContent).toBe('Picking up where you left off.');
  expect($('#lesson-prompt').children[0].innerHTML).toContain(resumed.reply);
  expect($('#lesson-input-area').classList.contains('hidden')).toBe(false);
});

// #149: an open BLOCK starts a review lesson; the page says why before the question.
it('shows a review lesson\'s note before its question, and names it in the lesson header', async () => {
  const review = { reply: 'Explain **alpha** in your own words.', lesson: { module: 'M', day: 7, title: 'Review: alpha', review: true }, step: 0, totalSteps: 3, done: false, note: "Let's revisit alpha before moving on." };
  const { $ } = frontend((url) => (url === '/api/lesson' ? [200, review] : null));
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();
  expect($('#lesson-note').textContent).toBe(review.note);
  expect($('#lesson-prompt').children[0].innerHTML).toContain('Explain <strong>alpha</strong> in your own words.');
  expect($('#lesson-meta').textContent).toBe('M — Day 7: Review: alpha');
});

// A lesson on its last step: `last` answers the student's answer, and `route` any other request.
async function lastStep(last, route = () => null) {
  const start = { reply: 'Why?', lesson: { module: 'M', day: 1, title: 'T' }, step: 0, totalSteps: 3, done: false };
  const page = frontend((url, init) => {
    if (url !== '/api/lesson') return route(url, init);
    return JSON.parse(init.body).answer ? [200, { reply: 'Well reasoned.', step: 3, totalSteps: 3, lesson: start.lesson, ...last }] : [200, start];
  });
  await settle();
  page.$('#active-topic').value = 'demo';
  await page.$('#btn-next').click();
  await settle();
  return page;
}
const starts = (calls) => calls.filter((c) => c.url === '/api/lesson' && !JSON.parse(c.init.body).answer).length;

it('never sends a blank answer', async () => {
  const { $, calls } = await lastStep({ done: false });
  $('#lesson-input').value = '   ';
  await $('#btn-lesson-answer').click();
  await settle();
  expect(calls.filter((c) => c.url === '/api/lesson')).toHaveLength(1); // the start, not the blank answer
});

// #159: the route said a finished lesson was not saved, and the page never showed it,
// then celebrated the progress. It says so instead, and Next Lesson still continues.
// #353: the picker can be out of view, so either closing message needs its own Next lesson button.
it.each([
  ['celebrates a finished lesson that was saved', {}, true],
  ['warns, and does not celebrate, when a finished lesson could not be saved', { warning: 'This lesson could not be saved — your progress may not be recorded.' }, false],
])('%s', async (_case, extra, celebrates) => {
  const { $, calls } = await lastStep({ done: true, ...extra });
  $('#lesson-input').value = 'because the payoffs change';
  await $('#btn-lesson-answer').click();
  await settle();
  const closing = $('#lesson-prompt').children.at(-1);
  expect(closing.className === 'lesson-celebration').toBe(celebrates);
  if (extra.warning) expect(closing.children[0].innerHTML).toContain(extra.warning);
  expect($('#lesson-input-area').classList.contains('hidden')).toBe(true);
  expect($('#btn-next').disabled).toBe(false);
  const next = closing.children.find((node) => node.textContent === 'Next lesson');
  expect(next?.type).toBe('button');
  await next.click();
  await settle();
  expect(starts(calls)).toBe(2);
  expect($('#lesson-input-area').classList.contains('hidden')).toBe(false);
});

// #292: the end-of-lesson message says how many days in a row, once the server has counted the lesson.
it('adds the streak the finished lesson kept going to the end-of-lesson message, and to the header', async () => {
  let answered = false;
  const progress = () => [200, { active_topics: ['demo'], history: [], streak: answered ? 4 : 3, lessonsThisWeek: answered ? 5 : 4, topics: [] }];
  const { $ } = await lastStep({ done: true }, (url) => (url === '/api/progress' ? progress() : null));
  expect($('#stats-line').textContent).toBe('🔥 3 days · 4 lessons this week');
  $('#lesson-input').value = 'because the payoffs change';
  answered = true;
  await $('#btn-lesson-answer').click();
  await settle();
  const celebration = $('#lesson-prompt').children.find((n) => n.className === 'lesson-celebration');
  expect(celebration.children[0].innerHTML).toContain('<strong>Lesson complete.</strong> 🔥 4 days in a row.');
  expect(celebration.children[2].textContent).toBe('Share');
  expect(celebration.children[3].textContent).toBe('Daily reminder');
  expect($('#stats-line').textContent).toBe('🔥 4 days · 5 lessons this week');
});

// #310: the server counts the streak in the student's days only if the page says where they are.
it('names its time zone every time it asks for progress', async () => {
  const f = frontend(() => null);
  await settle();
  await f.context.loadProgress();
  const asked = f.calls.filter((c) => c.url === '/api/progress');
  expect(asked.length).toBeGreaterThanOrEqual(2); // the topic picker's read, and the numbers'
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const { init } of asked) expect(init.headers).toMatchObject({ 'X-Time-Zone': zone });
});

// Review of #308: an older answer arriving last must not take the numbers back.
it('keeps the newest progress on screen when an older answer arrives late', async () => {
  const held = [];
  let hold = false, streak = 3;
  const f = frontend((url) => {
    if (url !== '/api/progress') return null;
    const answer = [200, { active_topics: ['demo'], streak, lessonsThisWeek: streak, topics: [] }];
    return hold ? new Promise((resolve) => held.push(() => resolve(answer))) : answer;
  });
  await settle();
  hold = true;
  const older = f.context.loadActiveTopics(); // asked before the lesson was counted, answers last
  await settle();
  hold = false;
  streak = 4;
  await f.context.loadProgress();
  expect(f.$('#stats-line').textContent).toBe('🔥 4 days · 4 lessons this week');
  streak = 3;
  held.forEach((release) => release());
  await older;
  await settle();
  expect(f.$('#stats-line').textContent).toBe('🔥 4 days · 4 lessons this week');
});

it('updates the Courses overlay\'s accuracy when the numbers arrive after the list', async () => {
  let release;
  const topics = [{ slug: 'knots', topic: 'Knots', total: 5, completed: 2, percent: 40 }];
  const { $ } = await lastStep({ done: true }, (url) => {
    if (url === '/api/topics') return [200, topics];
    if (url === '/api/progress') return release === undefined ? [200, { active_topics: ['knots'], topics: [] }]
      : new Promise((resolve) => { release = () => resolve([200, { active_topics: ['knots'], streak: 1, lessonsThisWeek: 1, topics: [{ slug: 'knots', accuracy: 67 }] }]); });
    return null;
  });
  release = null; // from now on /api/progress waits: the lesson's end asks, then Topics opens first
  $('#lesson-input').value = 'because the payoffs change';
  await $('#btn-lesson-answer').click();
  await $('#btn-topics').click();
  await settle();
  expect($('#topic-list').innerHTML).not.toContain('% accuracy');
  release();
  await settle();
  expect($('#topic-list').innerHTML).toContain('67% accuracy');
});

// Review of #308: a lesson finished while Topics was open moves its card on, count and bar included.
it('moves an open Topics card\'s lesson count forward when newer numbers arrive, never back', async () => {
  const topics = [{ slug: 'knots', topic: 'Knots', total: 5, completed: 2, percent: 40 }];
  let stat = { slug: 'knots', completed: 2, total: 5, percent: 40, accuracy: 50 };
  const f = frontend((url) => (url === '/api/topics' ? [200, topics] : url === '/api/progress' ? [200, { active_topics: ['knots'], topics: [stat] }] : null));
  await settle();
  await f.$('#btn-topics').click();
  await settle();
  expect(f.$('#topic-list').innerHTML).toContain('2 of 5 lessons<span class="topic-accuracy">50% accuracy</span>');

  stat = { slug: 'knots', completed: 3, total: 5, percent: 60, accuracy: 67 };
  await f.context.loadProgress();
  expect(f.$('#topic-list').innerHTML).toContain('3 of 5 lessons<span class="topic-accuracy">67% accuracy</span>');
  expect(f.$('#topic-list').innerHTML).toContain('width:60%');

  stat = { slug: 'knots', completed: 1, total: 5, percent: 20, accuracy: 67 }; // fewer than the card already shows
  await f.context.loadProgress();
  expect(f.$('#topic-list').innerHTML).toContain('3 of 5 lessons');
});

// Review of #308, round 3: a slow /api/topics answers after /api/progress, with the list as it was before the lesson.
it('keeps a newer lesson count when an older topic list arrives after it', async () => {
  const lists = [];
  const f = frontend((url) => {
    if (url === '/api/topics') return new Promise((resolve) => lists.push(() => resolve([200, [{ slug: 'knots', topic: 'Knots', total: 5, completed: 2, percent: 40 }]])));
    if (url === '/api/progress') return [200, { active_topics: ['knots'], topics: [{ slug: 'knots', completed: 3, total: 5, percent: 60, accuracy: 67 }] }];
    return null;
  });
  await settle();
  await f.$('#btn-topics').click();
  await settle();
  lists.forEach((release) => release());
  await settle();
  expect(f.$('#topic-list').innerHTML).toContain('3 of 5 lessons<span class="topic-accuracy">67% accuracy</span>');
  expect(f.$('#topic-list').innerHTML).toContain('width:60%');
});

// Review of #308, round 4: two topic lists in flight, and the older answers last.
it('never moves a card back when an older topic list arrives after a newer one', async () => {
  const requests = [];
  const list = (completed) => [{ slug: 'knots', topic: 'Knots', total: 5, completed, percent: completed * 20 }];
  const f = frontend((url) => {
    if (url === '/api/topics') return new Promise((resolve) => requests.push((completed) => resolve([200, list(completed)])));
    if (url === '/api/progress') return [200, { active_topics: ['knots'], topics: [] }]; // no numbers to vouch for the new count
    return null;
  });
  await settle();
  await f.$('#btn-topics').click();
  f.context.loadTopics(); // a second list asked for while the first is still out
  await settle();
  expect(requests.length).toBe(2);
  requests[1](3); // the newer request answers first: the lesson is counted
  await settle();
  expect(f.$('#topic-list').innerHTML).toContain('3 of 5 lessons');
  requests[0](2); // the older one, asked before the lesson was counted, answers last
  await settle();
  expect(f.$('#topic-list').innerHTML).toContain('3 of 5 lessons');
  expect(f.$('#topic-list').innerHTML).toContain('width:60%');
});

it('keeps keyboard focus on the same topic card when new numbers redraw the list', async () => {
  const topics = [{ slug: 'knots', topic: 'Knots', total: 5, completed: 2, percent: 40 }, { slug: 'bread', topic: 'Bread', total: 3, completed: 1, percent: 33 }];
  const f = frontend((url) => (url === '/api/topics' ? [200, topics] : null));
  await settle();
  await f.$('#btn-topics').click();
  await settle();
  // The double's list holds no elements of its own: hand it the cards a redraw makes, and focus one.
  const card = (slug) => ({ dataset: { slug }, addEventListener() {}, focus: vi.fn(), closest() { return this; } });
  const drawn = [card('knots'), card('bread')];
  f.$('#topic-list').querySelectorAll = () => drawn;
  f.context.document.activeElement = card('bread');
  await f.context.loadProgress();
  expect(drawn[1].focus).toHaveBeenCalled();
  expect(drawn[0].focus).not.toHaveBeenCalled();
});

it('still celebrates a finished lesson when its streak cannot be loaded', async () => {
  const { $ } = await lastStep({ done: true }, (url) => (url === '/api/progress' ? [500, { error: 'down' }] : null));
  $('#lesson-input').value = 'because the payoffs change';
  await $('#btn-lesson-answer').click();
  await settle();
  const celebration = $('#lesson-prompt').children.find((n) => n.className === 'lesson-celebration');
  const status = celebration.children[0].innerHTML;
  expect(status).toContain('Lesson complete.');
  expect(status).not.toContain('🔥');
});

// #150: a reply is model output, and model output can carry text from the research
// sources. Markdown is rendered; HTML in the reply is shown as text, never parsed.
it('shows HTML in a tutor reply as text, while still rendering its markdown', async () => {
  const reply = 'Try **this**: <img src=x onerror="alert(1)"> and <script>steal()</script>';
  const { $ } = frontend((url) => (url === '/api/chat' ? [200, { reply }] : null));
  await settle();
  $('#chat-input').value = 'hi <b>there</b>';
  await $('#btn-send').click();
  await settle();
  const html = $('#chat-messages').children.map((n) => n.innerHTML).join('\n');
  expect(html).toContain('<strong>this</strong>');
  expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  expect(html).not.toMatch(/<img|<script|<b>/);
});

// #160: a self-signup account deletes itself, behind a typed confirmation.
async function confirmDelete($, text = 'DELETE') {
  await $('#btn-delete-account').click();
  $('#delete-account-text').value = text;
  $('#delete-account-text').dispatch('input');
  await $('#delete-account-form').dispatch('submit');
}
const deletions = (calls) =>
  calls.filter((c) => c.url === '/api/account' && JSON.parse(c.init.body || '{}').action === 'delete');

it.each([
  ['a self-signup account', true, { user: { id: 'acct-1' } }],
  ['a self-signup account whose session was just refreshed', true, { user: null }, { user: { id: 'acct-1' } }],
  ['a student the operator created', false, { user: { id: 'carol' } }],
  ['the owner', false, { user: { id: null, name: 'Your workspace' } }],
  ['a local install', false, { user: null, local: true }],
])('%s sees Delete account: %s', async (_who, visible, session, refreshed) => {
  const { $ } = frontend((url, init) => (url === '/api/account' ? [200, init.method === 'POST' ? refreshed : session] : null));
  await settle();
  expect($('#btn-delete-account').classList.contains('hidden')).toBe(!visible);
});

it.each([[null], [''], ['delete'], ['DELETE ']])('sends nothing when the confirmation is %j', async (answer) => {
  const { $, calls, context } = frontend(() => null);
  await settle();
  await confirmDelete($, answer ?? '');
  expect($('#delete-account-submit').disabled).toBe(true);
  expect(deletions(calls)).toEqual([]);
  expect(context.location.assign).not.toHaveBeenCalled();
});

it('deletes the account once the student types DELETE, then leaves for the home page', async () => {
  const { $, calls, context } = frontend((url, init) => (url === '/api/account' && init.method === 'POST' ? [200, { ok: true }] : null));
  await settle();
  await confirmDelete($);
  expect(deletions(calls).map((c) => [c.init.method, JSON.parse(c.init.body)])).toEqual([['POST', { action: 'delete', confirm: 'DELETE' }]]);
  expect(context.location.assign).toHaveBeenCalledWith('/?deleted=1');
});

it.each([
  ['refuses', () => [500, { error: 'Your account could not be deleted. Please try again.' }], 'Your account could not be deleted. Please try again.'],
  ['cannot be reached', () => { throw new Error('offline'); }, 'Your account could not be deleted. Please try again.'],
])('stays and says why when the server %s', async (_how, answer, message) => {
  const { $, context } = frontend((url, init) => (url === '/api/account' && init.method === 'POST' ? answer() : null));
  await settle();
  await confirmDelete($);
  expect($('#delete-account-status').textContent).toBe(message);
  expect(context.location.assign).not.toHaveBeenCalled();
  expect(context.location.replace).not.toHaveBeenCalled();
});

// The fetch wrapper leaves /api/account alone, so account actions handle expiry themselves.
const accountPosts = (calls) =>
  calls.filter((c) => c.url === '/api/account' && c.init.method === 'POST').map((c) => JSON.parse(c.init.body).action);

it('refreshes an expired session and downloads the export after one retry', async () => {
  const data = { student: { id: 'acct-1' } };
  let exports = 0;
  const { $, calls, context, runTimers } = frontend((url, init) => {
    if (url !== '/api/account' || init.method !== 'POST') return null;
    if (JSON.parse(init.body).action === 'refresh') return [200, { user: { id: 'acct-1' } }];
    return ++exports === 1 ? [401, { error: 'Please sign in again.' }] : [200, data];
  });
  await settle();
  const link = context.document.createElement('a');
  link.click = vi.fn();
  vi.spyOn(context.document, 'createElement').mockReturnValueOnce(link);
  try {
    await $('#btn-export-data').click();
    expect(accountPosts(calls)).toEqual(['export', 'refresh', 'export']);
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.download).toBe('opentutor-data.json');
    expect(await (await fetch(link.href)).json()).toEqual(data);
  } finally {
    runTimers();
  }
});

it.each([
  ['the session has ended', [401, {}], '/login.html', false],
  ['the account changed', [200, { user: { id: 'acct-2' } }], null, true],
  ['sign-in is unavailable', [503, {}], null, false],
])('does not retry the export when %s', async (_reason, refreshed, redirect, reload) => {
  const { $, calls, context } = frontend((url, init) => {
    if (url !== '/api/account' || init.method !== 'POST') return null;
    return JSON.parse(init.body).action === 'refresh' ? refreshed : [401, { error: 'Please sign in again.' }];
  });
  await settle();
  await $('#btn-export-data').click();
  expect(accountPosts(calls)).toEqual(['export', 'refresh']);
  if (redirect) expect(context.location.assign).toHaveBeenCalledWith(redirect);
  else expect(context.location.assign).not.toHaveBeenCalled();
  expect(context.location.reload).toHaveBeenCalledTimes(Number(reload));
  if (refreshed[0] === 503) {
    expect($('#export-data-status').textContent).toBe('Sign-in is temporarily unavailable. Please try again.');
  }
});

it('refreshes an expired session once and retries the delete without asking again', async () => {
  let deletes = 0;
  const { $, calls, context } = frontend((url, init) => {
    if (url !== '/api/account' || init.method !== 'POST') return null;
    if (JSON.parse(init.body).action === 'refresh') return [200, { user: { id: 'acct-1' } }];
    return ++deletes === 1 ? [401, { error: 'Please sign in again to delete your account.' }] : [200, { ok: true }];
  });
  await settle();
  await confirmDelete($);
  expect(accountPosts(calls)).toEqual(['delete', 'refresh', 'delete']);
  expect(context.location.assign).toHaveBeenCalledWith('/?deleted=1');
});

it.each([
  ['has ended, to the login page', [401, { error: 'Your session expired. Please sign in again.' }], null],
  ['cannot be checked, with a message and no sign-out', [503, { error: 'Sign-in is temporarily unavailable. Please try again.' }], 'Sign-in is temporarily unavailable. Please try again.'],
])('when the refreshed session %s', async (_what, refreshed, message) => {
  const { $, calls, context } = frontend((url, init) => {
    if (url !== '/api/account' || init.method !== 'POST') return null;
    return JSON.parse(init.body).action === 'refresh' ? refreshed : [401, { error: 'Please sign in again to delete your account.' }];
  });
  await settle();
  await confirmDelete($);
  expect(accountPosts(calls)).toEqual(['delete', 'refresh']);
  if (message) {
    expect($('#delete-account-status').textContent).toBe(message);
    expect(context.location.assign).not.toHaveBeenCalled();
  } else {
    expect(context.location.assign).toHaveBeenCalledWith('/login.html');
  }
});

// #203: a returning student lands on their topic, not on an empty "Select a topic".
it('selects the topic of the most recent lesson for a returning student, and says so', async () => {
  const progress = {
    active_topics: ['astrophysics', 'game-theory'],
    history: [{ topic: 'astrophysics', lesson: 1 }, { topic: 'game-theory', lesson: 1 }],
  };
  const { $ } = frontend((url) => (url === '/api/progress' ? [200, progress] : null));
  await settle();
  expect($('#active-topic').value).toBe('game-theory');
  expect($('#empty-title').textContent).toBe('Ready for your next lesson?');
});

it('falls back to the first topic when the history names none of them', async () => {
  const progress = { active_topics: ['astrophysics', 'game-theory'], history: [{ topic: 'removed-topic', lesson: 3 }] };
  const { $ } = frontend((url) => (url === '/api/progress' ? [200, progress] : null));
  await settle();
  expect($('#active-topic').value).toBe('astrophysics');
});

it('picks once per page view: a deliberate "Select a topic" stays, a chosen topic stays while active', async () => {
  const progress = { active_topics: ['astrophysics', 'game-theory'], history: [] };
  const { $ } = frontend((url) => (url === '/api/progress' ? [200, progress] : null));
  await settle();
  const refreshChoices = async () => { await $('#btn-topics').click(); await settle(); await $('#close-topics').click(); };
  $('#active-topic').value = '';
  await refreshChoices();
  expect($('#active-topic').value).toBe('');
  $('#active-topic').value = 'astrophysics';
  await refreshChoices();
  expect($('#active-topic').value).toBe('astrophysics');
  progress.active_topics = ['game-theory'];
  await refreshChoices();
  expect($('#active-topic').value).toBe('game-theory');
});

// Review of #218: choosing a topic hides the list the student was in, so focus must go somewhere visible.
it('moves focus to Next lesson after a topic is chosen from the list', async () => {
  const { $, context, focused } = frontend((url) => (
    url === '/api/add-topic' ? [200, { status: 'existing', slug: 'game-theory', lessonCount: 27 }]
      : url === '/api/progress' ? [200, { active_topics: ['game-theory'] }]
        : null));
  await settle();
  await context.selectTopic('game-theory');
  await settle();
  expect(focused()).toBe($('#btn-next'));
});

// #460: the header opens dialogs, and their buttons expose the expanded state.
it('opens and closes the learner tools without switching the lesson to another view (#460)', async () => {
  const { $ } = frontend((url) => (url === '/api/topics' ? [200, []] : null));
  await settle();
  for (const [panel, button] of [['topics', '#btn-topics'], ['chat', '#btn-ask'], ['account', '#btn-account']]) {
    await $(button).click();
    expect($(`#view-${panel}`).open).toBe(true);
    expect($(button).getAttribute('aria-expanded')).toBe('true');
    await $(`#close-${panel}`).click();
    expect($(`#view-${panel}`).open).toBe(false);
    expect($(button).getAttribute('aria-expanded')).toBe('false');
  }
});

// #246: pasting a key is the other way to connect.
it('saves a pasted key, clears the field and closes the banner', async () => {
  const { $, calls } = frontend((url, init) => (url === '/api/openrouter' && init.method === 'POST' ? [200, { connected: true, freeTier: false, limitRemaining: 5 }] : null));
  await settle();
  $('#connect-banner').classList.remove('hidden');
  $('#key-input').value = '  sk-or-mine  ';
  await $('#key-form').dispatch('submit');
  await settle();
  const save = calls.find((c) => c.url === '/api/openrouter' && c.init.method === 'POST');
  expect(JSON.parse(save.init.body)).toEqual({ action: 'save', provider: 'openrouter', key: 'sk-or-mine' });
  expect($('#key-input').value).toBe('');
  expect($('#connect-banner').classList.contains('hidden')).toBe(true);
  expect($('#btn-save-key').disabled).toBe(false);
});

it('shows why a pasted key was refused, and keeps the banner open', async () => {
  const { $ } = frontend((url, init) => (url === '/api/openrouter' && init.method === 'POST' ? [400, { error: 'OpenRouter did not accept that key. Check it and try again.' }] : null));
  await settle();
  $('#connect-banner').classList.remove('hidden');
  $('#key-input').value = 'sk-or-typo';
  await $('#key-form').dispatch('submit');
  await settle();
  expect($('#connect-message').textContent).toBe('OpenRouter did not accept that key. Check it and try again.');
  expect($('#connect-banner').classList.contains('hidden')).toBe(false);
  expect($('#key-input').value).toBe(''); // a refused secret does not stay in the page
});

it('clears the key from the field even when the request fails', async () => {
  const { $ } = frontend((url, init) => {
    if (url === '/api/openrouter' && init.method === 'POST') throw new Error('offline');
    return null;
  });
  await settle();
  $('#key-input').value = 'sk-or-mine';
  await $('#key-form').dispatch('submit');
  await settle();
  expect($('#key-input').value).toBe('');
  expect($('#connect-message').textContent).toBe('Could not save the key. Please try again.');
});

it('does not send an empty key', async () => {
  const { $, calls } = frontend(() => null);
  await settle();
  $('#key-input').value = '   ';
  await $('#key-form').dispatch('submit');
  await settle();
  expect(calls.some((c) => c.url === '/api/openrouter' && c.init.method === 'POST')).toBe(false);
});

// #251: the Courses overlay says how hard a topic is and what to know first, escaped.
it('shows each topic\'s level and prerequisites on the Courses overlay', async () => {
  const topics = [
    { slug: 'knots', topic: 'Knots', total: 5, completed: 0, percent: 0, level: 'advanced', prerequisites: ['<img src=x>', 'string theory'] },
    { slug: 'mine', topic: 'Mine', total: 3, completed: 0, percent: 0, level: null, prerequisites: [] },
  ];
  const { $ } = frontend((url) => (url === '/api/topics' ? [200, topics] : null));
  await settle();
  await $('#btn-topics').click();
  await settle();
  const html = $('#topic-list').innerHTML;
  expect(html).toContain('Advanced');
  expect(html).toContain('Before you start: &lt;img src=x&gt;, string theory. Rusty on any of these? Ask the tutor as you go.');
  expect(html).not.toContain('<img src=x>');
  expect(html.match(/Before you start/g)).toHaveLength(1);
});

// #292: the streak and this week's lessons in the header. Nothing is shown as lost: no history, or a
// broken streak, leaves that part out rather than showing 0.
it.each([
  ['nothing for a student with no history', { active_topics: [], history: [], streak: 0, lessonsThisWeek: 0, topics: [] }, ''],
  ['nothing for an older response without the numbers', { active_topics: ['knots'] }, ''],
  ['only this week\'s lessons once the streak is broken', { active_topics: ['knots'], streak: 0, lessonsThisWeek: 2 }, '2 lessons this week'],
  ['the streak and this week\'s lessons', { active_topics: ['knots'], streak: 4, lessonsThisWeek: 5 }, '🔥 4 days · 5 lessons this week'],
  ['one of each', { active_topics: ['knots'], streak: 1, lessonsThisWeek: 1 }, '🔥 1 day · 1 lesson this week'],
  ['nothing it cannot count', { active_topics: ['knots'], streak: '<b>4</b>', lessonsThisWeek: -1 }, ''],
])('shows %s in the header', async (_case, progress, line) => {
  const { $ } = frontend((url) => (url === '/api/progress' ? [200, progress] : null));
  await settle();
  expect($('#stats-line').textContent).toBe(line);
  expect($('#stats-line').classList.contains('hidden')).toBe(!line);
});

it('shows a started topic\'s recent accuracy on the Courses overlay, and escapes its name', async () => {
  const topics = [
    { slug: 'knots', topic: '<img src=x onerror=alert(1)>', total: 5, completed: 2, percent: 40 },
    { slug: 'bread', topic: 'Bread', total: 3, completed: 1, percent: 33 },
    { slug: 'algebra', topic: 'Algebra', total: 4, completed: 0, percent: 0 },
  ];
  const progress = { active_topics: ['knots', 'bread'], streak: 1, lessonsThisWeek: 1, topics: [
    { slug: 'knots', accuracy: 67 },
    { slug: 'bread', accuracy: null }, // no graded lesson yet
    { slug: 'algebra', accuracy: '<img src=y>' },
  ] };
  const { $ } = frontend((url) => (url === '/api/topics' ? [200, topics] : url === '/api/progress' ? [200, progress] : null));
  await settle();
  await $('#btn-topics').click();
  await settle();
  const html = $('#topic-list').innerHTML;
  expect(html).toContain('2 of 5 lessons<span class="topic-accuracy">67% accuracy</span>');
  expect(html.match(/% accuracy/g)).toHaveLength(1);
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).not.toContain('<img');
});

const deferred = () => { let resolve; const promise = new Promise((r) => (resolve = r)); return { promise, resolve }; };
const NO_KEY = [200, { connected: false, trialLessons: 3, trialLessonsLeft: 0, limitRemaining: null }];

// #460: opening Ask is a detour from a lesson; setup is available in Account or after a refusal.
it('keeps key setup in Account when Ask opens during a full trial (#460)', async () => {
  const { $ } = frontend(() => null);
  await settle();
  await $('#btn-ask').click();
  expect($('#connect-banner').classList.contains('hidden')).toBe(true);
  expect($('#key-notice').classList.contains('hidden')).toBe(true);
  await $('#close-chat').click();
  await $('#btn-account').click();
  await $('#btn-manage-key').click();
  expect($('#view-account').open).toBe(true);
  expect($('#connect-banner').classList.contains('hidden')).toBe(false);
  expect($('#key-notice').classList.contains('hidden')).toBe(true);
});

it('keeps the draft and offers key setup if the last free turn is taken concurrently (#462)', async () => {
  const { $ } = frontend((url) => url === '/api/chat'
    ? [402, { error: 'You have used your free chat turns.', connect: true, reason: 'chat_limit' }] : null);
  await settle();
  await $('#btn-ask').click();
  expect($('#btn-chat-key').classList.contains('hidden')).toBe(true);
  $('#chat-input').value = 'Why?';
  await $('#btn-send').click();
  expect($('#chat-input').value).toBe('Why?');
  expect($('#chat-input').disabled).toBe(true);
  expect($('#chat-messages').children.some((n) => n.innerHTML.includes('Why?'))).toBe(false);
  expect($('#btn-chat-key').classList.contains('hidden')).toBe(false);
  expect($('#key-notice').classList.contains('hidden')).toBe(true);
  await $('#btn-chat-key').click();
  expect($('#view-account').open).toBe(true);
  expect($('#connect-message').textContent).toBe('You have used your free chat turns.');
});

it('dismisses the last-lesson notice and shows the exhausted trial when the status changes (#460)', async () => {
  let left = 1;
  const { $ } = frontend((url, init) => url === '/api/openrouter' && !init.method
    ? [200, { connected: false, trialLessons: 3, trialLessonsLeft: left }] : null);
  await settle();
  expect($('#key-notice-text').textContent).toBe('1 free lesson left.');
  await $('#btn-dismiss-key').click();
  expect($('#key-notice').classList.contains('hidden')).toBe(true);
  await $('#btn-account').click();
  await settle();
  expect($('#key-notice').classList.contains('hidden')).toBe(true);
  await $('#close-account').click();
  left = 0;
  await $('#btn-account').click();
  await settle();
  expect($('#key-notice').classList.contains('hidden')).toBe(false);
  expect($('#key-notice-text').textContent).toMatch(/free lessons have run out/);
  expect($('#btn-dismiss-key').classList.contains('hidden')).toBe(true);
});

it.each([
  ['a connected student', [200, { connected: true, trialLessons: 3, trialLessonsLeft: 0, limitRemaining: 5 }]],
  ['the owner, who has no account', [403, { error: 'Only self-signup accounts connect their own OpenRouter key.' }]],
])('does not show a trial notice to %s (#460)', async (_who, status) => {
  const { $ } = frontend((url, init) => (url === '/api/openrouter' && !init.method ? status : null));
  await settle();
  await $('#btn-ask').click();
  expect($('#key-notice').classList.contains('hidden')).toBe(true);
});

it('lets the newest key status win when an older one arrives late', async () => {
  const stale = deferred();
  let gets = 0;
  const { $ } = frontend((url, init) => {
    if (url !== '/api/openrouter') return null;
    if (init.method === 'POST') return [200, { connected: false }];
    return ++gets === 1 ? stale.promise : NO_KEY;
  });
  await $('#btn-disconnect').click();
  await settle();
  stale.resolve([200, { connected: true, trialLessons: 3, trialLessonsLeft: 0, limitRemaining: 5 }]);
  await settle();
  expect($('#key-notice-text').textContent).toMatch(/free lessons have run out/);
  expect($('#btn-disconnect').classList.contains('hidden')).toBe(true);
});

it('leaves an existing key error in Account when Ask opens', async () => {
  const { $ } = frontend(() => null);
  await settle();
  $('#connect-message').textContent = DAILY.error;
  $('#connect-banner').classList.remove('hidden');
  await $('#btn-ask').click();
  await $('#close-chat').click();
  expect($('#connect-banner').classList.contains('hidden')).toBe(false);
  expect($('#connect-message').textContent).toBe(DAILY.error);
});

// A suggested answer can be a sentence. Buttons don't wrap, so one widened the whole page on a phone.
it('wraps a long suggested answer instead of widening the page', () => {
  const css = readStylesheet('style.css');
  expect(css.match(/\n\.answer-option \{([^}]*)\}/)[1]).toMatch(/white-space: normal/);
});

it('knows a saved key at once, without waiting for the status to reload', async () => {
  const never = deferred();
  let gets = 0;
  const { $ } = frontend((url, init) => {
    if (url !== '/api/openrouter') return null;
    if (init.method === 'POST') return [200, { connected: true, freeTier: false, limitRemaining: 5 }];
    return ++gets === 1 ? NO_KEY : never.promise; // the reload after saving hangs
  });
  await settle();
  $('#key-input').value = 'sk-or-mine';
  await $('#key-form').dispatch('submit');
  await settle();
  expect($('#chat-input').disabled).toBe(false);
  expect($('#connect-banner').classList.contains('hidden')).toBe(true);
});


// #263: the companion shows up at four moments only.
const LESSON_START = { reply: 'Why does alpha matter?', step: 0, totalSteps: 3, done: false, lesson: { module: 'Basics', day: 1, title: 'Alpha' }, lessonId: 'L1' };
it.each([false, true])('shows the active prompt and progress on open or resume (%s) (#364)', async (resumed) => {
  const { $ } = frontend((url) => url === '/api/lesson' ? [200, {
    ...LESSON_START, resumed, step: resumed ? 1 : 0, options: ['Because it changes the outcome'],
  }] : null);
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  expect($('#lesson-progress')?.textContent).toBe(`Step ${resumed ? 2 : 1}`);
  expect($('#lesson-prompt').children[0].innerHTML).toContain(LESSON_START.reply);
  expect($('#lesson-history').classList.contains('hidden')).toBe(true);
  expect($('#answer-options').children).toHaveLength(1);
});

it('restores the collapsed Earlier turns of a resumed lesson (#616)', async () => {
  const earlier = [{ role: 'tutor', text: LESSON_START.reply }, { role: 'student', text: 'Ninety percent' }];
  const { $ } = frontend((url) => url === '/api/lesson' ? [200, {
    ...LESSON_START, resumed: true, step: 1, reply: 'Next question?', earlier,
  }] : null);
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  expect($('#lesson-history').classList.contains('hidden')).toBe(false);
  expect($('#lesson-history').open).toBe(false);
  expect($('#lesson-conversation').children.map((node) => node.innerHTML)).toEqual([
    expect.stringContaining(LESSON_START.reply),
    expect.stringContaining('Ninety percent'),
  ]);
  expect($('#lesson-prompt').children[0].innerHTML).toContain('Next question?');
});

it('keeps the prompt in place while a reply streams, then moves the answered turn into history (#364)', async () => {
  let stream;
  const reply = new Response(new ReadableStream({ start(controller) { stream = controller; } }), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
  const f = await lessonWith([reply]);
  f.$('#lesson-input').value = 'my answer';
  const sent = f.$('#btn-lesson-answer').click();
  const frame = (event, data) => stream.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  try {
    frame('token', 'First, some feedback.');
    await settle();
    expect(f.$('#lesson-prompt')?.children[0]?.innerHTML).toContain(LESSON_START.reply);
    expect(f.$('#lesson-preview').innerHTML).toContain('First, some feedback.');
    expect(f.$('#lesson-progress').textContent).toBe('Step 1');
  } finally {
    frame('done', { ...LESSON_START, reply: 'What if the payoff changes?', step: 1 });
    stream.close();
    await sent;
  }
  expect(f.$('#lesson-prompt').children[0].innerHTML).toContain('What if the payoff changes?');
  expect(f.$('#lesson-progress').textContent).toBe('Step 2');
  expect(f.$('#lesson-conversation').children.map((node) => node.innerHTML)).toEqual([
    expect.stringContaining(LESSON_START.reply),
    expect.stringContaining('my answer'),
  ]);
  expect(f.$('#lesson-history').classList.contains('hidden')).toBe(false);
});

it('keeps the prompt, choices and draft in place when an answer fails (#364)', async () => {
  const { $ } = frontend((url, init) => url !== '/api/lesson' ? null : JSON.parse(init.body).answer
    ? [503, { error: 'Try again.' }]
    : [200, { ...LESSON_START, options: ['One', 'Two'] }]);
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  $('#lesson-input').value = 'my answer';
  await $('#btn-lesson-answer').click();
  expect($('#lesson-input').value).toBe('my answer');
  expect($('#answer-options').children.map((node) => node.textContent)).toEqual(['One', 'Two']);
  expect($('#lesson-progress').textContent).toBe('Step 1');
  expect($('#lesson-status').textContent).toContain('Try again.');
});

it('keeps an incomplete preview until the interrupted turn is reconciled (#194)', async () => {
  const requests = [];
  let recovery = { ...LESSON_START, recovery: 'pending' };
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    const body = JSON.parse(init.body);
    requests.push(body);
    if (body.recover) return [200, recovery];
    if (!body.answer) return [200, LESSON_START];
    return new Response('event: token\ndata: "Partial feedback"\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  f.$('#lesson-input').value = 'Saved reasoning';
  await f.$('#btn-lesson-answer').click();
  const check = f.$('#btn-lesson-recover');
  expect(check?.classList.contains('hidden')).toBe(false);
  expect(f.$('#lesson-preview').innerHTML).toContain('Partial feedback');
  expect(f.$('#lesson-preview-status').classList.contains('hidden')).toBe(false);
  expect(f.$('#lesson-input').value).toBe('Saved reasoning');
  expect(f.$('#btn-lesson-answer').disabled).toBe(true);

  await check.click();
  expect(f.$('#lesson-status').textContent).toContain('still processing');
  expect(f.$('#lesson-preview-status').classList.contains('hidden')).toBe(false);
  recovery = { ...LESSON_START, recovery: 'advanced', matched: true, step: 1, reply: 'Saved next question?' };
  await check.click();
  expect(f.$('#lesson-progress').textContent).toBe('Step 2');
  expect(f.$('#lesson-prompt').children[0].innerHTML).toContain('Saved next question?');
  expect(f.$('#lesson-preview-status').classList.contains('hidden')).toBe(true);
  expect(f.$('#lesson-input').value).toBe('');
  expect(requests.filter((body) => !body.recover && body.answer)).toHaveLength(1);
});

it('keeps "Incomplete tutor reply" hidden while a slow lesson reply is streaming normally (#556)', async () => {
  const encoder = new TextEncoder();
  let sendRest;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('event: token\ndata: "Thinking through "\n\n'));
      sendRest = () => {
        controller.enqueue(encoder.encode('event: token\ndata: "your answer."\n\n'));
        controller.enqueue(encoder.encode(`event: done\ndata: ${JSON.stringify({ ...LESSON_START, step: 1, reply: 'Thinking through your answer.' })}\n\n`));
        controller.close();
      };
    },
  });
  const f = await lessonWith([new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })]);
  f.$('#lesson-input').value = 'My reasoning';
  const pending = f.$('#btn-lesson-answer').click();
  await settle();
  expect(f.$('#lesson-status').textContent).toBe('Tutor is replying…');
  expect(f.$('#lesson-preview').innerHTML).toContain('Thinking through');
  expect(f.$('#lesson-preview-status').classList.contains('hidden')).toBe(true);

  sendRest();
  await pending;
  expect(f.$('#lesson-preview-status').classList.contains('hidden')).toBe(true);
  expect(f.$('#lesson-progress').textContent).toBe('Step 2');
});

it('removes the preview of a reply the provider rejected (#54)', async () => {
  const f = await lessonWith([new Response(
    'event: token\ndata: "Rejected words"\n\nevent: error\ndata: {"error":"Try again.","discard":true}\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } },
  )]);
  await answer(f, 'Saved reasoning');
  expect(f.$('#lesson-preview').innerHTML).toBe('');
  expect(f.$('#lesson-preview-status').classList.contains('hidden')).toBe(true);
  expect(f.$('#lesson-status').textContent).toBe('Answer interrupted. Try again. Check your answer to continue.');
  expect(f.$('#btn-lesson-recover').classList.contains('hidden')).toBe(false);
  expect(f.$('#lesson-input').value).toBe('Saved reasoning');
});

it('restores an interrupted draft for the same account and clears it on account change (#194)', async () => {
  const saved = new Map();
  const storage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
  const application = { ...LESSON_START, askConfidence: true };
  const open = (id, offline = false) => frontend((url, init) => {
    if (url === '/api/account') return [200, { user: { id } }];
    if (url === '/api/progress') return [200, { active_topics: ['demo'] }];
    if (url !== '/api/lesson') return null;
    const body = JSON.parse(init.body);
    if (body.recover) return [200, { ...application, recovery: 'ready' }];
    if (body.answer && offline) throw new Error('Offline');
    return [200, application];
  }, '', { storage });
  const first = open('acct-1', true);
  await settle();
  await first.$('#btn-next').click();
  first.$('#lesson-input').value = 'My draft';
  first.$('#lesson-input').dispatch('input');
  first.$('#confidence-choices').children[3].click();
  await first.$('#btn-lesson-answer').click();
  expect(JSON.parse(first.calls.filter(({ url }) => url === '/api/lesson').at(-1).init.body).confidence).toBe(4);

  const reload = open('acct-1');
  await settle();
  expect(reload.$('#lesson-input').value).toBe('My draft');
  expect(reload.$('#btn-lesson-answer').disabled).toBe(false);
  expect(reload.$('#confidence-choices').children[3].getAttribute('aria-pressed')).toBe('true');
  const reads = reload.calls.filter(({ url }) => url === '/api/lesson').map(({ init }) => JSON.parse(init.body));
  expect(reads).toEqual([{ topicSlug: 'demo', lessonId: 'L1', step: 0, answer: 'My draft', recover: true }]);

  const other = open('acct-2');
  await settle();
  expect(other.$('#lesson-input').value).toBe('');
  expect(other.calls.some(({ url }) => url === '/api/lesson')).toBe(false);
  const returning = open('acct-1');
  await settle();
  expect(returning.$('#lesson-input').value).toBe('');
  expect(returning.calls.some(({ url }) => url === '/api/lesson')).toBe(false);
});

it('keeps closing feedback and continuation in the current lesson card (#364)', async () => {
  const f = await lastStep({ done: true });
  await answer(f);
  expect(f.$('#lesson-prompt')?.children[0]?.innerHTML).toContain('Well reasoned.');
  const summary = f.$('#lesson-prompt').children.find((node) => node.className === 'lesson-celebration');
  expect(summary.children.some((node) => node.textContent === 'Next lesson')).toBe(true);
  expect(f.$('#lesson-input-area').classList.contains('hidden')).toBe(true);
});

async function lessonWith(replies) {
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    return JSON.parse(init.body).answer ? replies.shift() : [200, LESSON_START];
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  await settle();
  return f;
}
const answer = async (f, text = 'my answer') => { f.$('#lesson-input').value = text; await f.$('#btn-lesson-answer').click(); await settle(); };
const shown = (f) => !f.$('#companion').classList.contains('hidden');

it('greets a new lesson, then reacts to a right answer', async () => {
  const f = await lessonWith([[200, { ...LESSON_START, reply: 'Yes. Next?', step: 1, mood: 'right' }]]);
  expect(shown(f)).toBe(true);
  expect(f.$('#companion').dataset.state).toBe('idle');
  expect(f.$('#companion-says').textContent).toBe('Ready when you are.');
  await answer(f);
  expect(f.$('#companion').dataset.state).toBe('right');
  expect(f.$('#companion-says').textContent).toBe("That's it. Now it's yours.");
});

it('offers a way in after a second miss, and stays out of the way otherwise', async () => {
  const f = await lessonWith([[200, { ...LESSON_START, reply: 'Hmm. Next?', step: 1 }], [200, { ...LESSON_START, reply: 'Not quite.', step: 2, mood: 'stuck' }]]);
  await answer(f);
  expect(shown(f)).toBe(false); // an ordinary reply: nothing to react to
  await answer(f);
  expect(f.$('#companion').dataset.state).toBe('stuck');
  expect(f.$('#companion-says').textContent).toBe('Try the smallest version of the problem first.');
});

it('reads along while an answer is graded', async () => {
  let release;
  const pending = new Promise((r) => (release = r));
  const f = await lessonWith([pending]);
  f.$('#lesson-input').value = 'thinking out loud';
  const sent = f.$('#btn-lesson-answer').click();
  await settle();
  expect(f.$('#companion').dataset.state).toBe('thinking');
  expect(f.$('#companion-says').textContent).toBe('Reading your answer.');
  release([200, { ...LESSON_START, reply: 'Ok.', step: 1 }]);
  await sent; await settle();
});

it('steps back while the student types', async () => {
  const f = await lessonWith([]);
  f.$('#lesson-input').value = 'I think';
  f.$('#lesson-input').dispatch('input');
  expect(shown(f)).toBe(false);
});

it('stays hidden for the session once the student taps it away', async () => {
  const f = await lessonWith([[200, { ...LESSON_START, reply: 'Yes.', step: 1, mood: 'right' }]]);
  await f.$('#companion-hide').click();
  expect(shown(f)).toBe(false);
  await answer(f);
  expect(shown(f)).toBe(false); // even for a right answer
});

it('keeps a new lesson\'s companion and conversation when an old answer fails late (#323)', async () => {
  let fail;
  const late = new Promise((r) => (fail = r));
  let starts = 0;
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    if (JSON.parse(init.body).answer) return late;
    return [200, { ...LESSON_START, lessonId: `L${++starts}` }];
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  await settle();
  f.$('#lesson-input').value = 'an answer for lesson one';
  const sent = f.$('#btn-lesson-answer').click();
  await settle();
  f.$('#active-topic').value = 'other';
  await f.$('#btn-next').click(); // lesson two starts while lesson one's answer is out
  await settle();
  expect(f.$('#companion').dataset.state).toBe('idle');
  const conversation = f.$('#lesson-conversation').children.map((n) => n.innerHTML);
  fail([409, { error: 'That answer was for an earlier question.' }]);
  await sent; await settle();
  expect(f.$('#lesson-conversation').children.map((n) => n.innerHTML)).toEqual(conversation);
  expect(f.$('#companion').classList.contains('hidden')).toBe(false); // lesson two keeps its companion
  expect(f.$('#companion').dataset.state).toBe('idle');
});

const composingEnters = [{ isComposing: true }, { isComposing: false, keyCode: 229 }];
it.each([
  ['lesson', '#lesson-input', '/api/lesson', () => lessonWith([[200, LESSON_START]])],
  ['chat', '#chat-input', '/api/chat', () => frontend((url) => url === '/api/chat' ? [200, { reply: 'Hi.' }] : null)],
  ['onboarding', '#onboarding-input', '/api/onboard', () => newStudent(() => [200, { reply: 'Hi.' }])],
].flatMap(([name, selector, endpoint, open]) => composingEnters.map((properties) => [name, properties, selector, endpoint, open])))('keeps composing Enter in the %s input (%j) and sends plain Enter (#323)', async (_name, properties, selector, endpoint, open) => {
  const f = await open();
  await settle();
  const input = f.$(selector);
  const count = () => f.calls.filter((c) => c.url === endpoint).length;
  const before = count();
  input.value = '途中';
  const composing = vi.fn();
  input.dispatch('keydown', { key: 'Enter', ...properties, preventDefault: composing });
  await settle();
  expect(count()).toBe(before);
  expect(composing).not.toHaveBeenCalled();
  expect(input.value).toBe('途中');
  const preventDefault = vi.fn();
  input.dispatch('keydown', { key: 'Enter', preventDefault });
  await settle();
  expect(count()).toBe(before + 1);
  expect(preventDefault).toHaveBeenCalledOnce();
});

// #255: suggested answers under a checking question, tappable, with typing still open.
const LESSON = { reply: 'Why does alpha matter?', step: 0, totalSteps: 3, done: false, lesson: { module: 'Basics', day: 1, title: 'Alpha' }, lessonId: 'L1' };
async function startedLesson(first, next) {
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    return JSON.parse(init.body).answer ? next : first;
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  await settle();
  return f;
}

it('shows a checking question\'s suggested answers, and sends the one the student taps', async () => {
  const options = ['Because it compounds', 'Because it is fast', "I'm not sure — explain it to me"];
  const { $, calls } = await startedLesson([200, { ...LESSON, options }], [200, { ...LESSON, reply: 'Right. Now apply it: ___', step: 1 }]);
  const box = $('#answer-options');
  expect(box.classList.contains('hidden')).toBe(false);
  expect(box.children.map((b) => b.textContent)).toEqual(options);
  await box.children[0].click();
  await settle();
  const sent = calls.filter((c) => c.url === '/api/lesson').at(-1);
  expect(JSON.parse(sent.init.body)).toMatchObject({ topicSlug: 'demo', answer: 'Because it compounds', choice: 0, lessonId: 'L1', step: 0 });
  expect(box.classList.contains('hidden')).toBe(true); // the application question comes with none
  expect(box.children).toEqual([]);
});

it('keeps typing open: a typed answer goes as usual, and clears the suggestions', async () => {
  const { $, calls } = await startedLesson([200, { ...LESSON, options: ['A', 'B'] }], [200, { ...LESSON, reply: 'Next?', step: 1, options: ['C', 'D'] }]);
  $('#lesson-input').value = 'My own words';
  await $('#btn-lesson-answer').click();
  await settle();
  expect(JSON.parse(calls.filter((c) => c.url === '/api/lesson').at(-1).init.body)).toMatchObject({ answer: 'My own words', choice: null });
  expect($('#answer-options').children.map((b) => b.textContent)).toEqual(['C', 'D']);
});

it('shows no suggestions for a question that has none', async () => {
  const { $ } = await startedLesson([200, LESSON], null);
  expect($('#answer-options').classList.contains('hidden')).toBe(true);
});

it('clears the suggested answers when another lesson starts, even if that start fails', async () => {
  let starts = 0;
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    return ++starts === 1 ? [200, { ...LESSON, options: ['A', 'B'] }] : [500, { error: 'The tutor is unavailable right now.' }];
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  await settle();
  expect(f.$('#answer-options').children).toHaveLength(2);
  f.$('#active-topic').value = 'other';
  await f.$('#btn-next').click();
  await settle();
  expect(f.$('#answer-options').children).toEqual([]);
  expect(f.$('#answer-options').classList.contains('hidden')).toBe(true);
});

// #268: the companion is beside the chat too.
it('greets the chat, thinks while a reply is written, then steps aside', async () => {
  let reply;
  const pending = new Promise((r) => (reply = r));
  const f = frontend((url) => (url === '/api/chat' ? pending : null));
  await settle();
  await f.$('#btn-ask').click();
  await settle();
  expect(f.$('#chat-companion').classList.contains('hidden')).toBe(false);
  expect(f.$('#chat-companion').dataset.state).toBe('idle');
  expect(f.$('#chat-companion-says').textContent).toBe("What's on your mind?");
  f.$('#chat-input').value = 'Why is the sky blue?';
  const sent = f.$('#btn-send').click();
  await settle();
  expect(f.$('#chat-companion').dataset.state).toBe('thinking');
  expect(f.$('#chat-companion-says').textContent).toBe('Thinking it over.');
  reply([200, { reply: 'Scattering.', model: 'm' }]);
  await sent; await settle();
  expect(f.$('#chat-companion').classList.contains('hidden')).toBe(true);
});

it('steps back while the student types a chat message', async () => {
  const f = frontend(() => null);
  await settle();
  await f.$('#btn-ask').click();
  await settle();
  f.$('#chat-input').value = 'Why';
  f.$('#chat-input').dispatch('input');
  expect(f.$('#chat-companion').classList.contains('hidden')).toBe(true);
});

it('stays hidden in the chat once tapped away, and leaves with the chat', async () => {
  const f = frontend(() => null);
  await settle();
  await f.$('#btn-ask').click();
  await settle();
  await f.$('#close-chat').click();
  await settle();
  expect(f.$('#view-chat').open).toBe(false); // #460: the companion is inside the closed dialog
  expect(f.$('#companion').classList.contains('hidden')).toBe(true);
  await f.$('#btn-ask').click();
  await settle();
  await f.$('#chat-companion-hide').click();
  await f.$('#close-chat').click();
  await f.$('#btn-ask').click();
  await settle();
  expect(f.$('#chat-companion').classList.contains('hidden')).toBe(true);
});

// #460: the lesson and the Ask panel are visible together on desktop and keep their own companion.
function twoTabs() {
  const pend = {};
  const f = frontend((url, init) => {
    if (url === '/api/chat') return new Promise((r) => (pend.chat = r));
    if (url === '/api/topics') return [200, []]; // the Courses overlay lists topics, an array
    if (url !== '/api/lesson') return null;
    return JSON.parse(init.body).answer ? new Promise((r) => (pend.lesson = r)) : [200, LESSON_START];
  });
  return { f, pend };
}
const tool = (f, view) => f.$({ learn: '#close-chat', chat: '#btn-ask', topics: '#btn-topics' }[view]).click();
const seen = (f, id = f.$('#view-chat').open ? '#chat-companion' : '#companion') =>
  f.$(id).classList.contains('hidden') ? null : [f.$(id).dataset.state, f.$(`${id}-says`).textContent];

it('only updates the companion for the lesson or chat that received a reply', async () => {
  const { f, pend } = twoTabs();
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  await settle();
  f.$('#lesson-input').value = 'a lesson answer';
  const lessonSent = f.$('#btn-lesson-answer').click(); // the lesson is reading an answer
  await settle();
  await tool(f, 'chat');
  await settle();
  expect(seen(f)).toEqual(['idle', "What's on your mind?"]);
  f.$('#chat-input').value = 'a chat question';
  const chatSent = f.$('#btn-send').click();
  await settle();
  pend.lesson([200, { ...LESSON_START, reply: 'Yes.', step: 1, mood: 'right' }]); // the lesson answer lands while Chat is open
  await lessonSent; await settle();
  expect(seen(f)).toEqual(['thinking', 'Thinking it over.']);
  expect(seen(f, '#companion')).toEqual(['right', "That's it. Now it's yours."]);
  await tool(f, 'learn');
  await settle();
  expect(seen(f)).toEqual(['right', "That's it. Now it's yours."]); // the lesson kept its reaction
  pend.chat([200, { reply: 'Answer.', model: 'm' }]); // the chat reply lands while Learn is open
  await chatSent; await settle();
  expect(seen(f)).toEqual(['right', "That's it. Now it's yours."]);
});

it('keeps the chat thinking across a round trip through Courses', async () => {
  const { f, pend } = twoTabs();
  await settle();
  await tool(f, 'chat');
  f.$('#chat-input').value = 'a question';
  const sent = f.$('#btn-send').click();
  await settle();
  await tool(f, 'topics');
  await tool(f, 'chat');
  await settle();
  expect(seen(f)).toEqual(['thinking', 'Thinking it over.']);
  pend.chat([200, { reply: 'Answer.', model: 'm' }]);
  await sent; await settle();
  expect(seen(f)).toBe(null);
});

it('keeps the companion out of the way of a draft, after a round trip', async () => {
  const { f } = twoTabs();
  await settle();
  await tool(f, 'chat');
  f.$('#chat-input').value = 'half a thought';
  f.$('#chat-input').dispatch('input');
  await tool(f, 'topics');
  await tool(f, 'chat');
  await settle();
  expect(seen(f)).toBe(null);
});

it('sends one chat message at a time, so the companion thinks until the reply arrives', async () => {
  const { f, pend } = twoTabs();
  await settle();
  await tool(f, 'chat');
  const enter = { key: 'Enter', shiftKey: false, preventDefault() {} };
  f.$('#chat-input').value = 'first';
  const first = f.$('#chat-input').dispatch('keydown', enter);
  await settle();
  f.$('#chat-input').value = 'second, while the first is pending';
  await f.$('#chat-input').dispatch('keydown', enter); // Enter, like the disabled Send button, waits
  await settle();
  expect(f.calls.filter((c) => c.url === '/api/chat')).toHaveLength(1);
  expect(f.$('#chat-input').value).toBe('second, while the first is pending'); // kept for later
  pend.chat([200, { reply: 'One.', model: 'm' }]);
  await first; await settle();
  expect(seen(f)).toBe(null);
});

// #273: a course offered in the chat starts with one tap, through the usual add-topic flow.
it('turns a course offered in the chat into a button that starts it', async () => {
  const f = frontend((url) => {
    if (url === '/api/chat') return [200, { reply: 'Game theory studies strategic choices.', model: 'm', course: { topic: 'Game Theory', slug: 'game-theory' } }];
    if (url === '/api/add-topic') return [200, { slug: 'game-theory', status: 'existing', lessonCount: 29 }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  await f.$('#btn-ask').click();
  f.$('#chat-input').value = 'teach me game theory';
  await f.$('#btn-send').click();
  await settle();
  const offer = f.$('#chat-messages').children.find((n) => n.className?.includes('course-offer'));
  expect(offer).toBeTruthy();
  const button = offer.children.find((n) => n.tagName === 'BUTTON' || n.className?.includes('primary')) || offer.children[0];
  expect(button.textContent).toBe('📚 Start the course: Game Theory');
  await button.click();
  await settle();
  const add = f.calls.find((c) => c.url === '/api/add-topic');
  expect(JSON.parse(add.init.body)).toEqual({ topic: 'game-theory', level: 'intermediate', bySlug: true });
});

it('switches to the offered course even while another lesson is open', async () => {
  const f = frontend((url, init) => {
    if (url === '/api/lesson') return [200, { reply: JSON.parse(init.body).topicSlug === 'game-theory' ? 'Game theory, lesson one.' : 'Alpha, lesson one.', step: 0, totalSteps: 3, done: false, lesson: { module: 'M', day: 1, title: 'T' }, lessonId: `L-${JSON.parse(init.body).topicSlug}` }];
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: { topic: 'Game Theory', slug: 'game-theory' } }];
    if (url === '/api/add-topic') return [200, { slug: 'game-theory', status: 'existing', lessonCount: 29 }];
    if (url === '/api/progress') return [200, { active_topics: ['demo', 'game-theory'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click(); // a lesson in "demo" is open
  await settle();
  await f.$('#btn-ask').click();
  f.$('#chat-input').value = 'teach me game theory';
  await f.$('#btn-send').click();
  await settle();
  const offer = f.$('#chat-messages').children.find((n) => n.className?.includes('course-offer'));
  await offer.children[0].click();
  await settle();
  const starts = f.calls.filter((c) => c.url === '/api/lesson' && !JSON.parse(c.init.body).answer).map((c) => JSON.parse(c.init.body).topicSlug);
  expect(starts).toEqual(['demo', 'game-theory']); // the offered course's lesson opens
});

// Review of #273: a switch that fails half-way leaves the open lesson taking answers.
it('keeps the open lesson answerable when the offered course cannot be opened', async () => {
  let added = false;
  const f = frontend((url, init) => {
    if (url === '/api/lesson') return [200, { reply: 'Alpha.', step: 0, totalSteps: 3, done: false, lesson: { module: 'M', day: 1, title: 'T' }, lessonId: 'L-demo' }];
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: { topic: 'Game Theory', slug: 'game-theory' } }];
    if (url === '/api/add-topic') { added = true; return [200, { slug: 'game-theory', status: 'existing', lessonCount: 29 }]; }
    if (url === '/api/progress') return added ? [500, { error: 'down' }] : [200, { active_topics: ['demo'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  f.$('#active-topic').value = 'demo';
  await f.$('#btn-next').click();
  await settle();
  await f.$('#btn-ask').click();
  f.$('#chat-input').value = 'teach me game theory';
  await f.$('#btn-send').click();
  await settle();
  await f.$('#chat-messages').children.find((n) => n.className?.includes('course-offer')).children[0].click();
  await settle();
  await f.$('#close-chat').click();
  f.$('#lesson-input').value = 'my answer';
  await f.$('#btn-lesson-answer').click();
  await settle();
  expect(f.calls.some((c) => c.url === '/api/lesson' && JSON.parse(c.init.body).answer === 'my answer')).toBe(true);
  // and the chat never said the course was open
  expect(f.$('#chat-messages').children.some((n) => /first lesson is open/.test(n.innerHTML))).toBe(false);
});

// #278: a returning student is told where each course stands, and picks what to do next.
const WELCOME = {
  name: 'Ada',
  courses: [
    { slug: 'game-theory', topic: 'Game Theory', completed: 2, total: 29, next: { day: 3, title: 'Prisoners' }, inFlight: { day: 3, title: 'Prisoners', step: 1, steps: 3 } },
    { slug: 'amateur-radio', topic: 'Amateur radio — propagation, antenna theory, and protocols', completed: 0, total: 27, next: { day: 1, title: 'Radio waves' }, inFlight: null },
  ],
};

it('welcomes a returning student by name, with each course and its next step', async () => {
  const f = frontend((url) => (url === '/api/user' ? [200, { hasProfile: true, onboarded: true, welcome: WELCOME }] : null));
  await settle();
  expect(f.$('#empty-title').textContent).toBe('Welcome back, Ada.');
  expect(f.$('#empty-hint').classList.contains('hidden')).toBe(true);
  expect(f.$('#welcome').classList.contains('hidden')).toBe(false);
  const [first, second] = f.$('#welcome-courses').children;
  expect(first.children[0].children.map((n) => n.textContent)).toEqual(['Game Theory', '2 of 29 lessons done. You\'re on step 2 in lesson 3, “Prisoners”']);
  expect(first.children[1]).toMatchObject({ className: 'primary', textContent: '▶ Continue' });
  expect(second.children[0].children.map((n) => n.textContent)).toEqual(['Amateur radio', '0 of 27 lessons done. Next: lesson 1, “Radio waves”']);
  expect(second.children[1]).toMatchObject({ className: 'secondary', textContent: '▶ Start' });

  await second.children[1].click();
  await settle();
  expect(JSON.parse(f.calls.find((c) => c.url === '/api/lesson').init.body)).toEqual({ topicSlug: 'amateur-radio' });
});

it('greets without a name it does not have, and offers a new topic or the chat', async () => {
  const f = frontend((url) => {
    if (url === '/api/user') return [200, { hasProfile: false, onboarded: true, welcome: { name: null, courses: [] } }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  expect(f.$('#empty-title').textContent).toBe('Welcome.');
  await f.$('#welcome-find').click();
  expect(f.$('#view-topics').open).toBe(true);
  await f.$('#welcome-ask').click();
  expect(f.$('#view-chat').open).toBe(true);
  expect(f.focused()).toBe(f.$('#chat-title'));
});

it('leaves a lesson that opened first alone', async () => {
  let answer;
  const f = frontend((url) => {
    if (url === '/api/user') return new Promise((resolve) => { answer = resolve; });
    if (url === '/api/lesson') return [200, { reply: 'Q1', step: 0, totalSteps: 3, done: false, lesson: { module: 'M', day: 1, title: 'T' }, lessonId: 'L' }];
    return null;
  });
  await settle();
  f.$('#active-topic').value = 'game-theory';
  await f.$('#btn-next').click();
  await settle();
  answer([200, { hasProfile: true, onboarded: true, welcome: WELCOME }]);
  await settle();
  expect(f.$('#welcome').classList.contains('hidden')).toBe(true);
  expect(f.$('#empty-title').textContent).not.toMatch(/Welcome back/);
});

// #272: onboarding is a guided chat: choices as buttons, then a short tour of the learner tools.
function newStudent(onboard) {
  const f = frontend((url, init) => {
    if (url === '/api/user') return [200, { hasProfile: false, onboarded: false }];
    if (url === '/api/onboard') return onboard(JSON.parse(init.body));
    if (url === '/api/add-topic') return [200, { slug: 'game-theory', status: 'existing', lessonCount: 29 }];
    if (url === '/api/topics') return [200, []];
    if (url === '/api/lesson') return [200, { reply: 'First question?', step: 0, totalSteps: 3, done: false, lesson: { module: 'Basics', day: 1, title: 'Games' }, lessonId: 'L1' }];
    return null;
  });
  return f;
}
const onboardCalls = (f) => f.calls.filter((c) => c.url === '/api/onboard').map((c) => JSON.parse(c.init.body).message);

it('greets a new student by asking only their name', async () => {
  const f = newStudent(() => [200, { reply: 'Hi.' }]);
  await settle();
  expect(f.$('#onboarding-overlay').classList.contains('hidden')).toBe(false);
  expect(f.$('#onboarding-chat').children[0].innerHTML).toMatch(/What(&#39;|&#x27;|')s your name\?<\/div>$/); // and nothing more
  expect(f.$('#onboarding-options').classList.contains('hidden')).toBe(true);
});

it('shows an onboarding question\'s choices as buttons, and a tap answers with that text', async () => {
  const f = newStudent(({ message }) => (message === 'Sam'
    ? [200, { reply: 'Nice to meet you, Sam! What brings you here?', options: ['School', 'Work', 'Pure curiosity'] }]
    : [200, { reply: 'Which area are you curious about?', options: ['Science', 'Maths'] }]));
  await settle();
  f.$('#onboarding-input').value = 'Sam';
  await f.$('#btn-onboard-send').click();
  await settle();
  const box = f.$('#onboarding-options');
  expect(box.classList.contains('hidden')).toBe(false);
  expect(box.children.map((b) => b.textContent)).toEqual(['School', 'Work', 'Pure curiosity']);
  await box.children[1].click();
  await settle();
  expect(onboardCalls(f)).toEqual(['Sam', 'Work']);
  expect(box.children.map((b) => b.textContent)).toEqual(['Science', 'Maths']);
});

// Live, a model shown its own questions without their choices stopped offering any (0 of 4 runs).
it('sends the choices it showed back in the history, so the model keeps offering them', async () => {
  const f = newStudent(({ message }) => (message === 'Sam'
    ? [200, { reply: 'What brings you here?', options: ['School', 'Work'] }]
    : [200, { reply: 'Which area?' }]));
  await settle();
  f.$('#onboarding-input').value = 'Sam';
  await f.$('#btn-onboard-send').click();
  await settle();
  await f.$('#onboarding-options').children[0].click();
  await settle();
  const sent = JSON.parse(f.calls.filter((c) => c.url === '/api/onboard')[1].init.body);
  expect(sent.history).toEqual([{ role: 'user', content: 'Sam' }, { role: 'assistant', content: 'What brings you here?\n<OPTIONS>School | Work</OPTIONS>' }]);
});

it('sends one onboarding answer at a time, however fast the taps', async () => {
  let release;
  const f = newStudent(({ message }) => (message === 'Sam'
    ? [200, { reply: 'What brings you here?', options: ['School', 'Work'] }]
    : new Promise((r) => (release = r))));
  await settle();
  f.$('#onboarding-input').value = 'Sam';
  await f.$('#btn-onboard-send').click();
  await settle();
  const [school, work] = f.$('#onboarding-options').children;
  school.click();
  work.click(); // a second tap while the first answer is on its way
  await settle();
  expect(onboardCalls(f)).toEqual(['Sam', 'School']);
  // Review of #277: Browse would close the card under a reply that then opens the tour.
  expect(f.$('#btn-onboard-browse').disabled).toBe(true);
  release([200, { reply: 'Got it.' }]);
  await settle();
  expect(f.$('#btn-onboard-browse').disabled).toBe(false);
});

it('shows a short tour of the learner tools once a course is chosen, and Start learning closes it', async () => {
  const f = newStudent(({ message }) => (message === 'Game theory'
    ? [200, { reply: 'Great pick. Your first lesson is ready.', confirmedTopic: 'game-theory' }]
    : [200, { reply: 'Hi.' }]));
  await settle();
  f.$('#onboarding-input').value = 'Game theory';
  await f.$('#btn-onboard-send').click();
  await settle();
  expect(f.$('#onboarding-tour').classList.contains('hidden')).toBe(false);
  expect(f.$('#onboarding-input-area').classList.contains('hidden')).toBe(true);
  expect(f.$('#onboarding-overlay').classList.contains('hidden')).toBe(false); // it waits for the student
  f.runTimers();
  expect(f.$('#onboarding-overlay').classList.contains('hidden')).toBe(false); // no timer closes it
  await f.$('#btn-tour-start').click();
  await settle();
  expect(f.$('#onboarding-overlay').classList.contains('hidden')).toBe(true);
});

// #271: the page renders links, lists and small headings, and nothing unsafe.
it('renders a safe link only where links are allowed, and never an unsafe one', () => {
  const { context } = frontend(() => null);
  const link = '[Nash](https://en.wikipedia.org/wiki/Nash_equilibrium)';
  expect(context.md(link)).toBe('Nash'); // off by default: user text, streaming, onboarding
  expect(context.md(link, { links: true })).toBe('<a href="https://en.wikipedia.org/wiki/Nash_equilibrium" target="_blank" rel="noopener noreferrer">Nash</a>');
  expect(context.md('[click](javascript:alert(1))', { links: true })).not.toContain('<a');
  expect(context.md('[x](https://a.example/"onmouseover="alert(1))', { links: true })).not.toMatch(/"onmouseover/);
  expect(context.md('[<img src=x onerror=alert(1)>](https://a.example/)', { links: true })).not.toContain('<img');
  // A * in a URL is part of it, not emphasis (review of #276).
  expect(context.md('[A* search](https://en.wikipedia.org/wiki/A*_search_algorithm) is *fast*', { links: true })).toBe('<a href="https://en.wikipedia.org/wiki/A*_search_algorithm" target="_blank" rel="noopener noreferrer">A* search</a> is <em>fast</em>');
  expect(context.md('[MASH](https://en.wikipedia.org/wiki/M*A*S*H_(TV_series))', { links: true })).toBe('<a href="https://en.wikipedia.org/wiki/M*A*S*H_(TV_series)" target="_blank" rel="noopener noreferrer">MASH</a>');
  expect(context.md('[Mercury](https://en.wikipedia.org/wiki/Mercury_(planet)).', { links: true })).toBe('<a href="https://en.wikipedia.org/wiki/Mercury_(planet)" target="_blank" rel="noopener noreferrer">Mercury</a>.');
});

it('renders numbered steps, bullets and a small heading', () => {
  const { context } = frontend(() => null);
  expect(context.md('### How it works\n1. First\n2. Then\n\n- one\n- two')).toBe('<h4 class="md-h">How it works</h4><ol><li>First</li><li>Then</li></ol><br><ul><li>one</li><li>two</li></ul>');
});

it('renders inline and multiline display math and leaves prices as text (#288)', () => {
  const { context } = frontend(() => null);
  const html = context.md(String.raw`**Area** is \(a*b*c\) and costs $5.
\[
  \frac{a}{b}
\]`);
  expect(html).toContain('<strong>Area</strong> is <span class="katex">');
  expect(html).toContain('<span class="katex-display">');
  expect(html).toContain('and costs $5.');
  expect(html).not.toContain('<em>');
});

it('keeps links and HTML inside math inert even in finished replies (#288)', () => {
  const { context } = frontend(() => null);
  const html = context.md(String.raw`\(\href{https://example.com}{x}+\url{https://example.com}+\htmlClass{test}{x}+\text{<img src=x>}\)`, { links: true });
  expect(html).toContain('<span class="katex">');
  expect(html).not.toMatch(/<a\s|href=|<img\s|class="test"/);
});

it('shows malformed math as escaped text and renders the rest of the reply (#288)', () => {
  const { context } = frontend(() => null);
  const html = context.md(String.raw`Try \(\frac{<img src=x>}\) then \(x^2\).`);
  expect(html).toContain(String.raw`Try \(\frac{&lt;img src=x&gt;}\) then <span class="katex">`);
  expect(html).not.toContain('<img');
});

it('renders a streamed equation when its closing delimiter arrives (#288)', () => {
  const { context } = frontend(() => null);
  const body = context.document.createElement();
  context.appendToBubble(body, String.raw`Area is \(a*b*c`);
  expect(body.innerHTML).toBe(String.raw`Area is \(a*b*c`);
  context.appendToBubble(body, String.raw`\).`);
  expect(body.innerHTML).toContain('Area is <span class="katex">');
});

it('makes links clickable in the tutor\'s chat replies, not in the student\'s messages', async () => {
  const f = frontend((url) => (url === '/api/chat' ? [200, { reply: 'See [Vaccines](https://en.wikipedia.org/wiki/Vaccine).', model: 'm' }] : null));
  await settle();
  await f.$('#btn-ask').click();
  f.$('#chat-input').value = 'Read [this](https://en.wikipedia.org/wiki/Vaccine)';
  await f.$('#btn-send').click();
  await settle();
  const kids = f.$('#chat-messages').children; // the double keeps the removed "Thinking..." in between
  const [mine, tutor] = [kids[0], kids.at(-1)];
  expect(mine.innerHTML).not.toContain('<a ');
  expect(tutor.innerHTML).toContain('<a href="https://en.wikipedia.org/wiki/Vaccine"');
});

// #270: a tap on the companion helps; "Hide" in its bubble is how it goes away.
it('shows a tip for the lesson that matches what is on screen', async () => {
  const f = await lessonWith([]);
  await f.$('#companion-tip').click();
  expect(f.$('#companion').classList.contains('hidden')).toBe(false);
  expect(f.$('#companion-says').textContent).toBe('Answer in your own words. A sentence or two is enough.'); // no suggested answers here
  f.$('#answer-options').children = [{}, {}]; // a question with suggested answers on screen
  f.$('#answer-options').classList.remove('hidden');
  await f.$('#companion-tip').click();
  expect(f.$('#companion-says').textContent).toBe('Tap a suggested answer, or answer in your own words.');
  await f.$('#btn-ask').click();
  await f.$('#close-chat').click();
  await settle();
  expect(f.$('#companion-says').textContent).toBe('Tap a suggested answer, or answer in your own words.');
  f.context.companion('idle'); // #460: Ask keeps the lesson's tip until the lesson changes its own state
  expect(f.$('#companion-says').textContent).toBe('Ready when you are.');
});

it('a tip never replaces what Ask is waiting for', async () => {
  let reply;
  const pending = new Promise((r) => (reply = r));
  const f = frontend((url) => (url === '/api/chat' ? pending : url === '/api/topics' ? [200, []] : null));
  await settle();
  await f.$('#btn-ask').click();
  f.$('#chat-input').value = 'a question';
  const sent = f.$('#btn-send').click();
  await settle();
  await f.$('#chat-companion-tip').click(); // a tip while the reply is on its way
  expect(f.$('#chat-companion-says').textContent).toBe('Ask me anything: a question, an example, or a quick explanation.');
  await f.$('#btn-topics').click();
  await f.$('#btn-ask').click();
  await settle();
  expect(f.$('#chat-companion').dataset.state).toBe('thinking'); // back to what the chat is doing
  expect(f.$('#chat-companion-says').textContent).toBe('Thinking it over.');
  reply([200, { reply: 'Answer.', model: 'm' }]);
  await sent; await settle();
});

it('shows a tip for the chat when the student taps the companion there', async () => {
  const f = frontend(() => null);
  await settle();
  await f.$('#btn-ask').click();
  await settle();
  await f.$('#chat-companion-tip').click();
  expect(f.$('#chat-companion').classList.contains('hidden')).toBe(false);
  expect(f.$('#chat-companion-says').textContent).toBe('Ask me anything: a question, an example, or a quick explanation.');
});

it('goes away only through Hide, and stays away for the session', async () => {
  const f = await lessonWith([]);
  await f.$('#companion-tip').click();
  await f.$('#companion-hide').click();
  expect(f.$('#companion').classList.contains('hidden')).toBe(true);
  await f.$('#btn-ask').click();
  await settle();
  expect(f.$('#companion').classList.contains('hidden')).toBe(true);
});

// Review of #273: overlapping starts and a failed switch.
const lessonReply = (slug) => [200, { reply: `${slug}, lesson one.`, step: 0, totalSteps: 3, done: false, lesson: { module: 'M', day: 1, title: slug }, lessonId: `L-${slug}` }];

it('lets the newest lesson start win when an older one answers late', async () => {
  let late;
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    const { topicSlug, answer } = JSON.parse(init.body);
    if (answer) return [200, { reply: 'ok', step: 1, totalSteps: 3, done: false }];
    return topicSlug === 'beta' ? new Promise((resolve) => { late = () => resolve(lessonReply('beta')); }) : lessonReply(topicSlug);
  });
  await settle();
  f.$('#active-topic').value = 'beta';
  f.$('#btn-next').click(); // still pending
  await settle();
  f.$('#active-topic').value = 'gamma';
  f.context.startLesson(); // e.g. a second course offer
  await settle();
  late();
  await settle();
  expect(f.$('#lesson-meta').textContent).toBe('M — Day 1: gamma');
  f.$('#lesson-input').value = 'mine';
  await f.$('#btn-lesson-answer').click();
  await settle();
  const sent = JSON.parse(f.calls.findLast((c) => c.url === '/api/lesson').init.body);
  expect(sent).toMatchObject({ topicSlug: 'gamma', lessonId: 'L-gamma', answer: 'mine' });
});

it('takes no answer for the lesson it left when the new one fails to start', async () => {
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    return JSON.parse(init.body).topicSlug === 'beta' ? [500, { error: 'The tutor is unavailable right now.' }] : lessonReply('alpha');
  });
  await settle();
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();
  await settle();
  f.$('#active-topic').value = 'beta';
  await f.$('#btn-next').click();
  await settle();
  expect(f.$('#lesson-input-area').classList.contains('hidden')).toBe(true);
  f.$('#lesson-input').value = 'for alpha';
  await f.context.sendLessonAnswer();
  expect(f.calls.some((c) => c.url === '/api/lesson' && JSON.parse(c.init.body).answer)).toBe(false);
});

it('opens a course built from the chat once its first lessons are ready, even over an open lesson', async () => {
  const f = frontend((url, init) => {
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: { topic: 'Bread', slug: null } }];
    if (url === '/api/add-topic') return [200, { slug: 'bread', status: 'queued', lessonCount: 0 }];
    if (url.startsWith('/api/topic-build?')) return [200, { slug: 'bread', status: 'building', phase: 'plan', lessonCount: 5 }];
    if (url === '/api/progress') return [200, { active_topics: ['alpha', 'bread'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();
  await settle();
  await f.$('#btn-ask').click();
  f.$('#chat-input').value = 'teach me to bake bread';
  await f.$('#btn-send').click();
  await settle();
  await f.$('#chat-messages').children.find((n) => n.className?.includes('course-offer')).children[0].click();
  await settle();
  const starts = f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug);
  expect(starts).toEqual(['alpha', 'bread']);
});

// Review of #273, round 4: the latest choice opens, whatever answers first.
const offerTwice = async (f, courses) => {
  await f.$('#btn-ask').click();
  for (const _ of courses) { f.$('#chat-input').value = 'teach me'; await f.$('#btn-send').click(); await settle(); }
  return f.$('#chat-messages').children.filter((n) => n.className?.includes('course-offer')).map((n) => n.children[0]);
};

it.each(['add', 'retry'])('keeps the topic card chosen after a pending %s request', async (action) => {
  let releaseAlpha;
  const f = frontend((url, init) => {
    if (url === '/api/add-topic') {
      const { topic } = JSON.parse(init.body);
      const answer = [200, { slug: topic, status: 'existing', lessonCount: 9 }];
      return topic === 'alpha' ? new Promise((resolve) => { releaseAlpha = () => resolve(answer); }) : answer;
    }
    if (url === '/api/progress') return [200, { active_topics: ['alpha', 'beta'] }];
    if (url.startsWith('/api/topic-build?')) return [200, { status: 'failed', lessonCount: 0 }];
    if (url === '/api/topics') return [200, []];
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    return null;
  });
  await settle();
  let pending;
  if (action === 'retry') {
    f.context.watchTopicBuild('alpha');
    pending = f.$('#btn-retry-build').click();
  } else {
    f.$('#new-topic').value = 'alpha';
    pending = f.$('#btn-add').click();
  }
  await settle();
  await f.context.selectTopic('beta');
  releaseAlpha();
  await pending;
  await settle();
  expect(f.$('#active-topic').value).toBe('beta');
  expect(f.calls.filter((c) => c.url === '/api/lesson')).toHaveLength(0);
});

it('refreshes after adding a topic instead of reusing a pre-add snapshot', async () => {
  let releaseAdd, releaseBefore;
  let added = false, hold = false;
  const f = frontend((url, init) => {
    if (url === '/api/add-topic') return new Promise((resolve) => { releaseAdd = () => { added = true; resolve([200, { slug: 'beta', status: 'existing', lessonCount: 9 }]); }; });
    if (url === '/api/progress') {
      if (hold && !added) return new Promise((resolve) => { releaseBefore = () => resolve([200, { active_topics: [] }]); });
      return [200, { active_topics: added ? ['beta'] : [] }];
    }
    if (url === '/api/topics') return [200, []];
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    return null;
  });
  await settle();
  f.$('#new-topic').value = 'beta';
  const adding = f.$('#btn-add').click();
  await settle();
  hold = true;
  await f.$('#btn-topics').click();
  await settle();
  releaseAdd();
  await adding;
  await settle();
  releaseBefore();
  await settle();
  expect(f.$('#active-topic').value).toBe('beta');
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug)).toEqual(['beta']);
});

it('keeps a newer build watcher when an earlier lesson start settles', async () => {
  let releaseAlpha, betaLessons = 0;
  const offers = [{ topic: 'Alpha', slug: 'alpha' }, { topic: 'Beta', slug: 'beta' }];
  const f = frontend((url, init) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', course: offers.shift() }];
    if (url === '/api/add-topic') {
      const { topic } = JSON.parse(init.body);
      return [200, { slug: topic, status: 'building', lessonCount: topic === 'alpha' ? 5 : betaLessons }];
    }
    if (url.startsWith('/api/topic-build?')) return [200, { status: 'building', phase: 'plan', lessonCount: url.includes('beta') ? betaLessons : 5 }];
    if (url === '/api/progress') return [200, { active_topics: ['alpha', 'beta'] }];
    if (url === '/api/topics') return [200, []];
    if (url === '/api/lesson') {
      const { topicSlug } = JSON.parse(init.body);
      return topicSlug === 'alpha' ? new Promise((resolve) => { releaseAlpha = () => resolve(lessonReply('alpha')); }) : lessonReply(topicSlug);
    }
    return null;
  });
  await settle();
  const [alpha, beta] = await offerTwice(f, [1, 2]);
  const starting = alpha.click();
  await settle();
  await beta.click();
  await settle();
  releaseAlpha();
  await starting;
  await settle();
  betaLessons = 5;
  f.runTimers();
  await settle();
  expect(f.$('#lesson-meta').textContent).toBe('M — Day 1: beta');
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug)).toEqual(['alpha', 'beta']);
});

it('cancels a loading lesson when the picker changes before another lesson starts', async () => {
  let release;
  const f = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['alpha', 'beta'] }];
    if (url === '/api/lesson') return new Promise((resolve) => { release = () => resolve(lessonReply(JSON.parse(init.body).topicSlug)); });
    return null;
  });
  await settle();
  f.$('#active-topic').value = 'alpha';
  const loading = f.$('#btn-next').click();
  await settle();
  f.$('#active-topic').value = 'beta';
  await f.$('#active-topic').dispatch('change');
  expect(f.$('#lesson-loading').classList.contains('hidden')).toBe(true);
  expect(f.$('#btn-next').disabled).toBe(false);
  release();
  await loading;
  await settle();
  expect(f.$('#active-topic').value).toBe('beta');
  expect(f.$('#lesson-area').classList.contains('hidden')).toBe(true);
  expect(f.$('#lesson-meta').textContent).not.toContain('alpha');
});

it('shares concurrent progress refreshes so every caller waits for the current picker', async () => {
  let hold = false, release;
  const f = frontend((url) => {
    if (url === '/api/progress') return hold ? new Promise((resolve) => { release = () => resolve([200, { active_topics: ['beta'] }]); }) : [200, { active_topics: [] }];
    return null;
  });
  await settle();
  hold = true;
  const before = f.calls.filter((c) => c.url === '/api/progress').length;
  const a = f.context.loadActiveTopics();
  const b = f.context.loadActiveTopics();
  await settle();
  expect(f.calls.filter((c) => c.url === '/api/progress')).toHaveLength(before + 1);
  release();
  expect(await a).toEqual(['beta']);
  expect(await b).toEqual(['beta']);
  expect(f.$('#active-topic').children.filter((option) => option.value === 'beta')).toHaveLength(1);
});

it('keeps the newest course selected when an earlier progress snapshot arrives late', async () => {
  const offers = [{ topic: 'Alpha', slug: 'alpha' }, { topic: 'Beta', slug: 'beta' }];
  let holdAlpha = false;
  const releases = [];
  const f = frontend((url, init) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', course: offers.shift() }];
    if (url === '/api/add-topic') return [200, { slug: JSON.parse(init.body).topic, status: 'existing', lessonCount: 9 }];
    if (url === '/api/progress') return holdAlpha
      ? new Promise((resolve) => { releases.push(() => resolve([200, { active_topics: ['alpha'] }])); })
      : [200, { active_topics: ['alpha', 'beta'] }];
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  const [alpha, beta] = await offerTwice(f, [1, 2]);
  holdAlpha = true;
  const pending = alpha.click();
  await settle();
  holdAlpha = false;
  await beta.click();
  await settle();
  releases.forEach((release) => release());
  await pending;
  await settle();
  expect(f.$('#active-topic').value).toBe('beta');
  await f.$('#btn-next').click();
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug)).toEqual(['beta', 'beta']);
});

it('keeps a topic-card selection when an earlier chat course finishes building', async () => {
  let breadLessons = 0;
  const f = frontend((url, init) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', course: { topic: 'Bread', slug: null } }];
    if (url === '/api/add-topic') return JSON.parse(init.body).topic === 'beta'
      ? [200, { slug: 'beta', status: 'existing', lessonCount: 9 }]
      : [200, { slug: 'bread', status: 'queued', lessonCount: breadLessons }];
    if (url.startsWith('/api/topic-build?')) return [200, { slug: 'bread', status: 'building', phase: 'plan', lessonCount: breadLessons }];
    if (url === '/api/progress') return [200, { active_topics: ['bread', 'beta'] }];
    if (url === '/api/topics') return [200, []];
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    return null;
  });
  await settle();
  const [bread] = await offerTwice(f, [1]);
  await bread.click();
  await settle();
  await f.context.selectTopic('beta');
  breadLessons = 5;
  f.runTimers();
  await settle();
  expect(f.$('#active-topic').value).toBe('beta');
  expect(f.calls.filter((c) => c.url === '/api/lesson')).toHaveLength(0);
});

it('opens the course tapped last, even when the one tapped first answers later', async () => {
  const offers = [{ topic: 'Alpha', slug: 'alpha' }, { topic: 'Beta', slug: 'beta' }];
  let release;
  const f = frontend((url, init) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: offers.shift() }];
    if (url === '/api/add-topic') {
      const { topic } = JSON.parse(init.body);
      const answer = [200, { slug: topic, status: 'existing', lessonCount: 9 }];
      return topic === 'alpha' ? new Promise((resolve) => { release = () => resolve(answer); }) : answer;
    }
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    if (url === '/api/progress') return [200, { active_topics: ['alpha', 'beta'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  const [a, b] = await offerTwice(f, [1, 2]);
  a.click(); // still being added
  await settle();
  await b.click();
  await settle();
  release();
  await settle();
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug)).toEqual(['beta']);
  expect(a.disabled).toBe(false); // free for another try
});

it('does not open a course built from the chat over one chosen after it', async () => {
  const offers = [{ topic: 'Bread', slug: null }, { topic: 'Beta', slug: 'beta' }];
  let breadLessons = 0;
  const f = frontend((url, init) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: offers.shift() }];
    if (url === '/api/add-topic') {
      const { topic } = JSON.parse(init.body);
      return topic === 'beta' ? [200, { slug: 'beta', status: 'existing', lessonCount: 9 }] : [200, { slug: 'bread', status: 'queued', lessonCount: breadLessons }];
    }
    if (url.startsWith('/api/topic-build?')) return [200, { slug: 'bread', status: 'building', phase: 'plan', lessonCount: breadLessons }];
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    if (url === '/api/progress') return [200, { active_topics: ['bread', 'beta'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  const [bread, beta] = await offerTwice(f, [1, 2]);
  await bread.click(); // building, no lessons yet
  await settle();
  await beta.click(); // opens now
  await settle();
  breadLessons = 5; // Bread's starter lessons are ready
  f.runTimers();
  await settle();
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug)).toEqual(['beta']);
  expect(f.$('#lesson-meta').textContent).toBe('M — Day 1: beta');
});

it('does not say a course is open when its first lesson fails to start', async () => {
  const f = frontend((url) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: { topic: 'Beta', slug: 'beta' } }];
    if (url === '/api/add-topic') return [200, { slug: 'beta', status: 'existing', lessonCount: 9 }];
    if (url === '/api/lesson') return [500, { error: 'The tutor is unavailable right now.' }];
    if (url === '/api/progress') return [200, { active_topics: ['beta'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  const [beta] = await offerTwice(f, [1]);
  await beta.click();
  await settle();
  expect(f.$('#chat-messages').children.some((n) => /first lesson is open/.test(n.innerHTML))).toBe(false);
  expect(beta.disabled).toBe(false);
});

// Review of #273, round 5.
it('does not let a build finishing during the next lesson\'s load take the screen', async () => {
  const offers = [{ topic: 'Bread', slug: null }, { topic: 'Beta', slug: 'beta' }];
  let breadLessons = 0;
  let releaseBeta;
  const f = frontend((url, init) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: offers.shift() }];
    if (url === '/api/add-topic') {
      const { topic } = JSON.parse(init.body);
      return topic === 'beta' ? [200, { slug: 'beta', status: 'existing', lessonCount: 9 }] : [200, { slug: 'bread', status: 'queued', lessonCount: breadLessons }];
    }
    if (url.startsWith('/api/topic-build?')) return [200, { slug: 'bread', status: 'building', phase: 'plan', lessonCount: breadLessons }];
    if (url === '/api/lesson') {
      const { topicSlug } = JSON.parse(init.body);
      return topicSlug === 'beta' ? new Promise((resolve) => { releaseBeta = () => resolve(lessonReply('beta')); }) : lessonReply(topicSlug);
    }
    if (url === '/api/progress') return [200, { active_topics: ['bread', 'beta'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  const [bread, beta] = await offerTwice(f, [1, 2]);
  await bread.click();
  await settle();
  beta.click(); // Beta's lesson is loading
  await settle();
  breadLessons = 5;
  f.runTimers(); // Bread's starter lessons arrive meanwhile
  await settle();
  releaseBeta();
  await settle();
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body).topicSlug)).toEqual(['beta']);
  expect(f.$('#lesson-meta').textContent).toBe('M — Day 1: beta');
});

it('says a finished course is finished, not open', async () => {
  const f = frontend((url) => {
    if (url === '/api/chat') return [200, { reply: 'Sure.', model: 'm', course: { topic: 'Beta', slug: 'beta' } }];
    if (url === '/api/add-topic') return [200, { slug: 'beta', status: 'existing', lessonCount: 9 }];
    if (url === '/api/lesson') return [200, { done: true, message: 'All lessons completed!' }];
    if (url === '/api/progress') return [200, { active_topics: ['beta'] }];
    if (url === '/api/topics') return [200, []];
    return null;
  });
  await settle();
  const [beta] = await offerTwice(f, [1]);
  await beta.click();
  await settle();
  const said = f.$('#chat-messages').children.map((n) => n.innerHTML).join('\n');
  expect(said).not.toMatch(/first lesson is open/);
  expect(said).toMatch(/already finished every lesson in <strong>Beta<\/strong>/);
});

// #281: the sources line renders as a quiet quote, its link kept only where links are allowed.
it('renders a closing sources line as a quote', () => {
  const { context } = frontend(() => null);
  const reply = 'A **key** idea.\n\nWhat next?\n\n> 📚 Sources: [Vaccine](https://en.wikipedia.org/wiki/Vaccine)';
  expect(context.md(reply, { links: true })).toBe('A <strong>key</strong> idea.<br><br>What next?<blockquote class="md-quote">📚 Sources: <a href="https://en.wikipedia.org/wiki/Vaccine" target="_blank" rel="noopener noreferrer">Vaccine</a></blockquote>');
  expect(context.md(reply)).toContain('<blockquote class="md-quote">📚 Sources: Vaccine</blockquote>'); // no links here
});

it.each(['- First\n- Second', '1. First\n2. Second', '## A heading'])('renders a source immediately after %s as a quote', (body) => {
  const { context } = frontend(() => null);
  const html = context.md(`${body}\n> 📚 Sources: [Vaccine](https://en.wikipedia.org/wiki/Vaccine)`, { links: true });
  expect(html).toContain('<blockquote class="md-quote">📚 Sources: <a');
  expect(html).not.toContain('&gt;');
  expect(html).not.toMatch(/<(?:li|h4)[^>]*>[^<]*<blockquote/);
});

// #279: the day's personal line fills in under the greeting; the chat greets by name.
it('adds the day\'s personal line under the welcome, and the chat greets the student by name', async () => {
  const f = frontend((url) => {
    if (url === '/api/user') return [200, { hasProfile: true, onboarded: true, welcome: WELCOME }];
    if (url === '/api/user?greeting=1') return [200, { greeting: 'Ada means noble, which seems about right.' }];
    return null;
  });
  await settle();
  expect(f.$('#welcome-touch').textContent).toBe('Ada means noble, which seems about right.');
  expect(f.$('#welcome-touch').classList.contains('hidden')).toBe(false);
  await f.$('#btn-ask').click();
  expect(f.$('#chat-companion-says').textContent).toBe("What's on your mind, Ada?");
});

it('keeps the welcome as it is when there is no line today', async () => {
  for (const greeting of [[200, { greeting: null }], [500, { error: 'x' }], [402, { connect: true, error: 'Daily limit', reason: 'daily_limit' }]]) {
    const f = frontend((url) => (url === '/api/user' ? [200, { hasProfile: true, onboarded: true, welcome: WELCOME }] : url === '/api/user?greeting=1' ? greeting : null));
    await settle();
    expect(f.$('#welcome-touch').classList.contains('hidden')).toBe(true);
    expect(f.$('#empty-title').textContent).toBe('Welcome back, Ada.');
    expect(f.$('#connect-banner').classList.contains('hidden')).toBe(true);
  }
});

it.each([[62, false], [0, false], [undefined, false], [62, true]])('loads a lesson video only after its play button is clicked (#286, start %s, resumed %s)', async (start, resumed) => {
  const visual = { kind: 'video', id: 'aircAruvnKk', start, caption: '<b>See alpha</b>' };
  const { $, calls } = frontend((url) => url === '/api/lesson'
    ? [200, { lesson: { day: 1, title: 'Alpha' }, reply: 'Why alpha?', visual, resumed }]
    : null);
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();

  const [bubble] = $('#lesson-prompt').children;
  expect(bubble.innerHTML).toContain('Why alpha?');
  const [card] = bubble.children;
  expect(card?.className).toBe('lesson-video');
  const [play, caption] = card.children;
  expect(caption.textContent).toBe(visual.caption);
  expect(play.type).toBe('button');
  expect(card.children.every((node) => !node.src)).toBe(true);
  expect(calls.every(({ url }) => url.startsWith('/'))).toBe(true);
  play.click();
  expect(card.children[0].src).toBe('https://www.youtube-nocookie.com/embed/aircAruvnKk' + (start === undefined ? '' : `?start=${start}`));
});

it('offers the written video facts in a collapsed disclosure without loading the player (#516)', async () => {
  const [, opened] = lessonReply('alpha');
  const resourceSummary = 'Alpha fell from <10> to 6.';
  const visual = { kind: 'video', id: 'aircAruvnKk' };
  const view = { ...opened, resourceSummary, visual, resourceFirst: true };
  const { $ } = frontend((url) => url === '/api/lesson' ? [200, view] : null);
  await settle();
  $('#active-topic').value = 'alpha';
  await $('#btn-next').click();
  const [bubble] = $('#lesson-prompt').children;
  const [resource] = bubble.children;
  const [video, details] = resource.children;
  expect(video.className).toBe('lesson-video');
  expect(details).toMatchObject({ tagName: 'DETAILS' });
  expect(details.getAttribute('open')).toBeFalsy();
  expect(details.children[0]).toMatchObject({ tagName: 'SUMMARY', textContent: 'Text version' });
  expect(details.children[1]).toMatchObject({ textContent: resourceSummary, innerHTML: '' });
});

// #252: one conversation carries across turns and a suggestion only opens Learn on a click.
it('sends the previous chat exchange and opens an offered lesson only on click', async () => {
  const f = frontend((url, init) => {
    if (url === '/api/chat') return JSON.parse(init.body).message === 'Explain signs'
      ? [200, { reply: 'Mind the negatives.' }]
      : [200, { reply: 'Let us review.', lesson: { slug: 'custom-algebra', topic: 'Custom algebra' } }];
    if (url === '/api/progress') return [200, { active_topics: ['geometry', 'custom-algebra'] }];
    if (url === '/api/lesson') return [200, { done: true, message: 'All lessons completed.' }];
    return null;
  });
  await settle();
  await f.$('#btn-ask').click();
  for (const message of ['Explain signs', 'Can we review that?']) {
    f.$('#chat-input').value = message;
    await f.$('#btn-send').click();
  }
  const calls = f.calls.filter((c) => c.url === '/api/chat');
  expect(JSON.parse(calls[1].init.body)).toEqual({ message: 'Can we review that?', history: [
    { role: 'user', content: 'Explain signs' }, { role: 'assistant', content: 'Mind the negatives.' },
    { role: 'user', content: 'Current learning context: Geometry' },
  ] });
  expect(f.calls.some((c) => c.url === '/api/lesson' || c.url === '/api/add-topic')).toBe(false);
  const offer = f.$('#chat-messages').children.find((n) => n.className?.includes('course-offer'));
  expect(offer.children[0].textContent).toBe('Open lesson: Custom algebra');
  await offer.children[0].click();
  expect(f.$('#view-chat').open).toBe(false);
  expect(f.calls.filter((c) => c.url === '/api/lesson').map((c) => JSON.parse(c.init.body))).toEqual([{ topicSlug: 'custom-algebra' }]);
  expect(f.calls.some((c) => c.url === '/api/add-topic')).toBe(false);
});

it.each(['reopened course', 'final answer', 'recovered final answer'])('shows next topics with the completion in the current-question panel (%s, #213)', async (entry) => {
  const completion = {
    done: true, message: 'All lessons completed!',
    nextTopics: [{ slug: 'beta', topic: 'Beta' }, { slug: 'gamma', topic: 'Gamma' }],
  };
  const f = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['alpha', 'beta'] }];
    if (url === '/api/add-topic') return [200, { slug: 'beta', status: 'existing', lessonCount: 9 }];
    if (url === '/api/lesson') {
      if (entry === 'reopened course') return [200, completion];
      const { answer, lessonId, recover } = JSON.parse(init.body);
      const final = { ...completion, lessonId, reply: 'Good work.' };
      if (recover) return [200, { ...final, recovery: 'finished', matched: true }];
      if (answer) {
        if (entry === 'recovered final answer') throw new Error('Connection dropped');
        return [200, final];
      }
      return lessonReply('alpha');
    }
    return null;
  });
  await settle();
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();
  if (entry !== 'reopened course') {
    f.$('#lesson-input').value = 'An answer.';
    await f.$('#btn-lesson-answer').click();
  }
  if (entry === 'recovered final answer') await f.$('#btn-lesson-recover').click();

  const nodes = (node) => [node, ...node.children.flatMap(nodes)];
  const panel = nodes(f.$('#lesson-prompt'));
  expect(panel.map((node) => node.innerHTML + node.textContent).join(' ')).toContain(completion.message);
  const beta = panel.find((node) => node.textContent === 'Beta');
  expect(beta).toBeDefined();
  expect(panel.some((node) => node.textContent === 'Gamma')).toBe(true);
  expect(f.$('#lesson-input-area').classList.contains('hidden')).toBe(true);
  await beta.click();
  expect(f.$('#active-topic').value).toBe('beta');
});

it.each([false, true])('appends the escaped explainer and its sources on the concept reply (resumed %s, #284)', async (resumed) => {
  const [, opened] = lessonReply('alpha');
  const explainer = {
    paragraph: 'Compare <img src=x> with the fixed choice.',
    keyPoints: ['Keep <b>fixed</b>', 'Check <svg>', 'Compare'],
    quote: { text: 'Look at <script>', source: { title: '<i>Article</i>', url: 'https://en.wikipedia.org/wiki/Alpha' } },
  };
  const concept = {
    ...opened, resumed, step: 1, explainer,
    visual: { kind: 'video', id: 'aircAruvnKk' },
    reply: 'Try <img src=x>. Would either switch?\n> 📚 Sources: [Alpha](https://en.wikipedia.org/wiki/Alpha)',
  };
  const f = frontend((url, init) => url === '/api/lesson'
    ? [200, resumed || JSON.parse(init.body).answer ? concept : opened]
    : null);
  await settle();
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();
  if (!resumed) await answer(f, '<img src=x>');
  const [bubble] = f.$('#lesson-prompt').children;
  const [card] = bubble.children;
  expect(bubble.innerHTML).toContain('Try &lt;img src=x&gt;. Would either switch?');
  expect(bubble.innerHTML).not.toContain('📚 Sources:');
  expect(card?.className).toBe('lesson-explainer');
  expect(card.innerHTML).toContain('<p>Compare &lt;img src=x&gt; with the fixed choice.</p>');
  expect(card.innerHTML).toContain('<li>Keep &lt;b&gt;fixed&lt;/b&gt;</li>');
  expect(card.innerHTML).toContain('Look at &lt;script&gt;');
  expect(card.innerHTML).toContain('>&lt;i&gt;Article&lt;/i&gt;</a>');
  expect(card.children[0].className).toBe('lesson-video');
  expect(card.children[1].innerHTML).toContain('📚 Sources: <a');
  if (!resumed) expect(f.$('#lesson-conversation').children.at(-1).innerHTML)
    .toBe('<span class="visually-hidden">You: </span>&lt;img src=x&gt;'); // #517
});

it.each([
  [false, '<img src=x> & paths'], [true, '<img src=x> & paths'], [false, ''],
])('renders Wikimedia captions and credits as text (explainer %s, caption %j, #516)', async (withExplainer, text) => {
  const [, opened] = lessonReply('alpha');
  const visual = {
    kind: 'image',
    url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Alpha.png',
    caption: text,
    attribution: {
      artist: '<b>Artist</b> & others',
      license: '<i>CC BY 4.0</i>',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      fileUrl: 'https://commons.wikimedia.org/wiki/File:Alpha.png',
    },
  };
  const view = withExplainer ? {
    ...opened, resumed: true, step: 1, visual,
    explainer: { paragraph: 'See alpha.', keyPoints: ['Notice the axes.'] },
  } : { ...opened, visual };
  const f = frontend((url) => url === '/api/lesson' ? [200, view] : null);
  await settle();
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();
  const [bubble] = f.$('#lesson-prompt').children;
  const container = withExplainer ? bubble.children.find((el) => el.className === 'lesson-explainer') : bubble;
  const figure = container.children.find((el) => el.className === 'lesson-image');
  expect(figure).toBeDefined();
  const [img, caption] = figure.children;
  expect(img).toMatchObject({ src: visual.url, loading: 'lazy', alt: '' });
  expect(caption.textContent).toBe(visual.caption);
  expect(caption.innerHTML).toBe('');
  const [credit] = caption.children;
  expect(credit.textContent).toBe('Image: <b>Artist</b> & others, <i>CC BY 4.0</i>, ');
  expect(credit.innerHTML).toBe('');
  expect(credit.children[0]).toMatchObject({ href: visual.attribution.fileUrl, textContent: 'via Wikimedia Commons' });
});

it('keeps fenced code literal and renders nested lists and tables (#290)', () => {
  const { context } = frontend(() => null);
  const code = '~~~js\n**literal** <tag>\n~~~';
  expect(context.md(code)).toBe('<pre><code class="language-js">**literal** &lt;tag&gt;\n</code></pre>');
  expect(context.md('- Parent\n  - Child')).toBe('<ul><li>Parent<ul><li>Child</li></ul></li></ul>');
  expect(context.md('| A | B |\n| --- | --- |\n| 1 | 2 |')).toMatch(/<table>[\s\S]*<td>2<\/td>[\s\S]*<\/table>/);
});

it('applies the lesson link allowlist to parsed links (#290)', () => {
  const { context } = frontend(() => null);
  const resource = 'https://ocw.mit.edu/notes.pdf';
  expect(context.md(`[Notes](${resource})`, { links: true, linkResources: [resource] })).toContain(`href="${resource}"`);
  expect(context.md('[Other](https://unlisted.invalid/notes.pdf)', { links: true })).toBe('Other');
  expect(context.md('[Other][ref]\n\n[ref]: https://unlisted.invalid/notes.pdf', { links: true })).toBe('Other');
  expect(context.md('<https://unlisted.invalid/notes.pdf>', { links: true })).not.toContain('<a ');
  expect(context.md('<img src="https://unlisted.invalid/track"> ![Alt](https://unlisted.invalid/track)', { links: true }))
    .toBe('&lt;img src=&quot;https://unlisted.invalid/track&quot;&gt; Alt');
});

it.each([
  ['key Custom <label>', 'key', 'Custom &lt;label&gt;'],
  ['mistake', 'mistake', 'Common mistake'],
  ['example', 'example', 'Worked example'],
])('draws the %s lesson callout with renderer-owned markup (#290)', (opener, kind, title) => {
  const { context } = frontend(() => null);
  const body = '**Think** <tag> [Notes](https://en.wikipedia.org/wiki/Nash) [Other](https://unlisted.invalid/)';
  const source = `Before\n:::${opener}\n${body}\n:::\nAfter`;
  expect(context.md(source, { links: true })).toBe(
    `Before<br><aside class="md-callout md-callout-${kind}"><strong class="md-callout-title">${title}</strong><strong>Think</strong> &lt;tag&gt; <a href="https://en.wikipedia.org/wiki/Nash" target="_blank" rel="noopener noreferrer">Notes</a> Other</aside>After`,
  );
  expect(context.md(source)).not.toContain('<a ');
});

it('keeps an unfinished streamed callout and unknown blocks literal (#290)', () => {
  const { context } = frontend(() => null);
  const body = { dataset: {}, innerHTML: '' };
  const bubble = { querySelector: () => body };
  context.appendToBubble(bubble, ':::key\n**Think** <tag>');
  expect(body.innerHTML).toBe(':::key<br>**Think** &lt;tag&gt;');
  context.appendToBubble(bubble, '\n:::\n');
  expect(body.innerHTML).toContain('<aside class="md-callout md-callout-key">');
  expect(body.innerHTML).toContain('<strong>Think</strong>');
  expect(context.md(':::unknown\n**literal** <tag>\n:::\n\n**Next**')).toBe(
    ':::unknown<br>**literal** &lt;tag&gt;<br>:::<br><strong>Next</strong>',
  );
});

it('offers a native answer reveal only for complete spoiler pairs outside code (#290)', () => {
  const { context } = frontend(() => null);
  expect(context.md('Try ||<answer> & 42|| now')).toBe(
    'Try <details class="md-answer"><summary>Show answer</summary>&lt;answer&gt; &amp; 42</details> now',
  );
  expect(context.md('Try ||unfinished', { streaming: true })).toBe('Try ||unfinished');
  expect(context.md('`||literal||` and ||||')).toBe('<code>||literal||</code> and ||||');
  expect(context.md('|||literal||| and ||42||')).toBe(
    '|||literal||| and <details class="md-answer"><summary>Show answer</summary>42</details>',
  );
  expect(context.md('~~~\n:::key\n||literal||\n:::\n~~~')).toContain('<code>:::key\n||literal||\n:::\n</code>');
  expect(context.md(':::example\n~~~\n:::\n~~~\n:::')).toContain('<pre><code>:::\n</code></pre></aside>');
});

it('prepends the resource player and renders the question with its lesson links (#289, #290)', async () => {
  const [, opened] = lessonReply('alpha');
  const resource = 'https://ocw.mit.edu/notes.pdf';
  const view = {
    ...opened,
    reply: `**What evidence** supports the [notes](${resource}) and [this claim](https://unlisted.invalid/)?`,
    linkResources: [resource],
    resourceFirst: true,
    visual: { kind: 'video', id: 'aircAruvnKk' },
  };
  const f = frontend((url) => url === '/api/lesson' ? [200, view] : null);
  await settle();
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();
  const [bubble] = f.$('#lesson-prompt').children;
  expect(bubble.children[0].children[0].className).toBe('lesson-video');
  expect(bubble.innerHTML).toContain('<strong>What evidence</strong>');
  expect(bubble.innerHTML).toContain(`href="${resource}"`);
  expect(bubble.innerHTML).not.toContain('unlisted.invalid');
});

it.each([false, true])('shows only the lesson resources in the current question (resumed %s, #293)', async (resumed) => {
  const [, opened] = lessonReply('alpha');
  const article = 'https://ocw.mit.edu/notes?a="<b>chapter</b>&b=2';
  const video = 'https://www.youtube.com/watch?v=aircAruvnKk&t=62';
  const view = {
    ...opened,
    resumed,
    reply: 'Why alpha? [Model suggestion](https://www.youtube.com/results?search_query=alpha)',
    linkResources: [article, video],
  };
  const f = frontend((url, init) => {
    if (url !== '/api/lesson') return null;
    const { topicSlug, answer } = JSON.parse(init.body);
    if (topicSlug !== 'alpha') return lessonReply(topicSlug);
    if (answer === 'first') return [200, { ...view, step: 1, reply: 'What follows?' }];
    if (answer) return [200, { ...view, done: true, reply: 'Well done.' }];
    return [200, view];
  });
  await settle();
  const prompt = f.$('#lesson-prompt');
  f.$('#active-topic').value = 'alpha';
  await f.$('#btn-next').click();

  const [bubble, details] = prompt.children;
  expect(bubble.innerHTML).toContain('Model suggestion');
  expect(details?.className).toBe('lesson-resources');
  expect(details.open).toBeFalsy();
  const [summary, list] = details.children;
  expect(summary.textContent).toBe('Watch / Read');
  const links = list.children.map((row) => row.children[0]);
  expect(links.map((link) => link.href)).toEqual([new URL(article).href, video]);
  expect(links.map((link) => link.textContent)).toEqual([`Read · ${article}`, `Video · ${video}`]);
  expect(links.map((link) => link.innerHTML)).toEqual(['', '']);

  f.$('#lesson-input').value = 'first';
  await f.$('#btn-lesson-answer').click();
  expect(prompt.children[1]?.className).toBe('lesson-resources');
  expect(f.$('#lesson-conversation').children).not.toContain(details);

  f.$('#lesson-input').value = 'second';
  await f.$('#btn-lesson-answer').click();
  expect(prompt.children.some((child) => child.className === 'lesson-resources')).toBe(false);

  f.$('#active-topic').value = 'beta';
  await f.$('#btn-next').click();
  expect(prompt.children).toHaveLength(1);
});

it('keeps a streamed fence literal until its closing line arrives (#290)', () => {
  const { context } = frontend(() => null);
  const body = context.document.createElement();
  context.appendToBubble(body, '~~~js\n**literal** <tag>');
  expect(body.innerHTML).toBe('~~~js<br>**literal** &lt;tag&gt;');
  context.appendToBubble(body, '\n~~~');
  expect(body.innerHTML).toBe('<pre><code class="language-js">**literal** &lt;tag&gt;\n</code></pre>');
});

it('keeps display math across blank lines and TeX inside fenced code literal (#290)', () => {
  const { context } = frontend(() => null);
  const html = context.md('Before\n\\[\nx\n\n+y\n\\]\n\n~~~text\n\\(a*b*c\\)\n~~~');
  expect(html).toContain('<span class="katex-display">');
  expect(html).toContain('<pre><code class="language-text">\\(a*b*c\\)\n</code></pre>');
});

it('offers a direct provider, clears the password on submit, and supports removal (#240)', async () => {
  let provider;
  const { $, calls } = frontend((url, init) => {
    if (url !== '/api/openrouter') return null;
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      provider = body.action === 'save' ? body.provider : undefined;
      return [200, { connected: Boolean(provider), provider }];
    }
    return [200, { connected: Boolean(provider), provider, trialLessonsLeft: 0, trialLessons: 3 }];
  });
  await settle();
  $('#btn-manage-key').click();
  expect($('#connect-banner').classList.contains('hidden')).toBe(false);
  $('#key-provider').value = 'anthropic';
  $('#key-input').value = 'fixture-secret';
  await $('#key-form').dispatch('submit');
  await settle();
  const save = calls.find(({ url, init }) => url === '/api/openrouter' && init.method === 'POST');
  expect(JSON.parse(save.init.body)).toEqual({ action: 'save', provider: 'anthropic', key: 'fixture-secret' });
  expect($('#key-input').value).toBe('');
  expect($('#key-status').textContent).toBe('Anthropic key saved');
  expect($('#btn-disconnect').classList.contains('hidden')).toBe(false);
  await $('#btn-disconnect').click();
  await settle();
  expect($('#btn-disconnect').classList.contains('hidden')).toBe(true);
});

// #240 review: a save still being checked would store the key again after a removal.
it.each([
  ['succeeds', [200, { connected: true }]],
  ['is refused', [400, { error: 'refused' }]],
])('does not offer Remove key while a save is pending, and offers it again once the save %s', async (_, answer) => {
  const save = deferred();
  const { $ } = frontend((url, init) => (url === '/api/openrouter' && init.method === 'POST' ? save.promise : null));
  await settle();
  $('#key-input').value = 'sk-or-mine';
  const saving = $('#key-form').dispatch('submit');
  expect([$('#btn-save-key').disabled, $('#btn-disconnect').disabled]).toEqual([true, true]);
  save.resolve(answer);
  await saving;
  expect([$('#btn-save-key').disabled, $('#btn-disconnect').disabled]).toEqual([false, false]);
});

it.each([
  ['succeeds', [200, { connected: false }]],
  ['fails', [503, {}]],
])('does not offer Save key while a removal is pending, and offers it again once the removal %s', async (_, answer) => {
  const removal = deferred();
  const { $ } = frontend((url, init) => (url === '/api/openrouter' && init.method === 'POST' ? removal.promise : null));
  await settle();
  const removing = $('#btn-disconnect').click();
  expect([$('#btn-save-key').disabled, $('#btn-disconnect').disabled]).toEqual([true, true]);
  removal.resolve(answer);
  await removing;
  expect([$('#btn-save-key').disabled, $('#btn-disconnect').disabled]).toEqual([false, false]);
});

it('offers neither Save key nor Remove key while an OpenRouter connection is being saved', async () => {
  const connect = deferred();
  const { $ } = frontend((url, init) => (url === '/api/openrouter' && init.method === 'POST' ? connect.promise : null), '?code=abc');
  await settle();
  expect([$('#btn-save-key').disabled, $('#btn-disconnect').disabled]).toEqual([true, true]);
  connect.resolve([200, { connected: true }]);
  await settle();
  expect([$('#btn-save-key').disabled, $('#btn-disconnect').disabled]).toEqual([false, false]);
});

it('keeps progress while making unstarted courses discoverable by category and concept (#471)', async () => {
  const math = { id: 'math', name: 'Math & logic', description: 'Numbers and reasoning.' };
  const topics = [
    { slug: 'logic', topic: 'Logic', completed: 1, total: 10, category: math },
    { slug: 'counting', topic: 'Counting', completed: 0, total: 8, level: 'beginner', category: math, concepts: ['combinations'] },
    { slug: 'knots', topic: 'Knots', completed: 0, total: 7, level: 'advanced', starter: true },
  ];
  const { $ } = frontend((url) => url === '/api/topics' ? [200, topics] : null);
  await $('#btn-topics').click();
  await settle();
  const list = $('#topic-list');
  expect(list.innerHTML).toMatch(/In progress.*Good first courses/s);
  expect(list.innerHTML).toContain('Starter course');
  $('#topic-category').value = 'math';
  $('#topic-category').dispatch('change');
  expect($('#topic-category-description').textContent).toBe(math.description);
  expect(list.innerHTML).not.toContain('Knots');
  $('#search-topics').value = 'combinations';
  $('#search-topics').dispatch('input');
  expect(list.innerHTML).toContain('Counting');
  expect(list.innerHTML).not.toContain('Logic');
});

it.each([
  ['#btn-lesson-skip', 'skip'],
  ['#btn-lesson-deeper', 'go deeper'],
])('preserves typed draft and never restores %s command text into #lesson-input on reload or recovery', async (button, command) => {
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  let recoveryResponse = { ...LESSON_START, recovery: 'ready' };
  let failAnswer = true;
  const open = () => frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['demo'] }];
    if (url !== '/api/lesson') return null;
    const body = JSON.parse(init.body);
    if (body.recover) return [200, recoveryResponse];
    if (body.answer && failAnswer) throw new Error('Offline');
    return [200, LESSON_START];
  }, '', { storage });

  const first = open();
  await settle();
  await first.$('#btn-next').click();
  first.$('#lesson-input').value = 'My partial reasoning';
  first.$('#lesson-input').dispatch('input');
  await first.$(button).click();
  expect(first.$('#lesson-input').value).toBe('My partial reasoning');

  const reloadReady = open();
  await settle();
  expect(reloadReady.$('#lesson-input').value).toBe('My partial reasoning');
  expect(reloadReady.$('#lesson-input').disabled).toBe(false);
  expect(reloadReady.$('#lesson-input').readOnly).toBe(false);
  const recoverCall = reloadReady.calls.filter(({ url }) => url === '/api/lesson').map(({ init }) => JSON.parse(init.body));
  expect(recoverCall).toEqual([{ topicSlug: 'demo', lessonId: 'L1', step: 0, answer: command, recover: true }]);
  expect(JSON.parse(saved.get('opentutor-lesson-drafts')).topics.demo).toEqual({ lessonId: 'L1', step: 0, text: 'My partial reasoning' });

  // Also verify empty input + interrupted command recovers the command without putting command text into #lesson-input
  reloadReady.$('#lesson-input').value = '';
  reloadReady.$('#lesson-input').dispatch('input');
  await reloadReady.$(button).click();
  expect(reloadReady.$('#lesson-input').value).toBe('');

  recoveryResponse = { ...LESSON_START, recovery: 'advanced', matched: true, step: 1, reply: 'Next question?' };
  const reloadAdvanced = open();
  await settle();
  expect(reloadAdvanced.$('#lesson-input').value).toBe('');
  expect(reloadAdvanced.$('#lesson-progress').textContent).toBe('Step 2');
  expect(reloadAdvanced.$('#lesson-conversation').children.at(-1).innerHTML).toContain(command);
});

it('keeps #lesson-input selectable (disabled=false, readOnly=true) when recovery fails offline, then re-enables editing when recovered', async () => {
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  let offline = true;
  const open = () => frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['demo'] }];
    if (url !== '/api/lesson') return null;
    const body = JSON.parse(init.body);
    if (body.recover) {
      if (offline) throw new Error('Offline');
      return [200, { ...LESSON_START, recovery: 'ready' }];
    }
    if (body.answer && offline) throw new Error('Offline');
    return [200, LESSON_START];
  }, '', { storage });

  const first = open();
  await settle();
  await first.$('#btn-next').click();
  first.$('#lesson-input').value = 'Draft to copy';
  await first.$('#btn-lesson-answer').click();
  expect(first.$('#lesson-input').disabled).toBe(false);
  expect(first.$('#lesson-input').readOnly).toBe(true);
  expect(first.$('#btn-lesson-answer').disabled).toBe(true);

  const reloaded = open();
  await settle();
  expect(reloaded.$('#lesson-status').textContent).toBe('Could not check your answer. Your draft is still here. Check again when connected.');
  expect(reloaded.$('#lesson-input').value).toBe('Draft to copy');
  expect(reloaded.$('#lesson-input').disabled).toBe(false);
  expect(reloaded.$('#lesson-input').readOnly).toBe(true);
  expect(reloaded.$('#btn-lesson-answer').disabled).toBe(true);
  expect(reloaded.$('#btn-lesson-recover').disabled).toBe(false);

  offline = false;
  await reloaded.$('#btn-lesson-recover').click();
  expect(reloaded.$('#lesson-input').disabled).toBe(false);
  expect(reloaded.$('#lesson-input').readOnly).toBe(false);
  expect(reloaded.$('#btn-lesson-answer').disabled).toBe(false);
  expect(reloaded.$('#lesson-input').value).toBe('Draft to copy');
});

it('validates empty #new-topic on Add click and Enter key, focusing #new-topic', async () => {
  const { $, calls, focused } = frontend(() => null);
  await settle();
  await $('#btn-topics').click();
  await settle();

  $('#new-topic').value = '   ';
  await $('#btn-add').click();
  expect($('#topic-error').textContent).toBe('Enter a topic you want to learn.');
  expect(focused()).toBe($('#new-topic'));
  expect(calls.some((c) => c.url === '/api/add-topic')).toBe(false);

  for (const selector of ['#new-topic', '#new-goal', '#new-skip']) {
    $('#topic-error').textContent = '';
    const preventDefault = vi.fn();
    await $(selector).dispatch('keydown', { key: 'Enter', preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect($('#topic-error').textContent).toBe('Enter a topic you want to learn.');
    expect(focused()).toBe($('#new-topic'));
    expect(calls.some((c) => c.url === '/api/add-topic')).toBe(false);
  }
});

it.each(['#new-topic', '#new-goal', '#new-skip'])('submits the custom topic form when pressing Enter in %s', async (selector) => {
  const { $, calls } = frontend((url, init) => {
    if (url === '/api/add-topic') return [200, { slug: 'orbital-mechanics', status: 'existing', lessonCount: 5 }];
    if (url === '/api/progress') return [200, { active_topics: ['orbital-mechanics'] }];
    if (url === '/api/topics') return [200, []];
    if (url === '/api/lesson') return lessonReply(JSON.parse(init.body).topicSlug);
    return null;
  });
  await settle();
  await $('#btn-topics').click();
  await settle();

  $('#new-topic').value = 'Orbital mechanics';
  $('#new-level').value = 'intermediate';
  $('#new-goal').value = 'Understand Hohmann transfers';
  $('#new-skip').value = 'Basic algebra';

  // Shift+Enter or IME composition should not submit
  await $(selector).dispatch('keydown', { key: 'Enter', shiftKey: true, preventDefault: vi.fn() });
  await $(selector).dispatch('keydown', { key: 'Enter', isComposing: true, preventDefault: vi.fn() });
  expect(calls.some((c) => c.url === '/api/add-topic')).toBe(false);

  const preventDefault = vi.fn();
  await $(selector).dispatch('keydown', { key: 'Enter', preventDefault });
  await settle();
  expect(preventDefault).toHaveBeenCalledOnce();
  const addCall = calls.find((c) => c.url === '/api/add-topic');
  expect(JSON.parse(addCall.init.body)).toEqual({
    topic: 'Orbital mechanics',
    level: 'intermediate',
    goal: 'Understand Hohmann transfers',
    skip: 'Basic algebra',
  });
});

it('highlights #lesson-note as a mastery-gate callout when lesson.gate is present and clears it on next turn', async () => {
  const gateLesson = {
    ...LESSON_START,
    lesson: {
      day: 7,
      module: 'Toolkit',
      title: 'Gate G1 review: arrow notation',
      review: true,
      gate: { id: 'G1', pass: '3 consecutive mechanisms' },
    },
    note: 'Gate G1 check on arrow notation — pass this review to unlock the next lesson.',
  };
  const { $ } = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['demo'] }];
    if (url !== '/api/lesson') return null;
    const body = JSON.parse(init.body);
    if (body.answer) return [200, { ...LESSON_START, step: 1, reply: 'Good explanation.' }];
    return [200, gateLesson];
  });
  await settle();
  await $('#btn-next').click();
  await settle();

  expect($('#lesson-note').textContent).toBe(gateLesson.note);
  expect($('#lesson-note').classList.contains('lesson-note-gate')).toBe(true);
  expect($('#lesson-note').dataset.gateId).toBe('G1');

  $('#lesson-input').value = 'Arrows show electron movement.';
  await $('#btn-lesson-answer').click();
  await settle();

  expect($('#lesson-note').textContent).toBe('');
  expect($('#lesson-note').classList.contains('lesson-note-gate')).toBe(false);
  expect($('#lesson-note').dataset.gateId).toBeUndefined();
});

it('uses multi-line textarea composers with auto-resize and keeps Shift+Enter from submitting (#685)', async () => {
  const html = fs.readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
  expect(html).toMatch(/<textarea[^>]*id="lesson-input"[^>]*rows="1"/);
  expect(html).toMatch(/<textarea[^>]*id="chat-input"[^>]*rows="1"/);

  const { $, calls } = frontend((url) => url === '/api/lesson' ? [200, LESSON_START] : null);
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();

  const input = $('#lesson-input');
  input.scrollHeight = 96;
  input.value = 'Line one\nLine two';
  input.dispatch('input');
  expect(input.style.height).toBe('96px');

  // Shift+Enter inserts a newline instead of sending the answer.
  const preventDefault = vi.fn();
  await input.dispatch('keydown', { key: 'Enter', shiftKey: true, preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
  expect(calls.filter((c) => c.url === '/api/lesson')).toHaveLength(1);

  // Clearing the field resets height cleanly.
  input.value = '';
  input.dispatch('input');
  expect(input.style.height).toBe('');
});

it('elevates Next lesson to primary and passes completed lesson context & one-tap debrief chips to Tutor chat (#685)', async () => {
  const chatBodies = [];
  const { $, focused } = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['game-theory', 'physics'] }];
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.answer) return [200, { ...LESSON_START, done: true, reply: 'Nicely done.' }];
      return [200, { ...LESSON_START, teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } }];
    }
    if (url === '/api/chat') {
      chatBodies.push(JSON.parse(init.body));
      return [200, { reply: 'Glad it clicked! We can raise the difficulty next.' }];
    }
    return null;
  });
  await settle();
  $('#active-topic').value = 'game-theory';
  await $('#btn-next').click();
  await settle();

  $('#lesson-input').value = 'Players pick mutual best responses.';
  await $('#btn-lesson-answer').click();
  await settle();

  const celebration = $('#lesson-prompt').children.find((n) => n.className === 'lesson-celebration');
  const nextBtn = celebration.children.find((n) => n.textContent === 'Next lesson');
  const debriefBtn = celebration.children.find((n) => n.textContent === 'Check in with Tutor');
  expect(nextBtn.className).toBe('primary');

  // Switching the course picker clears global debrief state, but clicking the celebration's debrief button restores it.
  $('#active-topic').value = 'physics';
  $('#active-topic').dispatch('change');
  await settle();

  await debriefBtn.click();
  await settle();

  expect($('#chat-context').textContent).toContain('Just finished Game Theory');
  expect($('#chat-context').textContent).toContain('Dr. Elena Rostova');
  const chips = $('#chat-debrief-prompts').children;
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(false);
  expect(chips.length).toBe(3);

  // Unsent draft in #chat-input is preserved when tapping a debrief chip.
  $('#chat-input').value = 'My unsent question draft';
  chips[0].focus();
  await chips[0].click();
  await settle();

  expect(focused()).toBe($('#chat-input'));
  expect($('#chat-input').value).toBe('My unsent question draft');
  expect(chatBodies).toHaveLength(1);
  expect(chatBodies[0].message).toBe(chips[0].textContent);
  expect(chatBodies[0].history.at(-1).content).toContain('Just finished Game Theory');
  expect(chatBodies[0].history.at(-1).content).toContain('Dr. Elena Rostova');
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);

  // Reopening Check in with Tutor after a completed debrief does not re-show the starter chips.
  await debriefBtn.click();
  await settle();
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);
});

it('records Tutor debrief on final-course completion (nextTopics) and restores starter chips if a debrief send fails (#685)', async () => {
  let mode = '500';
  const chatBodies = [];
  const { $ } = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['game-theory'] }];
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.answer) return [200, { ...LESSON_START, done: true, nextTopics: [], reply: 'Course complete!' }];
      return [200, { ...LESSON_START, teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } }];
    }
    if (url === '/api/chat') {
      chatBodies.push(JSON.parse(init.body));
      if (mode === '500') return [500, { error: 'Temporary outage' }];
      if (mode === 'network') throw new Error('Network down');
      if (mode === '402') return [402, { connect: true, reason: 'chat_limit' }];
      return [200, { reply: 'Happy to review what is next.' }];
    }
    return null;
  });
  await settle();
  $('#active-topic').value = 'game-theory';
  await $('#btn-next').click();
  await settle();

  $('#lesson-input').value = 'Final course answer.';
  await $('#btn-lesson-answer').click();
  await settle();

  await $('#btn-ask').click();
  await settle();
  expect($('#chat-context').textContent).toContain('Just finished Game Theory');
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(false);

  // Failed debrief sends (5xx and network error) restore the starter chips so the learner can retry.
  await $('#chat-debrief-prompts').children[0].click();
  await settle();
  expect(chatBodies).toHaveLength(1);
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(false);

  mode = 'network';
  await $('#chat-debrief-prompts').children[0].click();
  await settle();
  expect(chatBodies).toHaveLength(2);
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(false);

  // 402 refusal also leaves debrief unsent (chips hide while chat is blocked, then reappear once access returns).
  mode = '402';
  $('#chat-input').value = 'Keep my draft';
  await $('#chat-debrief-prompts').children[0].click();
  await settle();
  expect(chatBodies).toHaveLength(3);
  expect($('#chat-input').value).toBe('Keep my draft');
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);

  // Restoring access via a saved provider key brings the starter chips back because the 402 send never succeeded.
  $('#key-input').value = 'sk-or-test';
  await $('#key-form').dispatch('submit');
  await settle();
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(false);

  // Succeeding hides the chips, and a later failed follow-up does not bring them back.
  mode = 'ok';
  await $('#chat-debrief-prompts').children[0].click();
  await settle();
  expect(chatBodies).toHaveLength(4);
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);

  mode = '500';
  $('#chat-input').value = 'Follow-up question';
  await $('#btn-send').click();
  await settle();
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);
});

it('does not record a late completed answer as global Tutor debrief after switching courses (#685)', async () => {
  const pendingAnswer = deferred();
  const { $ } = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['game-theory', 'physics'] }];
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.answer) return pendingAnswer.promise;
      return [200, { ...LESSON_START, teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } }];
    }
    return null;
  });
  await settle();
  $('#active-topic').value = 'game-theory';
  await $('#btn-next').click();
  await settle();

  $('#lesson-input').value = 'Mutual best responses.';
  const answering = $('#btn-lesson-answer').click();

  // Switch the picker to Physics before the in-flight Game Theory answer completes.
  $('#active-topic').value = 'physics';
  $('#active-topic').dispatch('change');
  await settle();

  pendingAnswer.resolve([200, { ...LESSON_START, done: true, reply: 'Nicely done.' }]);
  await answering;
  await settle();

  await $('#btn-ask').click();
  await settle();
  expect($('#chat-context').textContent).toBe('Physics');
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);
});

it('does not record an interrupted answer recovery as global Tutor debrief after switching courses (#685)', async () => {
  let rejectAnswer;
  const pendingAnswer = new Promise((_, reject) => { rejectAnswer = reject; });
  const { $ } = frontend((url, init) => {
    if (url === '/api/progress') return [200, { active_topics: ['game-theory', 'physics'] }];
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.recover) return [200, { ...LESSON_START, done: true, matched: true, recovery: 'finished', reply: 'Nicely done.' }];
      if (body.answer) return pendingAnswer;
      return [200, { ...LESSON_START, teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } }];
    }
    return null;
  });
  await settle();
  $('#active-topic').value = 'game-theory';
  await $('#btn-next').click();
  await settle();

  $('#lesson-input').value = 'Mutual best responses.';
  const answering = $('#btn-lesson-answer').click();

  // Switch the picker to Physics before the in-flight Game Theory answer drops.
  $('#active-topic').value = 'physics';
  $('#active-topic').dispatch('change');
  await settle();

  rejectAnswer(new Error('Network dropped'));
  await answering;
  await settle();

  await $('#btn-lesson-recover').click();
  await settle();

  await $('#btn-ask').click();
  await settle();
  expect($('#chat-context').textContent).toBe('Physics');
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(true);
});

it('shows approaching-limit char counters on lesson and chat composers and clears them on send (#687)', async () => {
  const html = fs.readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
  expect(html).toContain('Enter to send · Shift+Enter for new line');
  expect(html).toContain('id="lesson-char-count"');
  expect(html).toContain('id="chat-char-count"');

  const { $ } = frontend((url, init) => {
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.answer) return [200, { ...LESSON_START, step: 1, reply: 'Next question.' }];
      return [200, LESSON_START];
    }
    if (url === '/api/chat') return [200, { reply: 'Got it.' }];
    return null;
  });
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();

  const lessonInput = $('#lesson-input');
  const lessonCount = $('#lesson-char-count');
  lessonInput.value = 'a'.repeat(3199);
  lessonInput.dispatch('input');
  expect(lessonCount.classList.contains('hidden')).toBe(true);

  lessonInput.value = 'a'.repeat(3200);
  lessonInput.dispatch('input');
  expect(lessonCount.classList.contains('hidden')).toBe(false);
  expect(lessonCount.textContent).toBe('3,200 / 4,000');
  expect(lessonCount.classList.contains('is-over-limit')).toBe(false);

  lessonInput.value = 'a'.repeat(4001);
  lessonInput.dispatch('input');
  expect(lessonCount.textContent).toBe('4,001 / 4,000');
  expect(lessonCount.classList.contains('is-over-limit')).toBe(true);

  lessonInput.value = 'a'.repeat(3500);
  lessonInput.dispatch('input');
  await $('#btn-lesson-answer').click();
  await settle();
  expect(lessonCount.classList.contains('hidden')).toBe(true);
  expect(lessonCount.textContent).toBe('');

  // Chat composer mirrors the same threshold and clears after sending.
  await $('#btn-ask').click();
  await settle();
  const chatInput = $('#chat-input');
  const chatCount = $('#chat-char-count');
  chatInput.value = 'b'.repeat(3300);
  chatInput.dispatch('input');
  expect(chatCount.classList.contains('hidden')).toBe(false);
  expect(chatCount.textContent).toBe('3,300 / 4,000');

  await $('#btn-send').click();
  await settle();
  expect(chatCount.classList.contains('hidden')).toBe(true);
  expect(chatCount.textContent).toBe('');
});

it('displays earlier turn counts in #lesson-history-summary and resets them on a new lesson (#687)', async () => {
  const { $ } = frontend((url, init) => {
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.answer) return [200, { ...LESSON_START, step: 1, reply: 'Second question.' }];
      if (body.topicSlug === 'beta') return [200, { ...LESSON_START, lessonId: 'B1', reply: 'Beta Q1.' }];
      return [200, LESSON_START];
    }
    return null;
  });
  await settle();
  $('#active-topic').value = 'demo';
  await $('#btn-next').click();
  await settle();
  expect($('#lesson-history-summary').textContent).toBe('Earlier turns');

  $('#lesson-input').value = 'First answer.';
  await $('#btn-lesson-answer').click();
  await settle();
  expect($('#lesson-history-summary').textContent).toBe('Earlier turns (2)');

  $('#active-topic').value = 'beta';
  await $('#btn-next').click();
  await settle();
  expect($('#lesson-history-summary').textContent).toBe('Earlier turns');
});

it('renders Check in with Tutor on final-course completion even with empty nextTopics and attaches welcome card progress (#687)', async () => {
  const { $ } = frontend((url, init) => {
    if (url === '/api/user') return [200, { hasProfile: true, onboarded: true, welcome: WELCOME }];
    if (url === '/api/progress') return [200, { active_topics: ['game-theory'] }];
    if (url === '/api/lesson') {
      const body = JSON.parse(init.body);
      if (body.answer) return [200, { ...LESSON_START, done: true, nextTopics: [], reply: 'Course finished!' }];
      return [200, { ...LESSON_START, teacher: { name: 'Dr. Elena Rostova', role: 'Game Theory Teacher' } }];
    }
    return null;
  });
  await settle();

  // Welcome course cards expose progress percentages without adding child DOM nodes.
  const [first, second] = $('#welcome-courses').children;
  expect(first.dataset.progress).toBe('7');
  expect(second.dataset.progress).toBe('0');

  await first.children[1].click();
  await settle();
  $('#lesson-input').value = 'Final course answer.';
  await $('#btn-lesson-answer').click();
  await settle();

  const celebration = $('#lesson-prompt').children.find((n) => n.className === 'lesson-celebration');
  expect(celebration).toBeDefined();
  expect(celebration.children[0].textContent).toBe('Course complete.');
  const debriefBtn = celebration.children.find((n) => n.textContent === 'Check in with Tutor');
  expect(debriefBtn).toBeDefined();

  await debriefBtn.click();
  await settle();
  expect($('#view-chat').open).toBe(true);
  expect($('#chat-context').textContent).toContain('Just finished Game Theory');
  expect($('#chat-debrief-prompts').classList.contains('hidden')).toBe(false);
});

