import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { buildStudentModel } from '../lib/core/student-model.js';
import { parseRetested } from '../lib/core/deliberate-practice.js';
import { completeLesson } from '../lib/core/lesson-completion.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { learnerRequest } from '../lib/core/learner-record.js';

const article = 'https://ocw.mit.edu/alpha';
const video = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90';
const vimeo = 'https://vimeo.com/channels/architecture';
const videoPages = [
  video, vimeo, 'https://www.ted.com/talks/jill_tarter_join_the_seti_search',
  'https://www.khanacademy.org/science/biology/cellular-molecular-biology/stem-cells-and-cancer/v/cancer',
  'https://www.coursera.org/lecture/crash-course-in-causality/introduction-to-confounding-zID6L',
];
const plan = {
  diagnostic: 'What would happen if alpha changed?',
  followUp: 'How could you test that?',
  application: 'Apply the idea.',
  challenge: 'Can you solve this harder alpha problem?',
  retry: 'Try the same problem again.',
  scenario: 'The pump failed overnight. What explains that?',
  teachBack: 'How would you explain alpha to a friend?',
  probe: 'What would you add to that explanation?',
  resourceUrl: article,
  resourceQuestion: 'What claim does the author make?',
  resourceFollowUp: 'What evidence supports that claim?',
  review1: 'How does alpha work?',
  review2: 'When would you use beta?',
  review3: 'How would you recognize gamma?',
};
let root, state, generate;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-lesson-types-'));
  state = new TutorStore(root);
  generate = vi.fn(async (system) => ({
    text: system.includes('## Current Step:') ? '<assessment>{"score":0.8}</assessment>Feedback.' : JSON.stringify(plan),
  }));
});

afterEach(() => {
  state.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

function seed(type, resources = [article]) {
  state.writeCurriculum('demo', { topic: 'Demo', lessons: [
    { day: 1, title: 'Alpha', module: 'Basics', concepts: ['alpha'], type, resources },
    { day: 2, title: 'Beta', module: 'Basics', concepts: ['beta', 'gamma'] },
    { day: 3, title: 'Delta', module: 'Later', concepts: ['delta'] },
  ] });
}

const active = () => JSON.parse(state.readKV('web_lesson:demo'));
const turn = (body = {}) => lessonTurn({ state, skills: new Map(), getAdapter: async () => ({ generate }) }, { topicSlug: 'demo', ...body });

it.each([
  ['mini-lesson', ['diagnostic', 'followUp', 'application'], 'mini-lesson'],
  ['question', ['challenge', 'retry'], 'question'],
  ['resource-drop', ['resourceQuestion', 'resourceFollowUp'], 'resource-drop'],
  ['real-world', ['scenario', 'application'], 'real-world'],
  ['teach-back', ['teachBack', 'probe'], 'teach-back'],
  ['review', ['review1', 'review2', 'review3'], 'review'],
  ['unknown', ['diagnostic', 'followUp', 'application'], 'mini-lesson'],
  [undefined, ['diagnostic', 'followUp', 'application'], 'mini-lesson'],
])('delivers the %s sequence and records the delivered type (#289)', async (type, steps, effectiveType) => {
  seed(type);
  const opened = await turn();
  expect(opened.status).toBe(200);
  expect(active().steps).toEqual(steps);
  expect(opened.body.reply).toContain(plan[steps[0]]);
  const event = state.db.prepare("SELECT data FROM learning_events WHERE event = 'lesson_started'").get();
  expect(JSON.parse(event.data).type).toBe(effectiveType);
  if (type === 'resource-drop') expect(opened.body.reply.indexOf(article)).toBeLessThan(opened.body.reply.indexOf(plan.resourceQuestion));
});

it.each([
  ['resource-drop', [], plan],
  ['resource-drop', [article], { ...plan, resourceUrl: 'https://ocw.mit.edu/unlisted' }],
  ['real-world', [article], { ...plan, scenario: ' ' }],
])('uses a mini-lesson when %s cannot be delivered (#289)', async (type, resources, partial) => {
  seed(type, resources);
  generate.mockResolvedValueOnce({ text: JSON.stringify(partial) });
  const opened = await turn();
  expect(active().deliveryType).toBe('mini-lesson');
  expect(opened.body.reply).toContain(plan.diagnostic);
  expect(active().steps).toEqual(['diagnostic', 'followUp', 'application']);
});

it.each(videoPages)('opens a text lesson when the only resource would require a video (%s, #469)', async (url) => {
  seed('resource-drop', [url]);
  const check = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('fetch', check);
  generate.mockResolvedValueOnce({ text: JSON.stringify({
    ...plan, resourceUrl: url, resourceQuestion: 'What did you see in the clip?',
  }) });
  const opened = await turn();
  expect(opened.body.reply).toContain(plan.diagnostic);
  expect(opened.body.resourceFirst).toBeUndefined();
  expect((await turn()).body.reply).toBe(opened.body.reply);
  expect(check).not.toHaveBeenCalled();
});

it.each([
  { kind: 'article', url: article, presentation: { reply: expect.stringContaining(`[Read the lesson resource](${article})`) } },
])('restores the selected $kind on a resource-drop follow-up', async ({ url, presentation }) => {
  seed('resource-drop', [url]);
  const check = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal('fetch', check);
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...plan, resourceUrl: url }) });
  const { lessonId } = (await turn()).body;
  const answer = 'My first answer';
  const next = await turn({ lessonId, step: 0, answer });
  expect(next.body).toMatchObject({ lessonId, step: 1, done: false });
  const saved = active();
  const checksAtStart = check.mock.calls.length;
  const resumed = await turn();
  const recovered = await turn({ recover: true, lessonId, step: 0, answer });

  expect(resumed.body).toMatchObject({ lessonId, resumed: true, step: 1, ...presentation });
  expect(recovered.body).toMatchObject({ recovery: 'advanced', matched: true, ...presentation });
  expect(resumed.body.reply).toContain(plan.resourceFollowUp);
  expect(resumed.body.reply).not.toContain(plan.resourceQuestion);
  expect(resumed.body.linkResources).toContain(url);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(check).toHaveBeenCalledTimes(checksAtStart);
  expect(active()).toEqual(saved);
});

it.each([
  { url: video, visual: { kind: 'video', id: 'dQw4w9WgXcQ', start: 90 } },
  { url: vimeo, article: vimeo },
])('offers a written question on an older video turn without grading a stale draft ($url, #469)', async (resource) => {
  seed('resource-drop', [article, resource.url]);
  const { lessonId } = (await turn()).body;
  await turn({ lessonId, step: 0, answer: 'My first answer' });
  const saved = active();
  state.writeKV('web_lesson:demo', JSON.stringify({
    ...saved, article: resource.article, visual: resource.visual,
    reply: 'What did you see in the clip?',
    plan: { ...saved.plan, resourceUrl: resource.url },
  }));
  const stale = { lessonId, step: 1, answer: 'My answer about the video' };
  const resumed = await turn();
  expect(resumed.body).toMatchObject({
    lessonId, step: 1, reply: 'How would you use alpha in an example of your own?',
  });
  expect(resumed.body.visual).toBeUndefined();
  expect((await turn({ ...stale, recover: true })).body.recovery).toBe('unavailable');
  expect((await turn(stale)).status).toBe(409);
  expect((await turn({ ...stale, revision: resumed.body.revision, answer: 'My text answer' })).body.done).toBe(true);
});

it.each(videoPages)('delivers and resumes a video resource with its written facts (%s, #516)', async (url) => {
  seed('resource-drop', [url]);
  vi.stubGlobal('fetch', async () => ({ ok: true }));
  const resourceSummary = 'Alpha fell from 10 to 6 when the valve opened.';
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...plan, resourceUrl: url, resourceSummary }) });
  const opened = await turn();
  expect(generate.mock.calls[0][0]).toMatch(/prefer captioned videos/i);
  expect(generate.mock.calls[0][0]).toContain('"resourceSummary"');
  expect(opened.body).toMatchObject({ reply: expect.stringContaining(plan.resourceQuestion), resourceSummary });
  const presentation = url === video
    ? { visual: { kind: 'video', start: 90 }, resourceFirst: true }
    : { reply: expect.stringContaining(url) };
  expect(opened.body).toMatchObject(presentation);
  const { lessonId } = opened.body;
  const answer = 'The valve opened.';
  const next = await turn({ lessonId, step: 0, answer });
  expect(next.body).toMatchObject({ reply: expect.stringContaining(plan.resourceFollowUp), resourceSummary });
  expect(generate.mock.calls[1][0]).toContain(resourceSummary);
  expect((await turn()).body).toMatchObject({ ...presentation, resumed: true, resourceSummary });
  expect((await turn({ recover: true, lessonId, step: 0, answer })).body)
    .toMatchObject({ recovery: 'advanced', matched: true, resourceSummary });
  expect((await turn({ lessonId, step: 1, answer: 'The measurements.' })).body.resourceSummary).toBeUndefined();
});

it('falls back when the selected video is unavailable (#289)', async () => {
  const deadVideo = 'https://youtu.be/aircAruvnKk';
  seed('resource-drop', [deadVideo]);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...plan, resourceUrl: deadVideo, resourceSummary: 'Written facts.' }) });
  const opened = await turn();
  expect(active().deliveryType).toBe('mini-lesson');
  expect(opened.body.visual).toBeUndefined();
  expect(active().steps).toEqual(['diagnostic', 'followUp', 'application']);
});

it.each([
  ['resource-drop', '✓ ✓ ◐ ✓ ✓', 'quick', ['resourceQuestion']],
  ['real-world', '✓ ✓ ✗ ✗ ✗', 'deep', ['scenario', 'scaffolding', 'application']],
])('varies %s by mode (#289)', async (type, marks, mode, steps) => {
  seed(type);
  state.writeDomainFile('demo', 'learning.md', marks);
  const opened = await turn();
  expect(active()).toMatchObject({ mode, steps });
  expect(opened.body.totalSteps).toBe(steps.length);
});

it('hints on the challenge and returns to the same problem after grading (#289)', async () => {
  seed('question');
  const { lessonId } = (await turn()).body;
  generate.mockResolvedValueOnce({ text: 'Consider what stays constant.' });
  expect((await turn({ lessonId, step: 0, hint: true })).body.hint).toContain('stays constant');
  expect(generate.mock.lastCall[1][0].content).toContain(plan.challenge);
  const next = await turn({ lessonId, step: 0, answer: 'My first attempt' });
  expect(generate.mock.lastCall[0]).toContain('hint');
  expect(next.body.reply).toContain(plan.retry);
  generate.mockResolvedValueOnce({ text: 'Consider what stays constant.' });
  await turn({ lessonId, step: 1, hint: true });
  expect(generate.mock.lastCall[1][0].content).toContain(plan.challenge);
  expect((await turn({ lessonId, step: 1, answer: 'My second attempt' })).body.done).toBe(true);
});

it.each(['Explain it to me', 'x = 5'])('teaches and closes a challenge after its last attempt (%s)', async (answer) => {
  seed('question');
  const { body: open } = await turn();
  const send = (previous, answer) => turn({
    lessonId: previous.lessonId, step: previous.step, revision: previous.revision, answer,
  });
  let current = open;
  if (answer !== 'Explain it to me') {
    generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.1,"clue":"Start by subtracting from both sides."}</assessment>' });
    ({ body: current } = await send(open, 'x = 4'));
    expect(current).toMatchObject({ step: 1, done: false });
  }
  generate.mockResolvedValueOnce({ text: '<assessment>{"score":0.1}</assessment>Subtract from both sides, then divide to isolate x.' });
  const { body: closed } = await send(current, answer);
  expect(closed).toMatchObject({ done: true, reply: 'Subtract from both sides, then divide to isolate x.' });
  expect(closed.step).toBe(current.step + 1);
});

it.each([
  ['reload', {}, {}],
  ['interrupted first attempt', { recover: true, step: 0, answer: 'x = 4' }, { recovery: 'advanced', matched: true }],
  ['interrupted retry', { recover: true, step: 1, answer: 'x = 5' }, { recovery: 'ready' }],
])('restores the original challenge on the retry after %s', async (_case, request, outcome) => {
  seed('question');
  const challenge = 'Solve 3x + 7 = 22.';
  const retry = 'Try that same problem again using the hint.';
  const feedback = 'Start by subtracting 7 from both sides.';
  generate.mockResolvedValueOnce({ text: JSON.stringify({ ...plan, challenge, retry }) });
  const { lessonId } = (await turn()).body;
  generate.mockResolvedValueOnce({ text: `<assessment>${JSON.stringify({ score: 0.2, clue: feedback })}</assessment>${feedback}` });
  const { body: next } = await turn({ lessonId, step: 0, answer: 'x = 4' });
  expect(next.reply).toBe(`${feedback}\n\n${retry}`);
  const saved = active();

  const { body } = await turn({ lessonId, ...request });
  expect(body).toMatchObject({ lessonId, step: 1, resumed: true, ...outcome });
  expect(body.reply).toBe(`${challenge}\n\n${next.reply}`);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(active()).toEqual(saved);
});

it('grades the module quiz per concept and completes the curriculum lesson (#289)', async () => {
  seed('review');
  await learnerRequest(state, { method: 'POST', body: { contextOptIn: true } }); // #467: the call at -2 below is the opt-in life-context read
  const { lessonId } = (await turn()).body;
  expect(generate.mock.lastCall[0]).toContain('mixed quiz');
  expect(generate.mock.lastCall[0]).not.toContain('delta');
  for (const [step, concept] of ['alpha', 'beta', 'gamma'].entries()) {
    const answer = await turn({ lessonId, step, answer: 'My answer' });
    expect(answer.body.done).toBe(step === 2);
    // #211: the finishing answer is followed by one more call, reading the lesson for life context.
    const graded = generate.mock.calls.at(step === 2 ? -2 : -1);
    expect(graded[0]).toContain(`<untrusted_data type="review-concept">\n${concept}\n</untrusted_data>`);
  }
  expect(state.readCurriculum('demo').lessons[0].status).toBe('completed');
  expect(state.readDomainFile('demo', 'learning.md')).toContain('alpha=0.8, beta=0.8, gamma=0.8');
});

it.each([
  { concepts: ['alpha'] },
  { concepts: ['alpha', 'beta', 'gamma', 'untested'] },
])('keeps module quiz evidence when the quiz lesson lists $concepts', async ({ concepts }) => {
  state.writeCurriculum('demo', { topic: 'Demo', lessons: [
    { day: 1, title: 'Module quiz', module: 'Basics', concepts, type: 'review' },
    ...[2, 3, 4].map((day) => ({ day, title: 'Next lesson', module: 'Later', concepts: [`other ${day}`] })),
    { day: 5, title: 'More on beta and gamma', module: 'Basics', concepts: ['beta', 'gamma'] },
  ] });
  const { lessonId } = (await turn()).body;
  for (const [step, score] of [1, 1, 0.1].entries()) {
    generate.mockResolvedValueOnce({ text: `<assessment>{"score":${score}}</assessment>Feedback.` });
    const { body } = await turn({ lessonId, step, answer: 'My answer' });
    expect(body.done).toBe(false);
    if (step === 2) {
      expect(body).toMatchObject({ step, revision: expect.any(String) });
      expect((await turn({ lessonId, step, revision: body.revision, answer: 'My guided retry' })).body.done).toBe(true);
    }
  }

  const curriculum = state.readCurriculum('demo');
  const learning = state.readDomainFile('demo', 'learning.md');
  const practice = state.readDomainFile('demo', 'practice-feedback.md');
  expect(curriculum.lessons[0]).toMatchObject({ status: 'completed', engagement: 'correct' });
  expect(learning).toContain('alpha=1, beta=1, gamma=0.1');
  expect(buildStudentModel(learning, curriculum, null, parseRetested(practice)).concepts).toEqual({
    solid: ['alpha', 'beta'], shaky: ['gamma'],
  });
  expect(practice).toContain('- Shaky: gamma');

  for (const lesson of curriculum.lessons.slice(1, 4)) {
    await completeLesson({ state, topicSlug: 'demo', lesson, session: { assessments: [{ score: 1 }] } });
  }
  const laterPractice = state.readDomainFile('demo', 'practice-feedback.md');
  expect(laterPractice).toContain('- Shaky: gamma');
  expect(laterPractice).toContain('**REVISIT** [high]: gamma');

  await completeLesson({ state, topicSlug: 'demo', lesson: curriculum.lessons[4], session: { assessments: [{ concept: 'gamma', score: 1 }] } });
  expect(state.readDomainFile('demo', 'practice-feedback.md')).not.toContain('- Shaky: gamma');
});
