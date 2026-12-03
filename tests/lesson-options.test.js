import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { buildLessonPlanPrompt } from '../lib/core/prompts.js';
import { tmpRoot } from './helpers/tmp.js';

// #255: suggested answers for the questions that check, never for the one where the student
// has to produce the answer. The lesson route sends them with the question they belong to.
const PLAN = {
  goal: 'Explain alpha',
  retrieval: null,
  diagnostic: 'Why does alpha matter?',
  followUp: 'Give an example of alpha.',
  application: 'Apply alpha somewhere new: the reason alpha works is ___',
  commonMisconceptions: [],
  diagnosticOptions: ['Because it is fast', 'Because it is cheap', 'Because it compounds', "I'm not sure — explain it to me"],
  followUpOptions: ['A savings account', 'A coin toss', "I'm not sure"],
  applicationOptions: ['Should never be shown', 'Also never'],
};

function store(root) {
  const kv = new Map();
  const file = path.join(root, 'skills', 'tutor', 'domains', 'demo', 'curriculum.json');
  return {
    recordLearningEvents: vi.fn(),
    async readKV(k) { return kv.get(k) ?? null; },
    async writeKV(k, v) { kv.set(k, v); },
    async compareAndSetLesson(k, version, next) {
      const raw = kv.get(k);
      const current = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const currentVersion = current == null ? undefined : current.turnVersion ?? null;
      if (currentVersion !== version) return false;
      kv.set(k, next);
      return true;
    },
    async insertKV(k, v) { if (!kv.has(k)) kv.set(k, v); },
    async deleteKV(k) { kv.delete(k); },
    async readUser() { return ''; },
    async readProgress() { return { active_topics: [], history: [] }; },
    async updateProgress(fn) { const p = { history: [] }; fn(p); return p; },
    readCurriculum() { return JSON.parse(fs.readFileSync(file, 'utf8')); },
    getNextLesson() { return this.readCurriculum().lessons[0]; },
    async markLessonComplete() {},
    readDomainFile() { return null; },
  };
}

let ctx, plan;
beforeEach(() => {
  const root = tmpRoot('ot-options-');
  const dir = path.join(root, 'skills', 'tutor', 'domains', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
    topic: 'Demo', lessons: [{ lesson: 1, module: 'Basics', title: 'Lesson 1', concepts: ['alpha'], status: 'pending' }],
  }));
  plan = structuredClone(PLAN);
  const adapter = {
    generate: vi.fn(async (system) => system.startsWith('Give one short Socratic hint') ? { text: 'Think about compounding.' } : (system.includes('## Current Step:')
      ? { text: '<assessment>{"score":0.8}</assessment>\nGood.' }
      : { text: JSON.stringify(plan) })),
  };
  ctx = { state: store(root), getAdapter: async () => adapter, skills: new Map(), getAdapterCalls: () => adapter.generate.mock.calls.map(([system]) => system) };
});

const hint = (res, topicSlug = 'demo') => lessonTurn(ctx, {
  topicSlug, hint: true, lessonId: res.body.lessonId, step: res.body.step,
});
const answer = (res, text, topicSlug = 'demo') => lessonTurn(ctx, { topicSlug, answer: text, lessonId: res.body.lessonId, step: res.body.step });

describe('suggested answers', () => {
  it('appear after a hint on the question they belong to, and never on the application step', async () => {
    const same = (shown, planned) => {
      expect([...shown].sort()).toEqual([...planned].sort()); // shuffled once, when planned
      expect(shown.at(-1)).toBe(planned.at(-1)); // the escape option stays last
    };
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(start.body.options).toBeUndefined();
    same((await hint(start)).body.options, PLAN.diagnosticOptions);
    const second = await answer(start, 'Because it compounds');
    expect(second.body.options).toBeUndefined();
    same((await hint(second)).body.options, PLAN.followUpOptions);
    const third = await answer(second, 'A savings account');
    expect(third.body.done).toBe(false);
    expect((await hint(third)).body.options).toBeUndefined(); // application: the student produces the answer
  });

  it('come back with the question when a lesson in progress is resumed', async () => {
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    const revealed = await hint(start);
    const resumed = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect(resumed.body.resumed).toBe(true);
    expect(resumed.body.options).toEqual(revealed.body.options); // the same order as first shown
    expect(resumed.body.lessonId).toBe(start.body.lessonId);
  });

  it.each([
    ['not a list', 'Because'],
    ['too few', ['Only one']],
    ['blank entries only', ['  ', '']],
    ['too long', ['x'.repeat(121), 'y'.repeat(121)]],
    ['not text', [1, 2, 3]],
  ])('are left out when the planner wrote them badly (%s)', async (_case, bad) => {
    plan.diagnosticOptions = bad;
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect((await hint(start)).body.options).toBeUndefined();
  });

  it('drop blank and repeated entries but keep the rest', async () => {
    plan.diagnosticOptions = ['  Because it compounds ', '', 'Because it compounds', "I'm not sure"];
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    expect([...(await hint(start)).body.options].sort()).toEqual(['Because it compounds', "I'm not sure"].sort());
  });
});

it('presents the planned question when it comes with suggested answers', async () => {
  const start = await lessonTurn(ctx, { topicSlug: 'demo' });
  const second = await answer(start, 'Because it compounds'); // next: the follow-up, which has answers
  await answer(second, 'A savings account'); // next: the application, which has none
  const prompts = ctx.getAdapterCalls().filter((system) => system.includes('## Current Step:'));
  expect(prompts[0]).toContain('Do not ask a question. The web lesson presents');
  expect(second.body.reply).toBe(`Good.\n\n${PLAN.followUp}`);
  expect(prompts[1]).not.toMatch(/Ask the next question as the lesson plan words it/);
});

describe('Game Theory lesson 1 (#352)', () => {
  const topicSlug = 'game-theory';
  const highway = 'Is merging onto an empty highway still a game?';
  const highwayOptions = ['No, nobody else affects the outcome', 'Yes, driving has rules', 'Yes, merging has risks', "I'm not sure"];
  const transfer = 'Two coffee shops set their prices. This is a game because ___';

  beforeEach(async () => {
    const curriculum = JSON.parse(fs.readFileSync(new URL('../skills/tutor/domains/game-theory/curriculum.json', import.meta.url), 'utf8'));
    ctx.state.readCurriculum = () => curriculum;
    plan = {
      goal: 'Spot strategic interactions',
      diagnostic: 'What makes a situation a game?',
      followUp: highway,
      followUpOptions: highwayOptions,
      application: transfer,
    };
    const adapter = await ctx.getAdapter();
    // Replay the failure when the tutor is instructed to probe before the next prompt.
    adapter.generate.mockImplementation(async (system) => {
      if (system.startsWith('Give one short Socratic hint')) return { text: 'Consider the other driver.' };
      if (!system.includes('## Current Step:')) return { text: JSON.stringify(plan) };
      const grade = '<assessment>{"score":1}</assessment>\n';
      if (system.includes('## Current Step: diagnostic')) {
        const probe = system.includes('Were you reasoning that out or guessing?') ? '\n\nWere you reasoning that out or guessing?' : '';
        const question = system.includes('web lesson presents') ? '' : '\n\n' + highway;
        return { text: '<assessment>{"score":0.8}</assessment>\nA game involves choices that affect each other.' + probe + question };
      }
      if (system.includes('## Current Step: followUp')) {
        const probe = system.includes('How confident are you in that?') ? '\n\nHow confident are you in that? 1-5' : '';
        return { text: grade + 'On an empty highway you are the only decision maker.' + probe + '\n\n' + transfer };
      }
      return { text: grade + 'Right. Each shop’s payoff depends on both prices.' };
    });
  });

  it('asks the highway question openly and reveals its matching choices after a hint', async () => {
    const start = await lessonTurn(ctx, { topicSlug });
    expect(start.body.lesson).toMatchObject({ day: 1, title: "What makes a situation a 'game'?" });
    const second = await answer(start, 'It depends on what the other player does.', topicSlug);
    expect(second.body.reply).toBe('A game involves choices that affect each other.\n\n' + highway);
    expect(second.body.options).toBeUndefined();
    const revealed = await hint(second, topicSlug);
    expect([...revealed.body.options].sort()).toEqual([...highwayOptions].sort());
    expect((await lessonTurn(ctx, { topicSlug })).body).toMatchObject({
      resumed: true, step: second.body.step, reply: second.body.reply, options: revealed.body.options,
    });
  });

  it('plans one answerable prompt per step and ties the options to that prompt', async () => {
    await lessonTurn(ctx, { topicSlug });
    expect(ctx.getAdapterCalls()[0]).toContain('Write exactly one answerable prompt per step.');
    expect(ctx.getAdapterCalls()[0]).toContain('Each suggested answer must directly answer that step’s prompt.');
  });

  it('presents the free-form transfer exercise by itself and closes after its answer', async () => {
    const start = await lessonTurn(ctx, { topicSlug });
    const second = await answer(start, 'It depends on what the other player does.', topicSlug);
    const third = await answer(second, highwayOptions[0], topicSlug);
    expect(third.body.reply).toBe('On an empty highway you are the only decision maker.\n\n' + transfer);
    expect(third.body.options).toBeUndefined();
    expect(third.body.done).toBe(false);
    const final = await answer(third, 'Each shop’s profits depend on the price at both shops.', topicSlug);
    expect(final.body).toMatchObject({ done: true, reply: 'Right. Each shop’s payoff depends on both prices.' });
  });
});

describe('the lesson plan', () => {
  const system = buildLessonPlanPrompt(new Map(), { lesson: 1, title: 't', concepts: ['c'] }).system;
  it('asks for answers to the checking questions, built from the misconceptions', () => {
    for (const key of ['retrievalOptions', 'diagnosticOptions', 'followUpOptions']) expect(system).toContain(`"${key}"`);
    expect(system).toMatch(/drawn from the commonMisconceptions/);
  });
  it('keeps the application step free-form', () => {
    expect(system).not.toContain('"applicationOptions"');
    expect(system).toMatch(/application step stays free-form/i);
  });
  it('requests a key for each set of suggested answers (#255)', () => {
    expect(system).toContain('"answerKeys"');
    expect(system).toContain('"correctIndex"');
    expect(system).toContain('"misconceptions"');
  });
});

describe('grading a tapped answer (#255)', () => {
  const label = 'Confuses speed with compounding';
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    plan.commonMisconceptions = [{ theyProbablyThink: label }];
    plan.answerKeys = { diagnostic: { correctIndex: 2, misconceptions: { 0: 0, 1: 0 } } };
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['Because it compounds', 1, undefined, 'Give an example of alpha'],
    ['Because it is fast', 0, label, PLAN.diagnostic],
    ["I'm not sure — explain it to me", 0, undefined, PLAN.followUp],
  ])('uses the saved key after shuffling and resuming (%s)', async (answer, score, misconception, next) => {
    const start = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
    const revealed = await hint({ body: start });
    const resumed = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
    expect(resumed.options).toEqual(revealed.body.options);
    expect(resumed).not.toHaveProperty('answerKeys');
    expect(resumed).not.toHaveProperty('settledAnswerKeys');
    const result = await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: resumed.lessonId, step: resumed.step, answer, choice: resumed.options.indexOf(answer),
    });
    if (score) expect(result.body.reply).toContain('Good.');
    expect(result.body.reply).toContain(next);
    expect(result.body.reply).not.toContain('<assessment>');
    const active = await ctx.state.readKV('web_lesson:demo');
    expect(active.assessments[0].score).toBe(score);
    expect(active.assessments[0].misconception).toBe(misconception);
    expect(active.history.at(-1).content).toContain(`"score":${score}`);
    const calls = ctx.getAdapterCalls();
    expect(calls).toHaveLength(misconception ? 4 : 3);
    expect(calls[2].includes('<assessment>{"understanding"')).toBe(!!misconception);
    if (misconception) expect(calls[2]).toContain(misconception);
    if (!score && !misconception) expect(calls[2]).toContain('worked example');
    expect(ctx.state.recordLearningEvents.mock.calls.at(-1)[0][0].data).toMatchObject({
      grade: score, answered_by: 'button', assisted: true, ...(misconception && { misconception }),
    });
  });

  it.each([
    ['no key', () => delete plan.answerKeys, true],
    ['escape marked correct', () => { plan.answerKeys.diagnostic.correctIndex = 3; }, true],
    ['missing distractor', () => delete plan.answerKeys.diagnostic.misconceptions[1], true],
    ['unknown misconception', () => { plan.answerKeys.diagnostic.misconceptions[1] = 10; }, true],
    ['duplicate options', () => { plan.diagnosticOptions[1] = plan.diagnosticOptions[0]; }, true],
    ['typed option text', () => {}, false],
  ])('uses model grading with %s', async (_case, setup, tap) => {
    setup();
    const start = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
    const answer = 'Because it compounds';
    const revealed = tap ? await hint({ body: start }) : null;
    await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: start.lessonId, step: start.step, answer,
      choice: tap ? revealed.body.options.indexOf(answer) : null,
    });
    const active = await ctx.state.readKV('web_lesson:demo');
    expect(active.assessments[0].score).toBe(0.8);
    expect(ctx.getAdapterCalls().at(-1)).toContain('<assessment>');
    if (tap) {
      expect(active.plan).not.toHaveProperty('answerKeys');
      expect(active.plan).not.toHaveProperty('settledAnswerKeys');
    }
    if (!tap) expect(ctx.state.recordLearningEvents.mock.calls.at(-1)[0][0].data.answered_by).toBe('typed');
  });

  it('rejects a tap whose text differs from the current option before calling the model', async () => {
    const start = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
    const result = await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: start.lessonId, step: start.step, answer: 'Invented answer', choice: 0,
    });
    expect(result.status).toBe(400);
    expect(ctx.getAdapterCalls()).toHaveLength(1);
  });

  it('appends the keyed follow-up as planned and grades it on its own key', async () => {
    plan.answerKeys.followUp = { correctIndex: 0, misconceptions: { 1: 0 } };
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    const diagnostic = await answer(start, 'Typed diagnostic');
    expect(diagnostic.body.reply).toContain(PLAN.followUp);
    const revealed = await hint(diagnostic);
    const result = await lessonTurn(ctx, {
      topicSlug: 'demo', lessonId: start.body.lessonId, step: diagnostic.body.step,
      answer: 'A savings account', choice: revealed.body.options.indexOf('A savings account'),
    });
    expect(result.body.options).toBeUndefined();
    const active = await ctx.state.readKV('web_lesson:demo');
    expect(active.assessments.map(({ step, score }) => [step, score])).toEqual([['diagnostic', 0.8], ['followUp', 1]]);
  });
});
