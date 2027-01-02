import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { keepVerifiedExplainer, explainerHasPrompt } from '../lib/core/content/links.js';
import { buildLessonPlanPrompt, buildSocraticResponsePrompt, buildTransferReviewPrompt } from '../lib/core/prompts.js';
import { conceptKey, registerConcepts } from '../lib/core/spaced-repetition.js';

const EXPLAINER = {
  paragraph: 'A Nash equilibrium holds when no player can improve their payoff by switching alone.',
  keyPoints: [
    'Every player treats the other choices as fixed.',
    'Mutual stability does not guarantee the best joint outcome.',
    'Dominant strategies are a special case of Nash equilibrium.',
  ],
  watchOut: 'Stability is not optimality: both players can end up worse off than cooperating.',
};

describe('agentic concept cards and explanatory delivery (#693)', () => {
  it('validates optional watchOut on explainer cards without dropping valid cards when watchOut asks a question', async () => {
    const kept = await keepVerifiedExplainer(EXPLAINER);
    expect(kept).toEqual(EXPLAINER);

    const stripped = await keepVerifiedExplainer({
      ...EXPLAINER,
      watchOut: 'Can you spot why both players defect?',
    });
    expect(stripped).toEqual({ paragraph: EXPLAINER.paragraph, keyPoints: EXPLAINER.keyPoints });
    expect(stripped.watchOut).toBeUndefined();

    expect(explainerHasPrompt({ ...EXPLAINER, watchOut: 'Why would a player switch?' })).toBe(true);
    expect(explainerHasPrompt(EXPLAINER)).toBe(false);
  });

  it('validates optional workedExample steps without dropping valid cards when workedExample is malformed or asks a question (#709)', async () => {
    const workedExample = {
      title: 'Checking a 2×2 café pricing game',
      steps: [
        { label: 'Setup', body: 'Both cafés price at $4 and earn $200 each; undercutting alone earns $260.' },
        { label: 'Unilateral switch', body: 'If Café A cuts to $3 while Café B stays at $4, A gains $60.' },
        { label: 'Conclusion', body: '($4, $4) is unstable, so both end up at $3 where neither gains by moving alone.' },
      ],
    };
    const kept = await keepVerifiedExplainer({ ...EXPLAINER, workedExample });
    expect(kept).toEqual({ ...EXPLAINER, workedExample });
    expect(explainerHasPrompt({ ...EXPLAINER, workedExample })).toBe(false);

    // A step containing a question is stripped without dropping the Concept Card.
    const withQuestion = {
      ...workedExample,
      steps: [workedExample.steps[0], { label: 'Check', body: 'Would Café A switch to $3?' }],
    };
    const stripped = await keepVerifiedExplainer({ ...EXPLAINER, workedExample: withQuestion });
    expect(stripped).toEqual(EXPLAINER);
    expect(stripped.workedExample).toBeUndefined();
    expect(explainerHasPrompt({ ...EXPLAINER, workedExample: withQuestion })).toBe(true);

    // Fewer than 2 steps or control characters are also stripped cleanly.
    const tooShort = await keepVerifiedExplainer({ ...EXPLAINER, workedExample: { title: 'Short', steps: [workedExample.steps[0]] } });
    expect(tooShort.workedExample).toBeUndefined();
    const withControl = await keepVerifiedExplainer({ ...EXPLAINER, workedExample: { ...workedExample, title: 'Line1\nLine2' } });
    expect(withControl.workedExample).toBeUndefined();
  });

  it('asks for concept-card explainers in web planner and transfer reviews, and adds explanatory depth on web Socratic turns', () => {
    const planPrompt = buildLessonPlanPrompt(new Map(), { lesson: 1, title: 'Nash', concepts: ['Nash equilibrium'] }, { web: true }).system;
    expect(planPrompt).toContain('"watchOut"');
    expect(planPrompt).toContain('"workedExample"');
    expect(planPrompt).toContain('Back-of-card worked explanation');

    const reviewPrompt = buildTransferReviewPrompt('Nash equilibrium', { course: 'Game Theory' }).system;
    expect(reviewPrompt).toContain('"explainer"');
    expect(reviewPrompt).toContain('"watchOut"');
    expect(reviewPrompt).toContain('"workedExample"');
    expect(reviewPrompt).toContain('"diagnosticOptions"');

    const socraticNoCard = buildSocraticResponsePrompt({ goal: 'g' }, 'my answer', 'followUp', '', { markdown: true }).system;
    expect(socraticNoCard).toContain('## Explanatory depth');

    const socraticWithCard = buildSocraticResponsePrompt({ goal: 'g' }, 'my answer', 'scenario', '', { markdown: true, explainer: EXPLAINER }).system;
    expect(socraticWithCard).toContain(EXPLAINER.watchOut);
    expect(socraticWithCard).toContain('concept card below supplies the core explanation');
  });

  describe('lessonTurn concept cards, retention schedules, and memory cards', () => {
    let root, store;

    beforeEach(() => {
      vi.stubEnv('OPENTUTOR_DATA_DIR', '');
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-cards-'));
      store = new TutorStore(root);
    });

    afterEach(() => {
      store.close();
      fs.rmSync(root, { recursive: true, force: true });
      vi.unstubAllEnvs();
    });

    it.each([
      ['real-world', { scenario: 'Two shops set prices simultaneously. What happens?', application: 'Apply to airlines.', explainer: EXPLAINER }],
      ['teach-back', { teachBack: 'Explain Nash equilibrium to a friend.', probe: 'Refine your explanation.', explainer: EXPLAINER }],
      ['question', { challenge: 'Find the equilibrium in this 2x2 payoff matrix.', retry: 'Try checking unilateral switches.', explainer: EXPLAINER }],
    ])('reveals Concept Card after first attempt and returns retention + memoryCard on completion for %s lessons', async (type, plan) => {
      store.writeCurriculum('demo', {
        topic: 'Game Theory',
        lessons: [{ day: 1, title: 'Nash Equilibrium', module: 'Basics', concepts: ['Nash equilibrium', 'best response'], type }],
      });
      const adapter = {
        generate: vi.fn(async (system) => (system.includes('## Current Step:')
          ? { text: '<assessment>{"score":0.9}</assessment>\nGood reasoning on unilateral switches.' }
          : { text: JSON.stringify(plan) })),
      };
      const ctx = { state: store, skills: new Map(), getAdapter: async () => adapter };

      const start = await lessonTurn(ctx, { topicSlug: 'demo' });
      expect(start.status).toBe(200);
      expect(start.body.explainer).toBeUndefined();

      const mid = await lessonTurn(ctx, { topicSlug: 'demo', answer: 'Neither player gains by moving alone.' });
      expect(mid.status).toBe(200);
      expect(mid.body.done).toBe(false);
      expect(mid.body.explainer).toEqual(EXPLAINER);

      const resumed = await lessonTurn(ctx, { topicSlug: 'demo' });
      expect(resumed.body).toMatchObject({ resumed: true, explainer: EXPLAINER });

      const done = await lessonTurn(ctx, { topicSlug: 'demo', answer: 'Airlines match each other and lock into low fares.' });
      expect(done.status).toBe(200);
      expect(done.body.done).toBe(true);
      expect(done.body.explainer).toBeUndefined();
      expect(done.body.memoryCard).toMatchObject({
        title: 'Nash Equilibrium',
        concepts: ['Nash equilibrium', 'best response'],
        paragraph: EXPLAINER.paragraph,
        keyPoints: EXPLAINER.keyPoints,
        watchOut: EXPLAINER.watchOut,
      });
      expect(done.body.retention).toEqual([
        expect.objectContaining({ concept: 'Nash equilibrium', status: 'new', interval: 1, reps: 0 }),
        expect.objectContaining({ concept: 'best response', status: 'new', interval: 1, reps: 0 }),
      ]);
    });

    it('delivers Concept Card and updated SM-2 retention schedule on scheduled transfer reviews', async () => {
      store.writeCurriculum('demo', {
        topic: 'Game Theory',
        lessons: [{ day: 1, title: 'Nash Equilibrium', module: 'Basics', concepts: ['Nash equilibrium'], status: 'completed' }],
      });
      store.updateProgress((p) => {
        p.active_topics = ['demo'];
        p.spaced_repetition = registerConcepts({}, 'demo', ['Nash equilibrium'], '2026-01-01');
        const key = conceptKey('demo', 'Nash equilibrium');
        p.spaced_repetition[key].reps = 1;
        p.spaced_repetition[key].streak = 1;
        p.spaced_repetition[key].interval = 1;
        p.spaced_repetition[key].next_review = '2026-01-02';
      });
      const reviewPlan = {
        goal: 'Spot when a market outcome is a Nash equilibrium.',
        diagnostic: 'Two coffee carts split a block. Neither gains by moving. Why is that stable?',
        explainer: EXPLAINER,
        followUp: 'What if moving closer took 70% of customers?',
        application: 'Compare that to two rival ad budgets.',
        commonMisconceptions: ['Assuming equilibrium means maximum joint profit'],
        diagnosticOptions: ['No unilateral switch pays off', 'Both maximize total profit', 'Prices are identical', "I don't remember"],
      };
      const adapter = {
        generate: vi.fn(async (system) => (system.includes('## Current Step:')
          ? { text: '<assessment>{"score":0.95}</assessment>\nClear transfer of the equilibrium test.' }
          : { text: JSON.stringify(reviewPlan) })),
      };
      const ctx = { state: store, skills: new Map(), getAdapter: async () => adapter };

      const opened = await lessonTurn(ctx, { topicSlug: 'demo', review: true });
      expect(opened.status).toBe(200);
      expect(opened.body.lesson.review).toBe(true);
      expect(opened.body.explainer).toBeUndefined();

      const step1 = await lessonTurn(ctx, { topicSlug: 'demo', answer: 'Neither cart improves by moving alone.' });
      expect(step1.body.explainer).toEqual(EXPLAINER);

      const step2 = await lessonTurn(ctx, { topicSlug: 'demo', answer: 'Then moving breaks equilibrium because one gains.' });
      expect(step2.body.explainer).toBeUndefined();

      const finished = await lessonTurn(ctx, { topicSlug: 'demo', answer: 'Both firms overspend on ads because cutting alone loses share.' });
      expect(finished.body.done).toBe(true);
      expect(finished.body.memoryCard).toMatchObject({
        review: true,
        paragraph: EXPLAINER.paragraph,
        watchOut: EXPLAINER.watchOut,
      });
      expect(finished.body.retention).toEqual([
        expect.objectContaining({
          concept: 'Nash equilibrium',
          status: 'learning',
          interval: 3,
          reps: 2,
          streak: 2,
          quality: 'easy',
        }),
      ]);
    });

    it('omits retention and memoryCard when all questions are skipped', async () => {
      store.writeCurriculum('demo', {
        topic: 'Game Theory',
        lessons: [{ day: 1, title: 'Nash Equilibrium', module: 'Basics', concepts: ['Nash equilibrium'], type: 'real-world' }],
      });
      const plan = { scenario: 'Two shops set prices.', application: 'Apply to airlines.', explainer: EXPLAINER };
      const adapter = { generate: vi.fn(async () => ({ text: JSON.stringify(plan) })) };
      const ctx = { state: store, skills: new Map(), getAdapter: async () => adapter };

      await lessonTurn(ctx, { topicSlug: 'demo' });
      await lessonTurn(ctx, { topicSlug: 'demo', answer: 'skip' });
      const done = await lessonTurn(ctx, { topicSlug: 'demo', answer: 'skip' });
      expect(done.body.done).toBe(true);
      expect(done.body.skipped).toBe(true);
      expect(done.body.retention).toBeUndefined();
      expect(done.body.memoryCard).toBeUndefined();
    });

    it('derives retention status from the preserved newer SM-2 record instead of an obsolete retest quality', async () => {
      const { completeLesson } = await import('../lib/core/lesson-completion.js');
      store.writeCurriculum('demo', {
        topic: 'Game Theory',
        lessons: [{ day: 2, title: 'Dominance', module: 'Basics', concepts: ['dominance'], status: 'pending' }],
      });
      const earlier = Date.parse('2026-06-01T10:00:00Z');
      const newer = Date.parse('2026-06-02T10:00:00Z');
      store.updateProgress((p) => {
        p.active_topics = ['demo'];
        p.spaced_repetition = registerConcepts({}, 'demo', ['Nash equilibrium'], '2026-05-01');
        const key = conceptKey('demo', 'Nash equilibrium');
        p.spaced_repetition[key].reps = 5;
        p.spaced_repetition[key].streak = 5;
        p.spaced_repetition[key].interval = 21;
        p.spaced_repetition[key].next_review = '2026-06-23';
        p.spaced_repetition[key].reviewed_at = newer;
        p.spaced_repetition[key].last_retest_id = 'newer-review-id';
      });

      const completed = await completeLesson({
        state: store,
        topicSlug: 'demo',
        lesson: { day: 2, lesson: 2, title: 'Dominance', concepts: ['dominance'] },
        session: {
          id: 'older-attempt-id',
          history: [{ role: 'user', content: 'My answer' }],
          assessments: [{ step: 'diagnostic', score: 0.9 }],
          retrievalReview: { concept: 'Nash equilibrium', quality: 'wrong', answeredAt: earlier },
        },
        answeredAt: newer,
      });

      const nash = completed.retention.find((r) => r.concept === 'Nash equilibrium');
      expect(nash).toMatchObject({ status: 'mastered', interval: 21, reps: 5, streak: 5 });
      expect(nash.quality).toBeUndefined();
    });

    it('calibrates concept schedules idempotently with Again/Hard/Good/Easy without inflating reps (#697)', async () => {
      const { adjustConceptSchedule, recordReviewResult } = await import('../lib/core/spaced-repetition.js');
      const records = registerConcepts({}, 'demo', ['Nash equilibrium'], '2026-06-01');
      const key = conceptKey('demo', 'Nash equilibrium');

      // On a fresh concept (interval=1, reps=0), toggling ratings re-computes from the same baseline.
      const easy = adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'easy', { lessonId: 'l1', now: '2026-06-01' });
      expect(easy).toMatchObject({ concept: 'Nash equilibrium', interval: 5, nextReview: '2026-06-06', reps: 0, rating: 'easy' });

      const good = adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'good', { lessonId: 'l1', now: '2026-06-01' });
      expect(good).toMatchObject({ interval: 3, nextReview: '2026-06-04', reps: 0, rating: 'good' });

      const again = adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'again', { lessonId: 'l1', now: '2026-06-01' });
      expect(again).toMatchObject({ status: 'relearning', interval: 1, nextReview: '2026-06-02', reps: 0, streak: 0, rating: 'again' });

      // Clicking Easy again on the same lessonId produces the exact same 5-day interval (no compounding).
      const easyAgain = adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'easy', { lessonId: 'l1', now: '2026-06-01' });
      expect(easyAgain).toMatchObject({ interval: 5, nextReview: '2026-06-06', reps: 0, rating: 'easy' });

      // A later real review clears calibration_base, invalidates earlier lessonIds, and starts a fresh baseline.
      recordReviewResult(records, 'demo', 'Nash equilibrium', 'wrong', '2026-06-06');
      expect(records[key].calibration_base).toBeUndefined();
      expect(records[key].reps).toBe(1);
      expect(records[key].streak).toBe(0);
      expect(records[key].interval).toBe(1);

      // Clicking Easy on the superseded l1 card must NOT overwrite the newer failed review!
      const staleClick = adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'easy', { lessonId: 'l1', now: '2026-06-06' });
      expect(staleClick).toEqual({ stale: true });
      expect(records[key].interval).toBe(1);
      expect(records[key].streak).toBe(0);

      // Once completeLesson stamps the new review's lessonId ('rev2'), calibrating 'rev2' works as expected.
      records[key].last_lesson_id = 'rev2';
      records[key].interval = 8;
      records[key].streak = 3;
      expect(adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'good', { lessonId: 'rev2', now: '2026-06-06' })).toMatchObject({ interval: 8 });
      expect(adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'hard', { lessonId: 'rev2', now: '2026-06-06' })).toMatchObject({ interval: 5 });
      expect(adjustConceptSchedule(records, 'demo', 'Nash equilibrium', 'easy', { lessonId: 'rev2', now: '2026-06-06' })).toMatchObject({ interval: 12 });
    });

    it('handles rateRecall in lessonTurn with strict validation, stale-card rejection, and atomic persistence (#697)', async () => {
      const { recordReviewResult } = await import('../lib/core/spaced-repetition.js');
      store.updateProgress((p) => {
        p.active_topics = ['demo'];
        p.spaced_repetition = registerConcepts({}, 'demo', ['Nash equilibrium'], '2026-06-01');
      });
      const ctx = { state: store, skills: new Map(), getAdapter: async () => { throw new Error('no model needed'); } };

      const conflict = await lessonTurn(ctx, { topicSlug: 'demo', review: true, rateRecall: { concept: 'Nash equilibrium', rating: 'easy' } });
      expect(conflict.status).toBe(400);

      const badRating = await lessonTurn(ctx, { topicSlug: 'demo', rateRecall: { concept: 'Nash equilibrium', rating: 'perfect' } });
      expect(badRating.status).toBe(400);

      const missing = await lessonTurn(ctx, { topicSlug: 'demo', rateRecall: { concept: 'Unknown concept', rating: 'good' } });
      expect(missing.status).toBe(404);

      const ok = await lessonTurn(ctx, { topicSlug: 'demo', rateRecall: { concept: 'Nash equilibrium', rating: 'easy', lessonId: 'l1' } });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({
        ok: true,
        retention: { concept: 'Nash equilibrium', interval: 5, rating: 'easy' },
      });
      const saved = store.readProgress().spaced_repetition[conceptKey('demo', 'Nash equilibrium')];
      expect(saved.interval).toBe(5);

      // A newer failed review in another tab supersedes l1; re-clicking l1 returns 409 stale and preserves streak 0.
      store.updateProgress((p) => {
        recordReviewResult(p.spaced_repetition, 'demo', 'Nash equilibrium', 'wrong', '2026-06-02');
      });
      const superseded = await lessonTurn(ctx, { topicSlug: 'demo', rateRecall: { concept: 'Nash equilibrium', rating: 'easy', lessonId: 'l1' } });
      expect(superseded.status).toBe(409);
      expect(superseded.body.stale).toBe(true);
      const preserved = store.readProgress().spaced_repetition[conceptKey('demo', 'Nash equilibrium')];
      expect(preserved.interval).toBe(1);
      expect(preserved.streak).toBe(0);
    });

    it('launches a targeted due concept when reviewConcept is passed, rejects stale targets with 409, and exposes active memoryDeck in progressView (#697)', async () => {
      const { progressView } = await import('../lib/core/reporting/progress-stats.js');
      store.writeCurriculum('demo', {
        topic: 'Game Theory',
        lessons: [{ day: 1, title: 'Foundations', module: 'Basics', concepts: ['Nash equilibrium', 'Pareto efficiency'], status: 'completed' }],
      });
      store.updateProgress((p) => {
        p.active_topics = ['demo'];
        p.spaced_repetition = {
          ...registerConcepts({}, 'demo', ['Nash equilibrium', 'Pareto efficiency'], '2026-01-01'),
          ...registerConcepts({}, 'archived', ['Old concept'], '2025-01-01'),
        };
        p.spaced_repetition[conceptKey('demo', 'Nash equilibrium')].next_review = '2026-01-02';
        p.spaced_repetition[conceptKey('demo', 'Pareto efficiency')].next_review = '2026-01-05';
        p.spaced_repetition[conceptKey('archived', 'Old concept')].next_review = '2025-01-02';
      });

      const view = await progressView(store, 'UTC', Date.parse('2026-06-01T12:00:00Z'));
      expect(view.memoryDeck).toMatchObject({ total: 2, due: 2, mastered: 0 });
      expect(view.memoryDeck.dueCards.map((c) => [c.topicSlug, c.topic, c.concept])).toEqual([
        ['demo', 'Game Theory', 'Nash equilibrium'],
        ['demo', 'Game Theory', 'Pareto efficiency'],
      ]);

      const reviewPlan = {
        goal: 'Apply Pareto efficiency.',
        diagnostic: 'When can one person be made better off without hurting another?',
        explainer: EXPLAINER,
        followUp: 'How does that differ from Nash equilibrium?',
        application: 'Compare two trade outcomes.',
      };
      const adapter = { generate: vi.fn(async () => ({ text: JSON.stringify(reviewPlan) })) };
      const ctx = { state: store, skills: new Map(), getAdapter: async () => adapter };

      const badTarget = await lessonTurn(ctx, { topicSlug: 'demo', review: true, reviewConcept: '   ' });
      expect(badTarget.status).toBe(400);

      // Requesting a concept that is no longer due returns 409 stale without calling the planner or opening another concept.
      const staleTarget = await lessonTurn(ctx, { topicSlug: 'demo', review: true, reviewConcept: 'Already reviewed concept' });
      expect(staleTarget.status).toBe(409);
      expect(staleTarget.body.stale).toBe(true);
      expect(adapter.generate).not.toHaveBeenCalled();

      // Even though Nash equilibrium is more overdue, requesting Pareto efficiency opens Pareto efficiency.
      const opened = await lessonTurn(ctx, { topicSlug: 'demo', review: true, reviewConcept: 'Pareto efficiency' });
      expect(opened.status).toBe(200);
      expect(opened.body.lesson.title).toBe('Review: Pareto efficiency');
      expect(opened.body.lesson.concepts).toEqual(['Pareto efficiency']);
    });
  });
});
