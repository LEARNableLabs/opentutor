import { it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { browserSource, learnScripts, trackLearnerPanels } from './helpers/browser-scripts.js';

// Execute the actual frontend with a DOM double. This exercises the recovery
// path from a refused onboarding topic through browsing to a valid activation.
function frontend({ builds = [], buildStatus = null, lesson = null } = {}) {
  const html = fs.readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
  const source = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const element = (classes = '') => {
    const names = new Set(classes.split(' '));
    const listeners = new Map();
    return {
      value: '', textContent: '', innerHTML: '', disabled: false,
      dataset: {}, style: {}, children: [], focused: false,
      classList: { add: (v) => names.add(v), remove: (v) => names.delete(v), contains: (v) => names.has(v), toggle: (v, force) => force ? names.add(v) : names.delete(v) },
      addEventListener: (name, fn) => listeners.set(name, fn),
      click() { return listeners.get('click')?.(); },
      fire(name, ...args) { return listeners.get(name)?.(...args); },
      focus() { this.focused = true; },
      attributes: {}, setAttribute(name, value) { this.attributes[name] = value; },
      appendChild(child) { this.children.push(child); },
      remove() {}, querySelectorAll() { return []; }, replaceChildren(...nodes) { this.children = nodes; },
      matches: () => false, // no layout in a double, so no chat bubble to fit (#305)
    };
  };
  const nodes = new Map([...html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g)].map(([tag, id]) =>
    [`#${id}`, element(tag.match(/class="([^"]+)"/)?.[1])],
  ));
  const $ = (selector) => nodes.get(selector);
  let activeTopics = [];
  const calls = [];
  const timers = [];
  const fetch = async (url, init) => {
    calls.push(url);
    let body, status = 200;
    if (url.startsWith('/api/topic-build?')) body = buildStatus;
    else if (url === '/api/lesson') body = lesson ? await lesson(JSON.parse(init.body)) : { done: false, step: 0, response: 'First lesson', lesson: { title: 'Starter 1' } };
    else if (url === '/api/account') body = {user:{id:'alice'}};
    else if (url === '/api/user') body = { hasProfile: false };
    else if (url === '/api/topic-build') body = builds;
    else if (url === '/api/progress') body = { active_topics: activeTopics };
    else if (url === '/api/topics') body = [{ slug: 'game-theory', topic: 'Game theory', completed: 0, total: 29, percent: 0 }];
    else if (url === '/api/onboard') body = { reply: 'Let us try that topic.', confirmedTopic: 'never-built' };
    else if (url === '/api/add-topic') {
      if (buildStatus && JSON.parse(init.body).topic === buildStatus.slug) {
        activeTopics = [buildStatus.slug]; body = buildStatus;
      } else if (JSON.parse(init.body).topic === 'game-theory') {
        activeTopics = ['game-theory'];
        body = { slug: 'game-theory', status: 'existing', lessonCount: 29 };
      } else {
        status = 501;
        body = { error: 'Custom topic generation is not available. Choose an available topic from the Topics list.' };
      }
    } else throw new Error(`Unexpected request: ${url}`);
    return new Response(JSON.stringify(body), { status });
  };
  const context = vm.createContext({
    document: {
      querySelector: $, createElement: () => element(),
      querySelectorAll: () => [],
    },
    localStorage: { getItem: () => null, removeItem(){} }, sessionStorage: {removeItem(){}}, window: { fetch, location: {search:''} }, fetch, Headers, URLSearchParams, AbortController, console,
    setTimeout: (fn) => timers.push(fn), clearTimeout() {},
    ResizeObserver: class { observe() {} },
  });
  trackLearnerPanels($);
  learnScripts(html, context);
  vm.runInContext(browserSource(source), context);
  return { $, context, calls, timers };
}

const settle = () => new Promise(setImmediate);

// #211: the student reads, corrects and deletes what the tutor has noticed.
it('shows the learner record as text, and sends a correction, a removal and a deletion (#211)', async () => {
  const { $, context } = frontend();
  await settle();
  const sent = [];
  const record = {
    lessons: 2, courses: 2, note: '<img src=x>',
    findings: [{ key: 'formats', title: 'Lesson formats and modes', lines: ['Standard lessons: average score 50% over 2 lessons'] }],
  };
  context.confirm = () => true;
  context.fetch = async (url, init) => { sent.push([url, init.method, init.body]); return new Response(JSON.stringify(record)); };
  $('#learner').open = true;
  await $('#learner').fire('toggle');
  await settle();
  expect($('#learner-count').textContent).toBe('From 2 lessons in 2 courses.');
  expect($('#learner-note').value).toBe('<img src=x>');
  const [section] = $('#learner-findings').children;
  const [heading, list, remove] = section.children;
  expect([heading.textContent, list.children[0].textContent]).toEqual(['Lesson formats and modes', record.findings[0].lines[0]]);
  await remove.click();
  $('#learner-note').value = 'That was a bad week.';
  await $('#btn-learner-save').click();
  await $('#btn-learner-delete').click();
  expect(sent.slice(1)).toEqual([
    ['/api/user?learner=1', 'POST', '{"forget":"formats"}'],
    ['/api/user?learner=1', 'POST', '{"note":"That was a bad week."}'],
    ['/api/user?learner=1', 'DELETE', undefined],
  ]);
});

// #467: an older read must not overwrite a newer consent choice.
it('keeps the life-context choice when the first read arrives after the opt-in (#467)', async () => {
  const { $, context } = frontend();
  await settle();
  const sent = [];
  let releaseRead;
  let saved = false;
  context.fetch = async (url, init) => {
    sent.push(init.method);
    if (init.method === 'GET') { const atRequest = saved; await new Promise((r) => { releaseRead = r; }); return new Response(JSON.stringify({ lessons: 0, courses: 0, findings: [], note: '', contextOptIn: atRequest })); }
    saved = true;
    return new Response(JSON.stringify({ lessons: 0, courses: 0, findings: [], note: '', contextOptIn: true }));
  };
  $('#learner').open = true;
  const read = $('#learner').fire('toggle');
  await settle();
  const post = $('#learner-context-optin').fire('change', { target: { checked: true } });
  await settle();
  releaseRead();
  await Promise.all([read, post]);
  await settle();
  expect(sent).toEqual(['GET', 'POST']);
  expect($('#learner-context-optin').checked).toBe(true);
});

// #467: a dropped connection after the server committed must show the saved choice, not a guess.
it.each([[true, true], [false, false]])('re-reads the saved consent after an ambiguous failure (committed=%s) (#467)', async (committed, shown) => {
  const { $, context } = frontend();
  await settle();
  const sent = [];
  context.fetch = async (url, init) => {
    sent.push(init?.method || 'GET');
    if (init?.method === 'POST') throw new TypeError('network');
    return new Response(JSON.stringify({ lessons: 0, courses: 0, findings: [], note: '', contextOptIn: committed }));
  };
  await $('#learner-context-optin').fire('change', { target: { checked: true } });
  await settle();
  expect(sent).toEqual(['POST', 'GET']);
  expect($('#learner-context-optin').checked).toBe(shown);
});

it('reverts the consent box when the server refused it (#467)', async () => {
  const { $, context } = frontend();
  await settle();
  context.fetch = async () => new Response(JSON.stringify({ error: 'no' }), { status: 400 });
  $('#learner-context-optin').checked = true;
  await $('#learner-context-optin').fire('change', { target: { checked: true } });
  await settle();
  expect($('#learner-context-optin').checked).toBe(false);
});

// #210: the rating is a control beside the answer box, not a second question from the tutor.
it('sends the chosen confidence with the application answer only (#210)', async () => {
  const calls = [];
  const { $, context } = frontend({ lesson: (body) => {
    calls.push(body);
    const step = body.answer ? body.step + 1 : 0;
    return {
      done: step === 2, lessonId: 'test-lesson', step, totalSteps: 2, reply: 'Next.', lesson: { title: 'Starter 1' },
      ...(step === 1 && { askConfidence: true }),
    };
  } });
  await settle();
  $('#active-topic').value = 'game-theory';
  await context.startLesson();
  expect($('#confidence').classList.contains('hidden')).toBe(true);
  $('#lesson-input').value = 'first';
  await context.sendLessonAnswer();
  expect(calls[1]).not.toHaveProperty('confidence');
  expect($('#confidence').classList.contains('hidden')).toBe(false);
  const choices = $('#confidence-choices').children;
  expect(choices.map((c) => c.textContent)).toEqual(['1', '2', '3', '4', '5']);
  choices[1].click();
  choices[3].click();
  expect(choices.map((c) => c.attributes['aria-pressed'])).toEqual(['false', 'false', 'false', 'true', 'false']);
  $('#lesson-input').value = 'second';
  await context.sendLessonAnswer();
  expect(calls[2]).toMatchObject({ answer: 'second', confidence: 4 });
  expect($('#confidence').classList.contains('hidden')).toBe(true);
});

it('lets a second tap take the rating back (#210)', async () => {
  const calls = [];
  const { $, context } = frontend({ lesson: (body) => {
    calls.push(body);
    return { done: false, lessonId: 'test-lesson', step: 0, totalSteps: 2, reply: 'Apply it.', askConfidence: true, lesson: { title: 'Starter 1' } };
  } });
  await settle();
  $('#active-topic').value = 'game-theory';
  await context.startLesson();
  const choice = $('#confidence-choices').children[2];
  choice.click();
  choice.click();
  $('#lesson-input').value = 'answer';
  await context.sendLessonAnswer();
  expect(calls[1]).not.toHaveProperty('confidence');
});

it('shows calibration on a started topic card (#210)', async () => {
  const { context } = frontend();
  await settle();
  context.showProgress({ topics: [{ slug: 'game-theory', completed: 2, total: 29, percent: 7, calibration: { count: 3, match: 62, tendency: 'over' } }] }, 99);
  const card = context.topicCard({ slug: 'game-theory', topic: 'Game theory', completed: 2, total: 29, percent: 7 });
  expect(card).toContain('>62% confidence match</span>');
  expect(card).toContain('>3 ratings, too sure</span>');
  expect(context.topicCard({ slug: 'unrated', completed: 2, total: 29, percent: 7 })).not.toContain('confidence');
});

it.each([['choice', ['Choice A', 'Choice B']], ['free text', undefined]])('keeps the %s prompt and draft through a hint and retry (#356)', async (_kind, options) => {
  const pending = Promise.withResolvers();
  const calls = [];
  const { $, context } = frontend({ lesson: (body) => {
    calls.push(body);
    if (body.hint) return pending.promise;
    return {
      done: false, lessonId: 'test-lesson', step: body.answer ? 1 : 0, totalSteps: 3,
      reply: body.answer ? 'Next question?' : 'What would you choose?', lesson: { title: 'Starter 1' },
    };
  } });
  await settle();
  expect($('#btn-lesson-hint')).toBeDefined();
  $('#active-topic').value = 'game-theory';
  await context.startLesson();
  const prompt = $('#lesson-prompt').children[0];
  expect(prompt.innerHTML).toContain('What would you choose?');
  expect($('#answer-options').children).toHaveLength(0);
  $('#lesson-input').value = 'My draft';
  const hint = $('#btn-lesson-hint').click();
  expect(calls.at(-1)).toEqual({ topicSlug: 'game-theory', lessonId: 'test-lesson', step: 0, hint: true });
  expect($('#btn-lesson-answer').disabled).toBe(true);
  expect($('#lesson-input').value).toBe('My draft');
  pending.resolve({ hint: 'Think about the other player.', lessonId: 'test-lesson', step: 0, options });
  await hint;
  expect($('#lesson-prompt').children[0]).toBe(prompt);
  const choices = $('#answer-options').children;
  expect([...choices].map((choice) => choice.textContent)).toEqual(options || []);
  expect($('#lesson-status').textContent).toContain('Think about the other player.');
  expect($('#lesson-input').value).toBe('My draft');

  if (options) await choices[0].click();
  else await $('#btn-lesson-answer').click();
  expect(calls.at(-1)).toEqual({
    topicSlug: 'game-theory', lessonId: 'test-lesson', step: 0,
    answer: options?.[0] || 'My draft', choice: options ? 0 : null,
  });
  expect($('#lesson-status').textContent).toBe('');
});

it('lets a student recover from a refused onboarding topic by browsing and activating an available one', async () => {
  const { $, context, calls, timers } = frontend();
  await settle();
  expect($('#onboarding-overlay').classList.contains('hidden')).toBe(false);

  $('#onboarding-input').value = 'Teach me a topic without a curriculum';
  await $('#btn-onboard-send').click();
  expect($('#onboarding-chat').children.some((n) => n.innerHTML.includes('Error: Custom topic generation'))).toBe(true);
  expect(timers).toHaveLength(0);
  expect($('#btn-onboard-send').disabled).toBe(false);

  await $('#btn-onboard-browse').click();
  await settle();
  expect($('#onboarding-overlay').classList.contains('hidden')).toBe(true);
  expect($('#view-topics').open).toBe(true);
  expect($('#courses-title').focused).toBe(true);
  expect(calls).toContain('/api/topics');
  expect($('#topic-list').innerHTML).toContain('Game theory');

  await context.selectTopic('game-theory');
  await settle();
  expect($('#active-topic').value).toBe('game-theory');
  expect($('#view-topics').open).toBe(false);
  expect($('#btn-next').focused).toBe(true);
  expect($('#topic-error').textContent).toBe('');
});


it('restores a pending topic after reload and starts its saved starter lessons', async () => {
  const { $, calls } = frontend({builds:[{slug:'knots',status:'queued',lessonCount:0}],buildStatus:{slug:'knots',status:'ready',phase:'ready',lessonCount:6,approved:true}});
  await settle(); await settle();
  expect(calls).toContain('/api/topic-build?slug=knots');
  expect(calls).toContain('/api/add-topic');
  expect(calls).toContain('/api/lesson');
  expect($('#active-topic').value).toBe('knots');
  expect($('#topic-build-status').textContent).toBe('Full curriculum ready.');
});
it('offers retry without claiming nonexistent lessons were saved', async () => {
  const { $ } = frontend({builds:[{slug:'knots',status:'failed',lessonCount:0}],buildStatus:{slug:'knots',status:'failed',phase:'quick',lessonCount:0}});
  await settle();
  expect($('#topic-build-status').textContent).toContain('Starter lessons could not');
  expect($('#btn-retry-build').classList.contains('hidden')).toBe(false);
});

it('sends Skip and Go deeper from the current question and displays the new total (#291)', async () => {
  const calls = [];
  const { $, context } = frontend({ lesson: (body) => {
    calls.push(body);
    return {
      done: body.answer === 'skip', lessonId: 'test-lesson', step: 0,
      totalSteps: body.answer ? 4 : 3, reply: 'Question?', lesson: { title: 'Starter 1' },
      canGoDeeper: !body.answer, ...(body.answer === 'go deeper' && { revision: 'deeper' }),
    };
  } });
  await settle();
  $('#active-topic').value = 'game-theory';
  await context.startLesson();
  await $('#btn-lesson-deeper').click();
  expect(calls.at(-1)).toMatchObject({ lessonId: 'test-lesson', step: 0, answer: 'go deeper' });
  expect($('#lesson-progress').textContent).toBe('Step 1 of 4');
  expect($('#btn-lesson-deeper').classList.contains('hidden')).toBe(true);
  await $('#btn-lesson-skip').click();
  expect(calls.at(-1)).toMatchObject({ lessonId: 'test-lesson', step: 0, revision: 'deeper', answer: 'skip' });
  expect($('#lesson-input-area').classList.contains('hidden')).toBe(true);
});
