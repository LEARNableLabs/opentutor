import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TutorStore } from '../lib/core/store.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { completeLesson } from '../lib/core/lesson-completion.js';
import { buildStudentModel, formatStudentModel } from '../lib/core/student-model.js';
import { evaluatePractice, parseDirectives, formatPracticeFeedback } from '../lib/core/deliberate-practice.js';
import { progressView } from '../lib/core/progress-stats.js';
import { buildSocraticResponsePrompt } from '../lib/core/prompts.js';

// #210: the tutor asked how confident the student was, then threw the answer away.

const PLAN = {
  goal: 'Explain alpha', retrieval: null, diagnostic: 'Why does alpha matter?', followUp: 'Give an example of alpha.',
  application: 'Apply alpha somewhere new.', commonMisconceptions: [],
};

let root, state, ctx, scores;

beforeEach(() => {
  vi.stubEnv('OPENTUTOR_DATA_DIR', '');
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-confidence-'));
  const topicDir = path.join(root, 'skills', 'tutor', 'domains', 'demo');
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(path.join(topicDir, 'curriculum.json'), JSON.stringify({
    topic: 'Demo',
    lessons: ['alpha', 'beta', 'gamma'].map((concept, i) => ({ lesson: i + 1, module: 'Basics', title: `Lesson ${i + 1}`, concepts: [concept], status: 'pending' })),
  }));
  state = new TutorStore(root);
  scores = { diagnostic: 0.8, followUp: 1, application: 0.2, retrieval: 1 };
  const adapter = {
    generate: vi.fn(async (system) => {
      const step = system.match(/## Current Step: (\w+)/)?.[1];
      // A model that volunteers a rating of its own: on the web only the student's choice counts.
      const score = system.includes('score is below 0.7') ? 0.8 : scores[step];
      return { text: step ? `<assessment>{"score":${score},"confidence":2}</assessment>\nNoted.` : JSON.stringify(PLAN) };
    }),
  };
  ctx = { state, getAdapter: vi.fn(async () => adapter), skills: new Map() };
});

afterEach(() => {
  state.close();
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const turn = async (previous, extra) => (await lessonTurn(ctx, {
  topicSlug: 'demo', lessonId: previous.lessonId, step: previous.step, revision: previous.revision, answer: 'my answer', ...extra,
})).body;

async function finishApplication(question, extra) {
  const result = await turn(question, extra);
  return result.done ? result : turn(result, { answer: 'My improved answer' });
}

/** Run the open lesson to its application step. */
async function toApplication() {
  let body = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
  while (!body.askConfidence && body.step < body.totalSteps - 1) body = await turn(body);
  return body;
}

describe('the web lesson', () => {
  it('asks for confidence only with the application answer, before its feedback', async () => {
    const start = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
    expect(start.askConfidence).toBeUndefined();
    const second = await turn(start);
    expect(second.askConfidence).toBeUndefined();
    const third = await turn(second);
    expect(third.askConfidence).toBe(true);
    expect((await lessonTurn(ctx, { topicSlug: 'demo' })).body).toMatchObject({ resumed: true, askConfidence: true });
    expect((await finishApplication(third, { confidence: 5 })).askConfidence).toBeUndefined();
  });

  it('records the rating beside the step score and revisits the confidently wrong concept first', async () => {
    const last = await toApplication();
    expect((await finishApplication(last, { confidence: 5 })).done).toBe(true);
    const learning = state.readDomainFile('demo', 'learning.md');
    expect(learning).toContain('**Step scores:** diagnostic=0.8, followUp=1, application=0.2 (confidence 5/5)');
    expect(learning).toContain('- 5/5 scored 0.2 on ["alpha"]');
    // #210: A confident miss takes priority as a REVISIT.
    expect(parseDirectives(state.readDomainFile('demo', 'practice-feedback.md'))[0]).toMatchObject({ type: 'REVISIT', target: 'alpha' });
    await state.writeProgress({ active_topics: ['demo'], history: [] });
    expect((await progressView(state)).topics[0].calibration).toEqual({ count: 1, match: 20, tendency: 'over' });
  });

  it('keeps earlier ratings, and a passed retest ends the revisit', async () => {
    await finishApplication(await toApplication(), { confidence: 5 });
    scores.application = 1;
    const next = await toApplication();
    expect(next.totalSteps).toBe(4); // opens on the retest of alpha
    await finishApplication(next, { confidence: 4 });
    const learning = state.readDomainFile('demo', 'learning.md');
    expect(learning).toContain('- 5/5 scored 0.2 on []');
    expect(learning).toContain('- 4/5 scored 1 on ["beta"]');
    expect(parseDirectives(state.readDomainFile('demo', 'practice-feedback.md')).map((d) => d.type)).not.toContain('REVISIT');
    expect(buildStudentModel(learning, null, '').calibration.count).toBe(2);
  });

  it('keeps the ratings through a lesson answered without one', async () => {
    await finishApplication(await toApplication(), { confidence: 2 });
    await finishApplication(await toApplication());
    const learning = state.readDomainFile('demo', 'learning.md');
    expect(learning).toContain('- 2/5 scored 0.2 on ["alpha"]');
    expect(learning).not.toContain('(confidence'); // the model's own "confidence": 2 is not the student's
    expect(buildStudentModel(learning, null, '').calibration.count).toBe(1);
  });

  it.each([0, 6, 3.5, '4', true])('refuses the rating %j without spending a model call', async (confidence) => {
    const last = await toApplication();
    const calls = ctx.getAdapter.mock.calls.length;
    const { status } = await lessonTurn(ctx, { topicSlug: 'demo', lessonId: last.lessonId, step: last.step, answer: 'a', confidence });
    expect(status).toBe(400);
    expect(ctx.getAdapter.mock.calls).toHaveLength(calls);
  });

  it('ignores a rating sent with an earlier step', async () => {
    let body = (await lessonTurn(ctx, { topicSlug: 'demo' })).body;
    body = await turn(body, { confidence: 5 });
    body = await turn(body);
    await finishApplication(body);
    expect(state.readDomainFile('demo', 'learning.md')).not.toContain('Confidence ratings');
  });

  it('still saves the lesson when the earlier log cannot be read', async () => {
    const read = state.readDomainFile.bind(state);
    vi.spyOn(state, 'readDomainFile').mockImplementation((slug, file) => {
      if (file === 'learning.md') throw new Error('unreadable');
      return read(slug, file);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await completeLesson({ state, topicSlug: 'demo', lesson: { day: 1, title: 't', concepts: ['alpha'] }, session: { history: [], assessments: [{ step: 'application', score: 0, confidence: 4 }] } });
    expect(read('demo', 'learning.md')).toContain('- 4/5 scored 0 on ["alpha"]');
  });
});

const log = (...ratings) => `## Confidence ratings\n${ratings.map(([c, s, concepts = []]) => `- ${c}/5 scored ${s} on ${JSON.stringify(concepts)}`).join('\n')}\n`;

describe('calibration', () => {
  it('has none to show without ratings', () => {
    expect(buildStudentModel('', null, '').calibration).toBeNull();
  });

  it.each([
    [[[5, 1], [1, 0]], { count: 2, match: 100, tendency: 'even' }],
    [[[5, 0], [4, 0.5]], { count: 2, match: 38, tendency: 'over' }],
    [[[1, 1], [2, 1]], { count: 2, match: 13, tendency: 'under' }],
  ])('compares confidence with score: %j', (ratings, expected) => {
    expect(buildStudentModel(log(...ratings), null, '').calibration).toEqual(expected);
  });

  it('counts the last ten, so improvement shows', () => {
    const ratings = [...Array(5).fill([5, 0]), ...Array(10).fill([5, 1])];
    expect(buildStudentModel(log(...ratings), null, '').calibration).toEqual({ count: 10, match: 100, tendency: 'even' });
  });

  it('tells the lesson planner', () => {
    expect(formatStudentModel(buildStudentModel(log([5, 0, ['alpha']]), null, ''))).toContain('Confidently wrong:** alpha');
  });

  // Sure is 4 or 5; wrong is under 0.4, as a lesson grade counts it. The newest rating of a concept wins.
  it('names a concept confidently wrong by its latest rating', () => {
    const md = log([5, 0, ['old']], [4, 0.3, ['alpha']], [3, 0, ['unsure']], [5, 0.4, ['partial']], [2, 0, ['old']], [5, 0.1, ['newest']]);
    expect(buildStudentModel(md, null, '').confidentlyWrong).toEqual(['newest', 'alpha']);
  });

  it('puts confidently wrong concepts ahead of stale shaky ones, three at most', () => {
    const lessons = ['stale1', 'stale2', 'x', 'y', 'z'].map((c, i) => ({ day: i + 1, status: 'completed', engagement: i < 2 ? 'incorrect' : 'correct', concepts: [c] }));
    const curriculum = { lessons };
    const md = log([5, 0, ['y']], [4, 0, ['z']]) + '## Concept scores\n- [1,[["stale1",0.1]]]\n- [2,[["stale2",0.1]]]';
    const evaluation = evaluatePractice(md, curriculum, '');
    const parsed = parseDirectives(formatPracticeFeedback(evaluation, 'Demo'));
    expect(parsed.filter((d) => d.type === 'REVISIT').map((d) => d.target)).toEqual(['z', 'y', 'stale1']);
  });
});

describe('the tutor prompt', () => {
  it('records a stated rating in the Telegram assessment and asks it with the next answer', () => {
    const { system } = buildSocraticResponsePrompt(PLAN, 'a', 'followUp', '', { nextStep: 'application' });
    expect(system).toContain('"confidence":null');
    expect(system).toContain('Ask them to add to their next answer how sure they are of it, 1-5.');
    expect(system).not.toContain('How confident are you in that?');
  });

  it('leaves the web turn to one question (#352)', () => {
    const { system } = buildSocraticResponsePrompt(PLAN, 'a', 'followUp', '', { markdown: true, nextStep: 'application' });
    expect(system).not.toContain('how sure they are');
    expect(system).not.toContain('"confidence"');
  });
});
