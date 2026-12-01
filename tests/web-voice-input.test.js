import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { browserSource, learnScripts } from './helpers/browser-scripts.js';

// #25: the real frontend against a DOM double, with a speech recognizer the test speaks through.
function frontend({ speech = 'webkitSpeechRecognition', secure = true, startThrows = false } = {}) {
  const html = fs.readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
  const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const element = (classes = '') => {
    const names = new Set(classes.split(' '));
    const listeners = new Map();
    const attributes = new Map();
    return {
      value: '', textContent: '', innerHTML: '', disabled: false, readOnly: false, dataset: {}, style: {}, children: [],
      classList: { add: (v) => names.add(v), remove: (v) => names.delete(v), contains: (v) => names.has(v), toggle: (v, force) => (force ? names.add(v) : names.delete(v)) },
      addEventListener: (name, fn) => listeners.set(name, [...(listeners.get(name) || []), fn]),
      setAttribute: (name, value) => attributes.set(name, value),
      getAttribute: (name) => attributes.get(name) ?? null,
      dispatch(name, event = { preventDefault() {} }) { return Promise.all((listeners.get(name) || []).map((fn) => fn(event))); },
      click() { return this.dispatch('click'); },
      focus() {},
      appendChild(child) { this.children.push(child); },
      prepend(child) { this.children.unshift(child); },
      replaceChildren(...nodes) { this.children = nodes; }, remove() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      matches: () => false,
    };
  };
  // The attributes as learn.html writes them, so the double starts as the page does.
  const nodes = new Map([...html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)].map(([tag, id]) => {
    const node = element(tag.match(/class="([^"]+)"/)?.[1]);
    const pressed = tag.match(/aria-pressed="([^"]+)"/)?.[1];
    if (pressed) node.setAttribute('aria-pressed', pressed);
    return [`#${id}`, node];
  }));
  const picker = nodes.get('#active-topic');
  Object.defineProperty(picker, 'options', { get: () => picker.children });
  const nav = [...html.matchAll(/<button[^>]*data-view="([^"]+)"[^>]*>/g)].map(([, view]) => Object.assign(element('nav-btn'), { dataset: { view } }));
  const $ = (s) => nodes.get(s) || nav.find((n) => s === `.nav-btn[data-view="${n.dataset.view}"]`);

  const recognizers = [];
  class Recognition {
    constructor() { this.start = vi.fn(() => { if (startThrows) throw new Error('InvalidStateError'); }); this.stop = vi.fn(); this.abort = vi.fn(); recognizers.push(this); }
    // What the browser reports: every result so far, each with its best alternative first.
    say(...parts) { this.onresult({ results: parts.map((transcript) => [{ transcript }]) }); }
  }
  const documentListeners = new Map();
  const stored = new Map();
  const calls = [];
  const context = vm.createContext({
    document: {
      documentElement: element(), visibilityState: 'visible', querySelector: $, createElement: () => element(),
      querySelectorAll: (s) => (s === '.nav-btn' ? nav : ['learn', 'topics', 'chat'].map((v) => $(`#view-${v}`))),
      addEventListener: (name, fn) => documentListeners.set(name, fn),
    },
    localStorage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: (k) => stored.delete(k) }, sessionStorage: { getItem: () => null, removeItem() {} },
    location: { search: '', hash: '', pathname: '/learn.html', assign: vi.fn(), replace: vi.fn() },
    history: { replaceState: vi.fn() }, navigator: { language: 'fr-FR' }, isSecureContext: secure,
    Response, Headers, URL, URLSearchParams, TextDecoder, AbortController, console, setTimeout: () => 0, clearTimeout() {},
    ResizeObserver: class { observe() {} },
    ...(speech && { [speech]: Recognition }),
    fetch: async (url, init = {}) => {
      calls.push({ url, body: init.body && JSON.parse(init.body) });
      if (url === '/api/account') return Response.json({ user: { id: 'acct-1' } });
      if (url === '/api/progress') return Response.json({ active_topics: ['alpha'], history: [] });
      if (url === '/api/topic-build') return Response.json([]);
      if (url === '/api/user') return Response.json({ hasProfile: true });
      if (url === '/api/topics') return Response.json([]);
      if (url === '/api/chat') return Response.json({ reply: 'Sure.' });
      if (url === '/api/lesson') {
        return Response.json({ lessonId: 'l1', step: calls.filter((c) => c.url === url).length - 1, totalSteps: 3, done: false, reply: 'Why?', lesson: { module: 'M', day: 1, title: 'T' } });
      }
      return Response.json({});
    },
  });
  context.window = context;
  learnScripts(html, context);
  vm.runInContext(browserSource(source), context);
  const hide = () => { context.document.visibilityState = 'hidden'; documentListeners.get('visibilitychange')(); };
  return { $, calls, recognizers, stored, hide, sent: (url) => calls.filter((c) => c.url === url && c.body) };
}
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(setImmediate); };
async function inLesson(options) {
  const page = frontend(options);
  await settle();
  page.$('#active-topic').value = 'alpha';
  await page.$('#btn-next').click();
  await settle();
  return page;
}

const FIELDS = [
  ['the lesson answer', '#lesson-input', '#btn-lesson-voice', '#lesson-voice-status', '/api/lesson', '#btn-lesson-answer'],
  ['the chat message', '#chat-input', '#btn-chat-voice', '#chat-voice-status', '/api/chat', '#btn-send'],
];

describe('voice input on the web (#25)', () => {
  it.each(FIELDS)('stays hidden for %s in a browser without speech recognition', async (_, field, button) => {
    const { $ } = await inLesson({ speech: null });
    expect($(button).classList.contains('hidden')).toBe(true);
  });

  it.each(FIELDS)('stays hidden for %s on an insecure page, where the microphone is refused', async (_, field, button) => {
    const { $ } = await inLesson({ secure: false });
    expect($(button).classList.contains('hidden')).toBe(true);
  });

  it.each(['SpeechRecognition', 'webkitSpeechRecognition'])('is offered where the browser has %s', async (speech) => {
    const { $ } = await inLesson({ speech });
    for (const [, , button] of FIELDS) expect($(button).classList.contains('hidden')).toBe(false);
  });

  it.each(FIELDS)('writes %s into the field and never sends it, even a spoken "skip"', async (_, field, button, status, url) => {
    const page = await inLesson();
    const { $ } = page;
    const before = page.sent(url).length;
    await $(button).click();
    const [mic] = page.recognizers;
    expect(mic.start).toHaveBeenCalledOnce();
    expect(mic.lang).toBe('fr-FR'); // the student's language, not the page's
    expect(mic.interimResults).toBe(true);
    expect($(button).getAttribute('aria-pressed')).toBe('true');
    expect($(status).textContent).toMatch(/^Starting/);
    mic.onstart();
    expect($(status).textContent).toMatch(/^Listening.*speech service/);
    mic.say('ski');
    mic.say('skip');
    expect($(field).value).toBe('skip');
    mic.onend();
    await settle();
    expect($(button).getAttribute('aria-pressed')).toBe('false');
    expect($(status).textContent).toBe('Stopped listening. Check the text, then send it.');
    expect(page.sent(url)).toHaveLength(before);
  });

  it('adds to what is already typed, joining the parts of one recording', async () => {
    const page = await inLesson();
    const { $ } = page;
    $('#lesson-input').value = 'I think';
    await $('#btn-lesson-voice').click();
    page.recognizers[0].say(' payoffs', ' depend on others');
    expect($('#lesson-input').value).toBe('I think payoffs depend on others');
  });

  it('keeps dictated text as the lesson draft, as typed text is kept', async () => {
    const page = await inLesson();
    await page.$('#btn-lesson-voice').click();
    page.recognizers[0].say('a spoken answer');
    expect(JSON.parse(page.stored.get('opentutor-lesson-drafts')).topics.alpha.text).toBe('a spoken answer');
  });

  it('stops on a second tap, keeping the last words; a third tap ends it at once', async () => {
    const page = await inLesson();
    const { $ } = page;
    await $('#btn-lesson-voice').click();
    const [mic] = page.recognizers;
    await $('#btn-lesson-voice').click();
    expect(mic.stop).toHaveBeenCalledOnce();
    expect($('#lesson-voice-status').textContent).toBe('Finishing…');
    mic.say('the last words');
    expect($('#lesson-input').value).toBe('the last words');
    await $('#btn-lesson-voice').click();
    expect(mic.abort).toHaveBeenCalledOnce();
    expect($('#btn-lesson-voice').getAttribute('aria-pressed')).toBe('false');
    expect($('#lesson-voice-status').textContent).toBe('Stopped listening.');
  });

  it.each(FIELDS)('ends dictation when %s is sent, so a late result cannot refill the field', async (_, field, button, status, url, send) => {
    const page = await inLesson();
    const { $ } = page;
    await $(button).click();
    const [mic] = page.recognizers;
    mic.say('my answer');
    await $(send).click();
    expect(mic.abort).toHaveBeenCalledOnce();
    await settle();
    mic.say('my answer and more');
    mic.onend();
    expect($(field).value).toBe('');
    expect($(status).textContent).toBe('');
    expect(page.sent(url).at(-1).body[url === '/api/chat' ? 'message' : 'answer']).toBe('my answer');
  });

  it.each(FIELDS)('gives way to typing in %s', async (_, field, button, status) => {
    const page = await inLesson();
    const { $ } = page;
    await $(button).click();
    const [mic] = page.recognizers;
    $(field).value = 'typed instead';
    await $(field).dispatch('input');
    expect(mic.abort).toHaveBeenCalledOnce();
    mic.say('spoken');
    expect($(field).value).toBe('typed instead');
    expect($(status).textContent).toBe('Stopped listening.');
  });

  it.each(FIELDS)('closes the microphone for %s when the student changes tab or leaves the page', async (_, field, button) => {
    const page = await inLesson();
    const { $ } = page;
    await $(button).click();
    await $('.nav-btn[data-view="topics"]').click();
    expect(page.recognizers[0].abort).toHaveBeenCalledOnce();
    await $(button).click();
    page.hide();
    expect(page.recognizers[1].abort).toHaveBeenCalledOnce();
  });

  it('ends dictation and locks the button while an answer is being read', async () => {
    const page = await inLesson();
    const { $ } = page;
    await $('#btn-lesson-voice').click();
    const skipped = $('#btn-lesson-skip').click();
    expect(page.recognizers[0].abort).toHaveBeenCalledOnce();
    expect($('#btn-lesson-voice').disabled).toBe(true);
    await skipped;
    await settle();
    expect($('#btn-lesson-voice').disabled).toBe(false);
  });

  it('does not dictate into a read-only draft', async () => {
    const page = await inLesson();
    page.$('#lesson-input').readOnly = true;
    await page.$('#btn-lesson-voice').click();
    expect(page.recognizers).toHaveLength(0);
  });

  it.each([
    ['not-allowed', /Microphone access is blocked/],
    ['service-not-allowed', /Microphone access is blocked/],
    ['audio-capture', /No microphone/],
    ['no-speech', /No speech heard/],
    ['network', /speech service could not be reached/],
    ['language-not-supported', /cannot transcribe your language/],
    ['something-new', /Voice input stopped\. You can type instead\./],
  ])('says why it stopped after "%s"', async (error, message) => {
    const page = await inLesson();
    const { $ } = page;
    await $('#btn-lesson-voice').click();
    page.recognizers[0].onerror({ error });
    page.recognizers[0].onend();
    expect($('#lesson-voice-status').textContent).toMatch(message);
    expect($('#btn-lesson-voice').getAttribute('aria-pressed')).toBe('false');
  });

  it('recovers when the recognizer refuses to start', async () => {
    const page = await inLesson({ startThrows: true });
    const { $ } = page;
    await $('#btn-lesson-voice').click();
    expect($('#btn-lesson-voice').getAttribute('aria-pressed')).toBe('false');
    expect($('#lesson-voice-status').textContent).toMatch(/You can type instead/);
  });
});
