import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TutorState } from '../lib/core/state.js';
import { completeLesson } from '../lib/core/lesson-completion.js';
import { MODE_STEPS, selectMode } from '../lib/core/lesson-mode.js';
import { reviewLesson, parseDirectives, parseRetested } from '../lib/core/deliberate-practice.js';
import { buildStudentModel } from '../lib/core/student-model.js';

// #57: an agent running the skill has only prose to follow, while the web and the bot run
// lib/core. The two share learning.md and practice-feedback.md, so prose that drifts from the
// code gives a tutor that writes files the next lesson reads as empty.

const REFS = path.resolve('skills/tutor/references');
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '');
const loop = () => read(path.join(REFS, 'lesson-loop.md'));
const delivery = () => read(path.join(REFS, 'lesson-delivery.md'));
const skill = () => read(path.resolve('skills/tutor/SKILL.md'));

// The steps column of the row that starts with the mode's name.
function documentedSteps(markdown, mode) {
  const row = markdown.split('\n').find((line) => line.toLowerCase().startsWith(`| **${mode}**`));
  const cell = row?.split('|').find((c) => c.includes('→'));
  return [...(cell || '').matchAll(/`(\w+)`/g)].map((m) => m[1]);
}

const example = (name) => {
  const block = loop().match(new RegExp(`<!-- example: ${name} -->\\n\`\`\`\\w*\\n([\\s\\S]*?)\\n\`\`\``));
  return block?.[1] ?? '';
};

describe.each([['lesson-loop.md', loop], ['lesson-delivery.md', delivery]])('the modes in %s', (_, doc) => {
  it.each(Object.keys(MODE_STEPS))('lists the %s steps as lib/core names and orders them', (mode) => {
    expect(documentedSteps(doc(), mode)).toEqual(MODE_STEPS[mode]);
  });
});

describe('the mode rules the skill states', () => {
  const model = { recentAccuracy: 0.9, trend: 'improving', engagement: 'high' };

  it('state the thresholds selectMode uses', () => {
    expect(selectMode({ ...model, recentAccuracy: 0.86 }, {})).toBe('quick');
    expect(selectMode({ ...model, recentAccuracy: 0.85 }, {})).toBe('standard');
    expect(selectMode({ ...model, recentAccuracy: 0.29 }, {})).toBe('deep');
    expect(selectMode({ ...model, recentAccuracy: 0.3 }, {})).toBe('standard');
    expect(loop()).toContain('above 0.85');
    expect(loop()).toContain('below 0.3');
  });

  it('give a BLOCK the review lesson and its questions', () => {
    const { steps, plan } = reviewLesson('<concept>');
    expect(loop()).toContain(steps.map((s) => `\`${s}\``).join(' → '));
    for (const step of steps) expect(loop()).toContain(plan[step]);
    expect(loop()).toContain(plan.goal);
  });
});

// A standard lesson can open on retrieval, which is about an earlier concept: only the diagnostic
// answer says the student can do without more practice on today's.
describe.each([['lesson-loop.md', loop], ['lesson-delivery.md', delivery]])('shortening in %s', (_, doc) => {
  const rule = () => doc().split(/\n(?=- |#)/).find((item) => /^- .*skip\s+(the follow-up|`followUp`)/s.test(item)) ?? '';

  it('follows a strong diagnostic answer, never the retrieval answer', () => {
    expect(rule()).toMatch(/strong `diagnostic` answer/i);
    expect(rule()).toMatch(/strong `retrieval` answer skips nothing/i);
    expect(rule()).not.toMatch(/first answer/i);
  });
});

// The session behind the worked example in lesson-loop.md.
const LESSONS = [
  ['Players and payoffs', ['payoffs'], 'correct'],
  ['Never play this', ['dominated strategies'], 'correct'],
  ['Where nobody moves', ['Nash equilibrium'], 'incorrect'],
  ['Coin flips on purpose', ['mixed strategies'], 'correct'],
  ['Trees of choices', ['game trees'], 'correct'],
  ['Working backwards', ['backward induction'], 'correct'],
  ['Rivals side by side', ['best response', 'location games']],
  ['Playing it again', ['repeated games']],
];

const SESSION = {
  history: [
    ['It is where no player gains by changing alone.', 'Close. It also has to hold for every player at once.'],
    ['The middle, because each shop wins customers from the other side.', 'Yes: each move is a reply to the other.'],
    ['Neither moves again because any step away loses customers.', 'That is the resting point.'],
    ['They would spread out because competition pushes them apart.', 'Not here: with fixed prices, stepping apart gives customers away.'],
  ].flatMap(([said, reply]) => [{ role: 'user', content: said }, { role: 'assistant', content: reply }]),
  assessments: [
    { step: 'retrieval', score: 0.5 },
    { step: 'diagnostic', score: 0.8 },
    { step: 'followUp', score: 0.8 },
    { step: 'application', score: 0.3, confidence: 4 },
  ],
  retrievalConcept: 'Nash equilibrium',
  plan: { goal: 'Predict where two rival shops will open' },
};

// #512: The worked example's earlier miss needs concept evidence to drive a retest.
const PRIOR_SCORES = '## Concept scores\n- [3,[["Nash equilibrium",0.2]]]';

describe('the worked example', () => {
  let root;
  afterEach(() => {
    vi.useRealTimers();
    if (root) fs.rmSync(root, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  async function run() {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-skill-loop-'));
    const dir = path.join(root, 'skills', 'tutor', 'domains', 'game-theory');
    fs.mkdirSync(dir, { recursive: true });
    const lessons = LESSONS.map(([title, concepts], i) => ({
      lesson: i + 1, title, concepts, difficulty: 3, type: 'mini-lesson', module: 'Basics', status: 'pending',
    }));
    fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({ topic: 'Game Theory', lessons }));
    const state = new TutorState(root);
    LESSONS.forEach(([, , grade], i) => grade && state.markLessonComplete('game-theory', i + 1, grade));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-02T12:00:00Z'));
    state.writeDomainFile('game-theory', 'learning.md', PRIOR_SCORES);
    await completeLesson({ state, topicSlug: 'game-theory', lesson: lessons[6], session: structuredClone(SESSION) });
    return {
      state,
      learning: state.readDomainFile('game-theory', 'learning.md'),
      feedback: state.readDomainFile('game-theory', 'practice-feedback.md'),
    };
  }

  // The clock is the only part of either file that depends on where the test runs.
  const timeless = (text) => text.replace(/^(- \*\*Time:\*\*|Updated:).*$/gm, '$1 -').trim();

  it('shows learning.md exactly as lib/core writes it', async () => {
    const { learning } = await run();
    // #336: a lesson with no concept scores still gets a row saying when it was finished.
    const finished = (text) => text.replace(/^(- \[7,\[\],"1",null,)\d+\]$/m, '$1T]');
    expect(finished(timeless(learning))).toBe(`${timeless(example('learning.md'))}\n${PRIOR_SCORES}\n- [7,[],"1",null,T]`);
  });

  it('shows practice-feedback.md exactly as the practice rules write it', async () => {
    const { feedback } = await run();
    expect(timeless(example('practice-feedback.md'))).toBe(timeless(feedback));
  });

  it('is read back by lib/core, so the next hosted lesson can pick it up', async () => {
    const { state } = await run();
    const feedback = example('practice-feedback.md');
    const model = buildStudentModel(example('learning.md'), state.readCurriculum('game-theory'), '', parseRetested(feedback));
    expect(model.confidentlyWrong).toEqual(['best response', 'location games']);
    expect(model.engagement).toBe('high');
    expect(parseDirectives(feedback).map((d) => d.type)).toContain('REVISIT');
  });
});

describe('SKILL.md', () => {
  it('sends the agent to the loop, which reads both files before a lesson and writes them after', () => {
    expect(skill()).toContain('(references/lesson-loop.md)');
    expect(skill()).toMatch(/Before every lesson[^\n]*`practice-feedback\.md`[^\n]*`learning\.md`/);
    expect(skill()).toMatch(/After every lesson[^\n]*`learning\.md`[^\n]*`practice-feedback\.md`/);
  });

  it('names every step and every directive', () => {
    for (const step of new Set(Object.values(MODE_STEPS).flat())) expect(skill()).toContain(`\`${step}\``);
    for (const type of ['BLOCK', 'BUMP', 'DROP', 'VARY', 'REVISIT', 'GOAL']) expect(loop()).toContain(`**${type}**`);
  });
});
