import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { addCourseBrowser, browserSource, learnScripts, trackLearnerPanels } from './helpers/browser-scripts.js';

// Runs the landing page's real script against a DOM double built from index.html's
// ids (#153). `stored` seeds localStorage; null makes the browser refuse storage.
// `search` is the page's query string.
function browserPage(file, script, { respond, stored = {}, draft = new Map(), search = '' }) {
  const html = fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
  const source = fs.readFileSync(new URL(`../public/${script}`, import.meta.url), 'utf8');
  const created = [], htmlWrites = [], calls = [];
  const element = (tag, attrs = '') => {
    const listeners = {};
    const classes = new Set((attrs.match(/\bclass="([^"]*)"/)?.[1] ?? '').split(' '));
    return {
      tagName: tag.toUpperCase(),
      className: attrs.match(/\bclass="([^"]*)"/)?.[1] ?? '',
      href: (attrs.match(/\bhref="([^"]*)"/)?.[1] ?? '').replaceAll('&amp;', '&'),
      hidden: /(^|\s)hidden(\s|=|$)/.test(attrs),
      id: attrs.match(/\bid="([^"]+)"/)?.[1],
      value: '', textContent: '', children: [], attributes: {},
      validity: { valid: true }, validationMessage: '',
      dataset: {}, style: {},
      classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name), contains: (name) => classes.has(name), toggle() {} },
      set innerHTML(value) { htmlWrites.push(value); },
      addEventListener(name, fn) { listeners[name] = fn; },
      dispatch(name, event) { return listeners[name]?.(event); },
      click() { return this.dispatch('click'); },
      after() {},
      append(...nodes) { this.children.push(...nodes); },
      appendChild(node) { this.append(node); },
      replaceChildren(...nodes) { this.children = nodes; },
      matches() { return false; },
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; },
      focus() {},
      remove() {},
    };
  };
  const nodes = new Map([...html.matchAll(/<(\w+)([^>]*\bid="([^"]+)"[^>]*)>/g)].map(([, tag, attrs, id]) => [`#${id}`, element(tag, attrs)]));
  const storage = stored && new Map(Object.entries(stored));
  const context = vm.createContext({
    document: {
      querySelector: (s) => nodes.get(s) ?? null,
      querySelectorAll: (selector) => selector === '.catalog-card > a'
        ? created.filter((node) => node.className === 'catalog-card')
          .flatMap(({ children }) => children.filter(({ tagName }) => tagName === 'A'))
        : [],
      createElement: (tag) => { const node = element(tag); created.push(node); return node; },
    },
    fetch: async (url, init = {}) => {
      calls.push({ url, init });
      return respond(url, init);
    },
    location: { search, pathname: file === 'index.html' ? '/' : `/${file}`, hash: '', assign: vi.fn(), replace: vi.fn() },
    history: { replaceState: vi.fn() },
    Response, URLSearchParams, console, setTimeout, clearTimeout,
    ResizeObserver: class { observe() {} },
  });
  for (const [area, values] of [['localStorage', storage], ['sessionStorage', draft]]) {
    if (values) context[area] = { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: (k) => values.delete(k) };
    else Object.defineProperty(context, area, { get() { throw new Error('SecurityError: storage is disabled'); } });
  }
  context.window = context;
  if (file === 'index.html') addCourseBrowser(context);
  if (file === 'learn.html') {
    trackLearnerPanels((id) => nodes.get(id));
    learnScripts(html, context);
  }
  vm.runInContext(browserSource(source), context);
  return { $: (s) => nodes.get(s), calls, created, htmlWrites, storage, context, html };
}
function landing(respond, stored = {}, search = '', { user = null, catalog = [], draft = new Map() } = {}) {
  return browserPage('index.html', 'welcome.js', {
    stored, search, draft,
    respond: (url, init) => url === '/api/demo' ? respond(init) : Response.json(url === '/api/catalog' ? catalog : { user }),
  });
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(setImmediate); };
async function answer(page, text) {
  page.$('#demo-answer').value = text;
  await page.$('#demo-form').dispatch('submit', { preventDefault() {} });
  await settle();
}
const bubbles = (page) => page.$('#demo-thread').children.map((n) => (n.children.length ? n.children.at(-1).textContent : n.textContent));

it('introduces OpenTutor above the live Game Theory demo without redundant hero CTAs (#355, #680, #689)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const introIdx = html.indexOf('id="demo-intro" class="hero-lead-in"');
  const demoIdx = html.indexOf('id="demo" class="lesson-preview"');
  expect(introIdx).toBeGreaterThan(-1);
  expect(demoIdx).toBeGreaterThan(introIdx);
  expect(html).toContain('class="lead-in-greeting"');
  expect(html).toContain('class="lead-in-body"');
  expect(html).not.toContain('class="hero-description"');
  expect(html).not.toContain('<div class="actions">');
  expect(html).not.toContain('id="hero-signup"');
});

it('shows the exact guest exchange after signup once, with no additional model call (#355, #555)', async () => {
  const draft = new Map();
  const guestAnswer = '<b>Take turns</b>';
  const reply = '<img src=x>What would make that work?';
  const followUpAnswer = 'Post the rota on the gate';
  const followUpReply = 'Visibility creates accountability — mechanism design in action.';
  let demoTurn = 0;
  const home = landing(() => Response.json({ reply: ++demoTurn === 1 ? reply : followUpReply }), {}, '', { draft });
  await answer(home, guestAnswer);
  await answer(home, followUpAnswer);

  const signup = browserPage('login.html', 'login.js', {
    draft, search: new URL(home.$('#demo-signup').href, 'http://localhost').search,
    respond: (_url, init) => Response.json(init.method === 'POST' ? { ok: true } : { available: true, user: null }),
  });
  await settle();
  await signup.$('#account-form').dispatch('submit', { preventDefault() {} });
  const [next] = signup.context.location.replace.mock.calls[0]; // #193
  const search = new URL(next, 'http://localhost').search;
  const signupPost = signup.calls.find(({ init }) => init.method === 'POST');
  expect(JSON.parse(signupPost.init.body)).toEqual({ action: 'signup', credential: '', email: '', name: '', password: '' });

  let active = [];
  const respond = (url) => Response.json({
    '/api/account': { user: { id: 'acct-fixture' } },
    '/api/catalog': [{ slug: 'game-theory' }],
    '/api/progress': { active_topics: active },
    '/api/topic-build': [],
    '/api/user': { hasProfile: false },
    '/api/add-topic': { status: 'existing' },
    '/api/lesson': { done: true, message: 'Lesson complete' },
  }[url] ?? {});
  const learn = browserPage('learn.html', 'app.js', {
    draft, search,
    respond(url) {
      if (url === '/api/add-topic') active = ['game-theory'];
      return respond(url);
    },
  });
  await settle();
  expect([learn.$('#demo-recap-answer')?.textContent, learn.$('#demo-recap-reply')?.textContent]).toEqual([guestAnswer, reply]);
  expect(learn.$('#demo-recap-followup').hidden).toBe(false);
  expect([learn.$('#demo-recap-followup-answer')?.textContent, learn.$('#demo-recap-followup-reply')?.textContent]).toEqual([followUpAnswer, followUpReply]);
  expect(learn.$('#demo-recap').hidden).toBe(false);
  expect(learn.$('#onboarding-overlay').classList.contains('hidden')).toBe(true);
  expect(learn.htmlWrites.join('')).not.toContain(reply);
  expect(learn.calls.filter(({ url, init }) => init.method === 'POST' || url.includes('greeting'))).toEqual([]);
  expect(next).toBe('/learn.html?topic=game-theory&demo=1');
  expect(draft.size).toBe(0);

  await learn.$('#btn-demo-continue').click();
  expect(learn.$('#demo-recap').hidden).toBe(true);
  const lessons = learn.calls.filter(({ url }) => url === '/api/lesson');
  expect(lessons.map(({ init }) => JSON.parse(init.body))).toEqual([{ topicSlug: 'game-theory' }]);

  const reload = browserPage('learn.html', 'app.js', { draft, search: '', respond });
  await settle();
  expect(reload.$('#demo-recap').hidden).toBe(true);
});

it.each([
  ['logout', '#btn-signout', '/'],
  ['delete', '#btn-delete-account', '/?deleted=1'],
])('keeps an unconsumed guest exchange out of the next account after %s (#355)', async (action, button, destination) => {
  const draft = new Map();
  const guestAnswer = 'A guest answer for this tab';
  const home = landing(() => Response.json({ reply: 'What would make that work?' }), {}, '', { draft });
  await answer(home, guestAnswer);
  expect(draft.size).toBe(1);

  const learn = (id, search = '') => browserPage('learn.html', 'app.js', {
    draft, search,
    respond: (url, init) => Response.json(url === '/api/account' && !init.method ? { user: { id } } : {}),
  });
  const first = learn('acct-first'); // Ordinary signup reaches learn without the demo flag.
  await settle();
  expect(first.$('#demo-recap').hidden).toBe(true);
  await first.$(button).click();
  if (action === 'delete') {
    first.$('#delete-account-text').value = 'DELETE';
    await first.$('#delete-account-form').dispatch('submit', { preventDefault() {} });
  }
  const request = first.calls.find(({ url, init }) => url === '/api/account' && init.method === 'POST');
  expect(JSON.parse(request.init.body).action).toBe(action);
  expect(first.context.location.assign).toHaveBeenCalledWith(destination);

  const next = learn('acct-second', '?topic=game-theory&demo=1');
  await settle();
  expect(next.$('#demo-recap-answer').textContent).toBe('');
  expect(next.$('#demo-recap').hidden).toBe(true);
  expect(draft.size).toBe(0);
});

it('swaps the sample for a form, sends the answer, allows one follow-up answer, then offers signup (#555)', async () => {
  const reply1 = '<img src=x onerror=alert(1)>What would make them trust each other?';
  const reply2 = 'Putting the rota on the gate makes skipping visible — classic mechanism design.';
  let turn = 0;
  const page = landing(() => Response.json(++turn === 1 ? { reply: reply1, final: false } : { reply: reply2, final: true }));
  await settle();
  expect(page.$('#demo-sample').hidden).toBe(true);
  expect(page.$('#demo-form').hidden).toBe(false);
  expect(page.$('#demo-chips').hidden).toBe(false);
  expect(page.$('#demo-next').hidden).toBe(true);

  await answer(page, '  What if they took turns?  ');
  const sent = page.calls.filter((c) => c.url === '/api/demo');
  expect(sent).toHaveLength(1);
  expect(sent[0].init.method).toBe('POST');
  expect(JSON.parse(sent[0].init.body)).toEqual({ answer: 'What if they took turns?' });

  expect(bubbles(page)).toEqual(['What if they took turns?', reply1]);
  expect(page.htmlWrites).toEqual([]);
  expect(page.created.some((n) => n.tagName === 'IMG')).toBe(false);

  // Follow-up reply asks a question, so the form stays open for one more answer.
  expect(page.$('#demo-form').hidden).toBe(false);
  expect(page.$('#demo-chips').hidden).toBe(true);
  expect(page.$('#demo-next').hidden).toBe(false);
  expect(page.$('#demo-signup').href).toBe('/login.html?mode=signup&topic=game-theory&demo=1');
  expect(page.$('#demo-signup').textContent).toBe('Save my progress and continue');
  expect(page.storage.get('opentutor-demo-used')).toBeTruthy();

  await answer(page, 'Post the rota on the gate.');
  const sent2 = page.calls.filter((c) => c.url === '/api/demo');
  expect(sent2).toHaveLength(2);
  expect(JSON.parse(sent2[1].init.body)).toEqual({
    answer: 'Post the rota on the gate.',
    history: [
      { role: 'user', content: 'What if they took turns?' },
      { role: 'assistant', content: reply1 },
    ],
  });
  expect(bubbles(page)).toEqual(['What if they took turns?', reply1, 'Post the rota on the gate.', reply2]);
  expect(page.$('#demo-form').hidden).toBe(true);
  expect(page.$('#demo-sample').hidden).toBe(true);
  expect(page.$('#demo-next').hidden).toBe(false);
});

it('reveals the recorded example cleanly if the follow-up turn is unavailable (#555)', async () => {
  let turn = 0;
  const page = landing(() => (++turn === 1
    ? Response.json({ reply: 'What would keep them from skipping?' })
    : Response.json({ error: 'Busy.', signup: true }, { status: 429 })));
  await settle();
  await answer(page, 'Take turns');
  expect(page.$('#demo-form').hidden).toBe(false);
  expect(page.$('#demo-sample').hidden).toBe(true);

  await answer(page, 'Check each week');
  expect(bubbles(page)[3]).toMatch(/^The live demo is at its limit right now/);
  expect(page.$('#demo-form').hidden).toBe(true);
  expect(page.$('#demo-sample').hidden).toBe(false);
  expect(page.$('#demo-next').hidden).toBe(false);
});

it('shows the call to action instead of the form once this browser has had its reply', async () => {
  const page = landing(() => { throw new Error('the demo must not be called'); }, { 'opentutor-demo-used': '1' });
  await settle();
  expect(page.$('#demo-form').hidden).toBe(true);
  expect(page.$('#demo-chips').hidden).toBe(true);
  expect(page.$('#demo-sample').hidden).toBe(true);
  expect(page.$('#demo-next').hidden).toBe(false);
  expect(page.$('#demo-signup').textContent).toBe('Start Game Theory');
  expect(page.$('#demo-signup').href).toBe('/login.html?mode=signup&topic=game-theory');
  expect(page.calls.some((c) => c.url === '/api/demo')).toBe(false);
});

it('restores the saved demo exchange after a refresh and preserves signup handoff (#554)', async () => {
  const draft = new Map();
  const stored = {};
  const guestAnswer = 'Take turns watering each week';
  const reply = 'What makes you trust your neighbour will take their turn?';
  const first = landing(() => Response.json({ reply }), stored, '', { draft });
  await answer(first, guestAnswer);
  expect(draft.size).toBe(1);

  // Refreshing the landing page in the same tab keeps the conversation visible as plain text
  // and keeps the follow-up box open when the tutor's first reply asked a question (#554, #555).
  const refreshed = landing(() => { throw new Error('the demo must not be called'); }, stored, '', { draft });
  await settle();
  expect(bubbles(refreshed)).toEqual([guestAnswer, reply]);
  expect(refreshed.htmlWrites).toEqual([]);
  expect(refreshed.$('#demo-form').hidden).toBe(false);
  expect(refreshed.$('#demo-next').hidden).toBe(false);
  expect(refreshed.$('#demo-signup').textContent).toBe('Save my progress and continue');
  expect(refreshed.$('#demo-signup').href).toBe('/login.html?mode=signup&topic=game-theory&demo=1');
});

it('shows a labelled recorded example, with signup second, when the demo is at its cap, fails, or cannot be reached (#463)', async () => {
  for (const [respond, note] of [
    [() => Response.json({ error: 'Busy.', signup: true }, { status: 429 }), /^The live demo is at its limit right now/],
    [() => Response.json({ error: 'openrouter: HTTP 402' }, { status: 503 }), /^Tutor could not reply just now/],
    [() => Promise.reject(new TypeError('Failed to fetch')), /^Tutor could not reply just now/],
  ]) {
    const page = landing(respond);
    await settle();
    await answer(page, 'Take turns');
    expect(bubbles(page)[1]).toMatch(note);
    expect(bubbles(page)[1]).not.toMatch(/Create a free account/);
    // The example is revealed, and its markup says it is recorded, not live.
    expect(page.$('#demo-sample').hidden).toBe(false);
    expect(page.$('#demo-form').hidden).toBe(true);
    expect(page.$('#demo-next').hidden).toBe(false);
    expect(page.storage.has('opentutor-demo-used')).toBe(false);
  }
});

it('labels the static example as recorded and not live (#463)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const sample = html.match(/<div id="demo-sample">([\s\S]*?)<div id="demo-thread"/)[1];
  expect(sample).toMatch(/Example exchange/i);
  expect(sample).toMatch(/not a live reply/i);
});

it('does not reveal the example when a live reply arrives (#463)', async () => {
  const page = landing(() => Response.json({ reply: 'Why turns?' }));
  await settle();
  await answer(page, 'Take turns');
  expect(page.$('#demo-sample').hidden).toBe(true);
});

it('still runs when the browser refuses storage', async () => {
  const page = landing(() => Response.json({ reply: 'Why turns?' }), null, '', { draft: null });
  await settle();
  expect(page.$('#demo-form').hidden).toBe(false);
  await answer(page, 'Take turns');
  expect(bubbles(page)).toEqual(['Take turns', 'Why turns?']);
  expect(page.$('#demo-next').hidden).toBe(false);
  expect(page.$('#demo-signup').textContent).not.toBe('Save my progress and continue');
});

// #160: where a student lands after deleting their account. Checked before any request
// settles and with storage refused: the notice needs nothing but the address.
it.each([
  ['?deleted=1', '/'],
  ['?deleted=1&ref=mail', '/?ref=mail'],
])('confirms the deletion for %s, then drops the flag so a reload does not repeat it', (search, left) => {
  const page = landing(() => Response.json({}), null, search);
  expect(page.$('#deleted-notice').textContent).toBe('Your account and learning data have been deleted.');
  expect(page.html).toMatch(/<p id="deleted-notice"[^>]*\brole="status"/);
  expect(page.context.history.replaceState).toHaveBeenCalledWith(null, '', left);
});

it.each([[''], ['?deleted=0'], ['?deleted=yes']])('says nothing about a deletion for %j', (search) => {
  const page = landing(() => Response.json({}), {}, search);
  expect(page.$('#deleted-notice').textContent).toBe('');
  expect(page.context.history.replaceState).not.toHaveBeenCalled();
});

// Codex on #176: a signed-in visitor is sent to their lessons, never to a signup form.
it('points every account call to action at the learning app once the visitor is signed in', async () => {
  const catalog = [{ slug: 'game-theory', topic: 'Game theory', total: 29, preview: ['What is a game?'] }];
  const page = landing(() => Response.json({}), {}, '', { user: { id: 'acct-1' }, catalog });
  await settle();
  expect(page.$('#account-link').href, '#account-link').toBe('/learn.html');
  expect(page.$('#account-link').textContent, '#account-link').toBe('Continue learning');
  expect(page.$('#demo-signup').href).toBe('/learn.html?topic=game-theory&demo=1');
  const start = page.created.filter((n) => n.textContent === 'Start this topic').at(-1);
  expect(start.href).toBe('/learn.html?topic=game-theory');
});

// #251: each catalog card says how hard the topic is and what to know first.
it('shows a catalog card\'s level and prerequisites, as text', async () => {
  const catalog = [{ slug: 'knots', topic: 'Knots', total: 5, level: 'beginner', prerequisites: ['<b>curiosity</b>', 'string'], preview: ['Loops'] }];
  const page = landing(() => Response.json({}), {}, '', { catalog });
  await settle();
  const texts = page.created.map((n) => n.textContent);
  expect(texts).toContain('Beginner');
  expect(texts).toContain('Before you start: <b>curiosity</b>, string. Rusty on any of these? Ask the tutor as you go.');
  expect(page.htmlWrites.join('')).not.toContain('curiosity'); // textContent, never HTML
});

it('leaves out the level and prerequisites a card does not have', async () => {
  const catalog = [{ slug: 'knots', topic: 'Knots', total: 5, level: null, prerequisites: [], preview: ['Loops'] }];
  const page = landing(() => Response.json({}), {}, '', { catalog });
  await settle();
  const texts = page.created.map((n) => n.textContent);
  expect(texts.some((t) => /Before you start|null/.test(t))).toBe(false);
});

// #303: the two classes app.js adds for the star's motions; style.css does the rest.
it('marks the lesson as thinking until the moment changes (#303)', async () => {
  const page = browserPage('learn.html', 'app.js', { respond: () => Response.json({}) });
  await settle();
  const toggle = vi.fn();
  page.$('#lesson-stage').classList.toggle = toggle;
  page.context.companion('thinking');
  page.context.companion('chat-thinking', 'chat'); // the chat's own moment leaves the lesson alone
  page.context.companion('right');
  page.context.companion(null);
  expect(toggle.mock.calls).toEqual([['is-thinking', true], ['is-thinking', false], ['is-thinking', false]]);
});

it('marks a new chat reply until its star has twinkled (#303)', async () => {
  const page = browserPage('learn.html', 'app.js', {
    respond: (url) => Response.json(url === '/api/chat' ? { reply: 'Hello' } : {}),
  });
  await settle();
  page.$('#chat-input').value = 'hi';
  page.$('#btn-send').disabled = false;
  await page.$('#btn-send').click();
  await settle();
  const messages = page.$('#chat-messages').children;
  const reply = messages.at(-1);
  expect(reply.className).toBe('chat-msg assistant');
  expect(reply.classList.contains('is-new')).toBe(true);
  // The student's message and the typing placeholder are not replies.
  expect(page.created.filter((n) => n.classList.contains('is-new'))).toEqual([reply]);
  reply.dispatch('animationend'); // or reopening the tab would play it again
  expect(reply.classList.contains('is-new')).toBe(false);
});

it('features full beginner courses and finds descriptions, concepts, and alternate terms (#471)', async () => {
  const math = { id: 'math', name: 'Math & logic', description: 'Numbers and reasoning.' };
  const catalog = [
    { slug: 'advanced', topic: 'Advanced topic', level: 'advanced', total: 12, preview: [] },
    { slug: 'mars-terraforming', topic: 'Terraforming Mars', level: 'intermediate', total: 12,
      preview: [], description: 'Work with playful puzzles.', concepts: ['prime numbers'], aliases: ['fermi estimate'], category: math },
    { slug: 'color', topic: 'Color theory', level: 'beginner', total: 20, preview: [] },
    { slug: 'short', topic: 'Short course', level: 'beginner', total: 5, starter: true, preview: [] },
  ];
  const page = landing(() => Response.json({}), {}, '', { catalog });
  await settle();
  expect(page.$('#catalog-first').children.map((card) => card.children[0].children[0].textContent)).toEqual(['Color theory']);
  expect(page.created.map((node) => node.textContent)).toContain('Starter course');
  for (const term of ['playful puzzles', 'prime numbers', 'fermi']) {
    page.$('#catalog-search').value = term;
    page.$('#catalog-search').dispatch('input');
    expect(page.$('#catalog-list').children.map((card) => card.children[0].children[0].textContent)).toEqual(['Terraforming Mars']);
  }
  page.$('#catalog-search').value = 'zzzz';
  page.$('#catalog-search').dispatch('input');
  expect(page.$('#catalog-status').textContent).toMatch(/No courses match.*Try/);

  page.$('#catalog-surprise').click();
  expect(page.$('#catalog-search').value).toBe('');
  expect(page.$('#catalog-status').textContent).toMatch(/4 of 4 courses/);
});

it('preserves demo handoff for non-game-theory topics and hides recap when another lesson starts (#588)', async () => {
  const draft = new Map([[
    'opentutor-demo-exchange',
    JSON.stringify({
      topic: 'bread-chemistry',
      catalogSlug: 'bread-chemistry',
      courseLabel: 'Bread Chemistry',
      answer: 'More sour flavor overnight',
      reply: 'What happens to yeast activity in the cold?',
      turns: [{ answer: 'More sour flavor overnight', reply: 'What happens to yeast activity in the cold?' }],
    }),
  ]]);
  const signup = browserPage('login.html', 'login.js', {
    draft, search: '?mode=signup&topic=bread-chemistry&demo=1',
    respond: (_url, init) => Response.json(init.method === 'POST' ? { ok: true } : { available: true, user: null }),
  });
  await settle();
  await signup.$('#account-form').dispatch('submit', { preventDefault() {} });
  const [next] = signup.context.location.replace.mock.calls[0];
  expect(next).toBe('/learn.html?topic=bread-chemistry&demo=1');

  const learn = browserPage('learn.html', 'app.js', {
    draft, search: new URL(next, 'http://localhost').search,
    respond: (url) => Response.json({
      '/api/account': { user: { id: 'acct-fixture' } },
      '/api/catalog': [{ slug: 'bread-chemistry' }],
      '/api/progress': { active_topics: ['bread-chemistry'] },
      '/api/topic-build': [],
      '/api/user': { hasProfile: true },
      '/api/lesson': { done: true, message: 'Lesson complete' },
    }[url] ?? {}),
  });
  await settle();
  expect(learn.$('#demo-recap').hidden).toBe(false);
  expect(learn.$('#demo-recap-title').textContent).toBe('Your Bread Chemistry demo');
  expect(learn.$('#btn-demo-continue').textContent).toBe('Continue with Bread Chemistry');

  // Starting any lesson (e.g. from sidebar or Next Lesson) hides the recap banner.
  learn.$('#active-topic').value = 'bread-chemistry';
  await learn.$('#btn-next').click();
  await settle();
  expect(learn.$('#demo-recap').hidden).toBe(true);
});

it('keeps remaining demo turns open across tabs and locks New topic after 6 turns (#588)', async () => {
  const today = new Date().toISOString().slice(0, 10);
  // Returning visitor after 1 turn still gets the form.
  const returning = landing(
    () => Response.json({ reply: 'What would keep them honest?' }),
    { 'opentutor-demo-used': JSON.stringify({ day: today, count: 1 }) },
  );
  await settle();
  expect(returning.$('#demo-form').hidden).toBe(false);
  expect(returning.$('#demo-reset').hidden).toBe(false);

  // Visitor who finished all 60 turns is locked cleanly with #demo-reset hidden.
  const exhausted = landing(
    () => { throw new Error('must not call /api/demo'); },
    { 'opentutor-demo-used': JSON.stringify({ day: today, count: 60 }) },
  );
  await settle();
  expect(exhausted.$('#demo-form').hidden).toBe(true);
  expect(exhausted.$('#demo-reset').hidden).toBe(true);
  exhausted.$('#demo-reset').click();
  expect(exhausted.$('#demo-form').hidden).toBe(true);
  expect(exhausted.calls.some((c) => c.url === '/api/demo')).toBe(false);
});

it('keeps an exhausted demo closed after a reload, even when the last reply asked a question (#632)', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const asking = 'So of those 11 positives, how many do you think are real?';
  const draft = new Map([['opentutor-demo-exchange', JSON.stringify({
    topic: 'bayesian', catalogSlug: 'bayesian-thinking', courseLabel: 'Bayesian Thinking',
    turns: [{ answer: 'About 90%', reply: 'Interesting. Why?' }, { answer: 'The test is good', reply: asking }],
    answer: 'About 90%', reply: 'Interesting. Why?', followUpAnswer: 'The test is good', followUpReply: asking,
  })]]);
  const page = landing(() => { throw new Error('must not call /api/demo'); },
    { 'opentutor-demo-used': JSON.stringify({ day: today, count: 60 }) }, '', { draft });
  await settle();
  expect(bubbles(page).at(-1)).toBe(asking);
  expect(page.$('#demo-form').hidden).toBe(true);
  expect(page.$('#demo-next').hidden).toBe(false);
  expect(page.$('#demo-reset').hidden).toBe(true);
  expect(page.$('#demo-signup').textContent).toBe('Save my progress and continue');
});

it('keeps intro chat open after declarative replies, renders 14 random course pills, and updates the witty intro per card (#695)', async () => {
  let remaining = 60;
  const page = landing(() => Response.json({
    reply: 'Good eye — notice how both neighbours benefit only if defection stays visible.',
    final: false,
    limit: 60,
    remaining: --remaining,
  }));
  await settle();

  // 14 random topic pills + 1 shuffle control render below the intro chat.
  const pills = page.$('#demo-topic-pills').children;
  expect(pills).toHaveLength(15);
  expect(pills[0].dataset.demoTopic).toBe('game-theory');
  expect(pills.at(-1).textContent).toContain('More topics');
  const firstIntro = page.$('#demo-intro-text').textContent;
  expect(firstIntro).toContain('stalemate');

  // Switching to another rendered topic pill updates the tutor intro to match that card.
  const otherPill = pills[1];
  otherPill.click();
  expect(page.$('#demo-intro-text').textContent).not.toBe(firstIntro);

  // Even when a tutor reply has no question mark, the input stays open for multi-round chat.
  await answer(page, 'My first thought');
  expect(page.$('#demo-form').hidden).toBe(false);
  await answer(page, 'My second thought');
  expect(page.$('#demo-form').hidden).toBe(false);
  expect(page.calls.filter((c) => c.url === '/api/demo')).toHaveLength(2);
});

it('marks the final reply and a capped follow-up closed so a reload keeps the form hidden (#632)', async () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const respond of [
    () => Response.json({ reply: 'Well reasoned? Most positives are false alarms.', final: true }),
    () => Response.json({ error: 'Busy.', signup: true }, { status: 429 }),
  ]) {
    const draft = new Map(), stored = { 'opentutor-demo-used': JSON.stringify({ day: today, count: 1 }) };
    let turn = 0;
    const page = landing((init) => (++turn === 1 ? Response.json({ reply: 'What would you try?' }) : respond(init)), stored, '', { draft });
    await settle();
    await answer(page, 'Take turns');
    expect(page.$('#demo-form').hidden).toBe(false);
    await answer(page, 'Post a rota');
    expect(page.$('#demo-form').hidden).toBe(true);
    expect(JSON.parse(draft.get('opentutor-demo-exchange')).closed).toBe(true);

    // Storage still has turns left by this browser's count, but the thread is closed.
    const reloaded = landing(() => { throw new Error('must not call /api/demo'); }, stored, '', { draft });
    await settle();
    expect(reloaded.$('#demo-form').hidden).toBe(true);
    expect(reloaded.$('#demo-next').hidden).toBe(false);
  }
});

// #639: the allowance comes from the server, not a number fixed in the page.
it('keeps a thread going past six turns while the server says replies remain, sending only the recent history (#639)', async () => {
  const draft = new Map();
  let remaining = 100;
  const page = landing(() => Response.json({ reply: `Question ${101 - remaining}?`, final: false, limit: 100, remaining: --remaining }), {}, '', { draft });
  await settle();
  for (let i = 1; i <= 10; i++) {
    await answer(page, `Answer ${i}`);
    expect(page.$('#demo-form').hidden).toBe(false);
  }
  expect(JSON.parse(page.storage.get('opentutor-demo-used'))).toMatchObject({ count: 10, limit: 100 });
  expect(page.$('#demo-reset').hidden).toBe(false);
  const sent = page.calls.filter((c) => c.url === '/api/demo').map((c) => JSON.parse(c.init.body));
  expect(sent.at(-1).history).toHaveLength(16);
  expect(sent.at(-1).history[0]).toEqual({ role: 'user', content: 'Answer 2' });
  expect(sent.at(-1).history.at(-1)).toEqual({ role: 'assistant', content: 'Question 9?' });

  // A reload keeps the thread open: ten of a hundred replies is not the old limit of six.
  const reloaded = landing(() => Response.json({ reply: 'Still going?', limit: 100, remaining: 89 }), Object.fromEntries(page.storage), '', { draft });
  await settle();
  expect(reloaded.$('#demo-form').hidden).toBe(false);
  expect(reloaded.$('#demo-reset').hidden).toBe(false);
});

it('closes on the server\'s last reply and its cap, quotes the server\'s limits, and stays closed after a reload (#639, #632)', async () => {
  const today = new Date().toISOString().slice(0, 10);
  // The visitor's last reply, by the server's count, closes the demo even mid-thread.
  const draft = new Map(), stored = { 'opentutor-demo-used': JSON.stringify({ day: today, count: 98, limit: 100 }) };
  let turn = 0;
  const page = landing(() => Response.json(++turn === 1
    ? { reply: 'What would you try?', limit: 100, remaining: 1 }
    : { reply: 'Nicely reasoned, the rota makes effort visible.', final: true, limit: 100, remaining: 0 }), stored, '', { draft });
  await settle();
  await answer(page, 'Take turns');
  expect(page.$('#demo-form').hidden).toBe(false);
  await answer(page, 'Post a rota');
  expect(page.$('#demo-form').hidden).toBe(true);
  expect(page.$('#demo-reset').hidden).toBe(true);
  expect(JSON.parse(page.storage.get('opentutor-demo-used'))).toEqual({ day: today, count: 100, limit: 100 });
  const reloaded = landing(() => { throw new Error('must not call /api/demo'); }, Object.fromEntries(page.storage), '', { draft: new Map() });
  await settle();
  expect(reloaded.$('#demo-form').hidden).toBe(true);
  expect(reloaded.$('#demo-reset').hidden).toBe(true);

  // The visitor's cap: the copy uses the server's numbers, and a reload stays closed.
  const capped = landing(() => Response.json({ error: 'Busy.', signup: true, limit: 100, perDay: 5000, remaining: 0 }, { status: 429 }));
  await settle();
  await answer(capped, 'Take turns');
  expect(bubbles(capped)[1]).toBe('The live demo is at its limit right now (100 replies per visitor, 5000 a day).');
  expect(JSON.parse(capped.storage.get('opentutor-demo-used'))).toMatchObject({ count: 100, limit: 100 });
  const after = landing(() => { throw new Error('must not call /api/demo'); }, Object.fromEntries(capped.storage));
  await settle();
  expect(after.$('#demo-form').hidden).toBe(true);
  expect(after.$('#demo-next').hidden).toBe(false);

  // A full day is not the visitor's own cap: the copy says so, and nothing is recorded.
  const busy = landing(() => Response.json({ error: 'Busy.', signup: true, limit: 6, perDay: 300 }, { status: 429 }));
  await settle();
  await answer(busy, 'Take turns');
  expect(bubbles(busy)[1]).toBe('The live demo is at its limit right now (6 replies per visitor, 300 a day).');
  expect(busy.storage.has('opentutor-demo-used')).toBe(false);
});

it('serves summary_large_image OpenGraph metadata with og-preview.png and updated course copy (#595)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  expect(html).toContain('content="summary_large_image"');
  expect(html).toContain('content="https://opentutor-gg.vercel.app/og-preview.png"');
  expect(html).toContain('property="og:image:width" content="1200"');
  expect(html).toContain('property="og:image:height" content="630"');
  expect(html).not.toContain('293 ready-made topics');
  expect(fs.existsSync(new URL('../public/og-preview.png', import.meta.url))).toBe(true);
});

it('shows a topic-matched recorded example exchange on 429 for non-game-theory topics (#594)', async () => {
  const draft = new Map([[
    'opentutor-demo-exchange',
    JSON.stringify({
      topic: 'bread-chemistry',
      catalogSlug: 'bread-chemistry',
      courseLabel: 'Bread Chemistry',
      answer: 'More sour flavor overnight',
      reply: 'What happens to yeast in the cold?',
      turns: [{ answer: 'More sour flavor overnight', reply: 'What happens to yeast in the cold?' }],
    }),
  ]]);
  const page = landing(
    () => Response.json({ error: 'Busy.', signup: true }, { status: 429 }),
    {},
    '',
    { draft },
  );
  await settle();
  await answer(page, 'Yeast slows down');
  expect(page.$('#demo-sample').hidden).toBe(false);
  expect(page.$('#demo-sample-answer').textContent).toContain('More sour flavor overnight');
  expect(page.$('#demo-sample-reply').textContent).toContain('lactic acid bacteria');
});

it('shows the Learn anywhere surfaces strip on login.html with agent commands and Telegram guide (#593)', () => {
  const landingHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const loginHtml = fs.readFileSync(new URL('../public/login.html', import.meta.url), 'utf8');
  const loginJs = fs.readFileSync(new URL('../public/login.js', import.meta.url), 'utf8');
  expect(landingHtml).not.toContain('id="surfaces"');
  expect(loginHtml).toContain('id="surfaces"');
  expect(loginHtml).toContain('npx skills add LEARNableLabs/opentutor -a claude-code');
  expect(loginHtml).toContain('id="copy-skill-cmd"');
  expect(loginHtml).toContain('Telegram setup guide');
  for (const flag of ['-a claude-code', '-a codex', '-a antigravity', '-a openclaw']) {
    expect(loginJs).toContain(flag);
  }
});
