import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TutorStore } from '../lib/core/store.js';
import { applyDirectives, evaluatePractice, formatPracticeFeedback, parseDirectives, parseGateBlock, reviewLesson } from '../lib/core/deliberate-practice.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { markdownToTelegramHTML } from '../platforms/messaging/markdown.js';

const PLAN = {
  goal: 'Master the gated concept',
  diagnostic: 'Explain arrow notation.',
  followUp: 'Give a charge-balanced example.',
  application: 'Apply it to a new substrate.',
  commonMisconceptions: [],
};

describe('mastery gates (#620) — evaluatePractice', () => {
  it('opens a BLOCK immediately when a gated concept scores below threshold (no 5-lesson wait)', () => {
    const curriculum = {
      topic: 'Organic Chemistry',
      lessons: [
        {
          lesson: 1,
          status: 'completed',
          engagement: 'partial',
          concepts: ['arrow notation', 'pKa reasoning'],
          gate: { id: 'G1', concepts: ['arrow notation', 'pKa reasoning'], pass: '3 consecutive mechanisms' },
        },
        { lesson: 2, status: 'pending', concepts: ['next'] },
      ],
    };
    const learning = '## Concept scores\n- [1,[["arrow notation",0.2],["pKa reasoning",0.9]]]';
    const result = evaluatePractice(learning, curriculum, '');
    const blocks = result.directives.filter((d) => d.type === 'BLOCK');
    expect(blocks).toEqual([
      expect.objectContaining({
        type: 'BLOCK',
        target: 'arrow notation',
        priority: 'critical',
        reason: expect.stringContaining('Mastery gate G1'),
      }),
    ]);
    // Round-trip through markdown serialization & parsing
    const md = formatPracticeFeedback(result, 'Organic Chemistry');
    expect(parseDirectives(md).filter((d) => d.type === 'BLOCK')).toEqual([
      expect.objectContaining({
        type: 'BLOCK',
        target: 'arrow notation',
        reason: expect.stringContaining('3 consecutive mechanisms'),
      }),
    ]);
  });

  it('opens a BLOCK immediately when a gated lesson fails or is skipped without per-concept scores', () => {
    for (const engagement of ['incorrect', 'partial', 'assisted', 'skipped']) {
      const curriculum = {
        topic: 'Demo',
        lessons: [
          {
            lesson: 1,
            status: 'completed',
            engagement,
            concepts: ['alpha', 'beta'],
            gate: { id: 'G1', concepts: ['alpha', 'beta'] },
          },
          { lesson: 2, status: 'pending', concepts: ['gamma'] },
        ],
      };
      const result = evaluatePractice('', curriculum, '');
      const blocks = result.directives.filter((d) => d.type === 'BLOCK');
      expect(blocks, `engagement=${engagement}`).toHaveLength(1);
      expect(blocks[0].target).toBe('alpha');
    }
  });

  it('does not block when a gated lesson passes cleanly', () => {
    const curriculum = {
      topic: 'Demo',
      lessons: [
        {
          lesson: 1,
          status: 'completed',
          engagement: 'correct',
          concepts: ['alpha', 'beta'],
          gate: { id: 'G1', concepts: ['alpha', 'beta'] },
        },
        { lesson: 2, status: 'pending', concepts: ['gamma'] },
      ],
    };
    const learning = '## Concept scores\n- [1,[["alpha",0.85],["beta",0.9]]]';
    const result = evaluatePractice(learning, curriculum, '');
    expect(result.directives.filter((d) => d.type === 'BLOCK')).toEqual([]);
  });

  it('respects custom minScore on a gate and clears once retested', () => {
    const curriculum = {
      topic: 'Demo',
      lessons: [
        {
          lesson: 1,
          status: 'completed',
          engagement: 'correct',
          concepts: ['alpha'],
          gate: { id: 'G1', minScore: 0.85 },
        },
        { lesson: 2, status: 'pending', concepts: ['beta'] },
      ],
    };
    const learning = '## Concept scores\n- [1,[["alpha",0.75]]]';
    expect(evaluatePractice(learning, curriculum, '').directives.filter((d) => d.type === 'BLOCK').map((d) => d.target))
      .toEqual(['alpha']);
    expect(evaluatePractice(learning, curriculum, '', { alpha: { at: 1, passed: true } }).directives.filter((d) => d.type === 'BLOCK'))
      .toEqual([]);
  });

  it('blocks on an earlier shaky concept named by a gate even if the gated lesson itself only scored other concepts', () => {
    const curriculum = {
      topic: 'Demo',
      lessons: [
        { lesson: 1, status: 'completed', engagement: 'incorrect', concepts: ['pKa reasoning'] },
        {
          lesson: 2,
          status: 'completed',
          engagement: 'correct',
          concepts: ['arrow notation', 'pKa reasoning'],
          gate: { id: 'G1', concepts: ['arrow notation', 'pKa reasoning'] },
        },
        { lesson: 3, status: 'pending', concepts: ['next'] },
      ],
    };
    const learning = '## Concept scores\n- [1,[["pKa reasoning",0.2]]]\n- [2,[["arrow notation",0.95]]]';
    const blocks = evaluatePractice(learning, curriculum, '').directives.filter((d) => d.type === 'BLOCK');
    expect(blocks.map((d) => d.target)).toEqual(['pKa reasoning']);
  });

  it('leaves ungated lessons on the existing 5-lesson staleness rule', () => {
    const curriculum = {
      topic: 'Demo',
      lessons: [
        { lesson: 1, status: 'completed', engagement: 'incorrect', concepts: ['alpha'] },
        { lesson: 2, status: 'pending', concepts: ['beta'] },
      ],
    };
    const learning = '## Concept scores\n- [1,[["alpha",0.2]]]';
    expect(evaluatePractice(learning, curriculum, '').directives.filter((d) => d.type === 'BLOCK')).toEqual([]);
  });

  it('parses gate metadata from BLOCK directives and surfaces it in reviewLesson and applyDirectives', () => {
    const gateDirective = {
      type: 'BLOCK',
      priority: 'critical',
      target: 'arrow notation',
      reason: 'Mastery gate G1 not passed for "arrow notation" (3 consecutive mechanisms)',
    };
    const stalenessDirective = {
      type: 'BLOCK',
      priority: 'critical',
      target: 'alpha',
      reason: 'BLOCK advancement until "alpha" is retested — 5 lessons without addressing it',
    };

    const parsed = parseGateBlock(gateDirective);
    expect(parsed).toEqual({ concept: 'arrow notation', id: 'G1', pass: '3 consecutive mechanisms' });
    expect(parseGateBlock(stalenessDirective)).toBeNull();
    expect(parseGateBlock({ type: 'REVISIT', target: 'alpha', reason: gateDirective.reason })).toBeNull();

    expect(applyDirectives([gateDirective]).blockedGate).toEqual(parsed);
    expect(applyDirectives([stalenessDirective]).blockedGate).toBeNull();

    expect(reviewLesson('arrow notation', parsed).plan).toMatchObject({
      goal: 'Pass Gate G1: 3 consecutive mechanisms',
      concept: 'Mastery gate check (Gate G1): 3 consecutive mechanisms',
    });
    expect(reviewLesson('alpha').plan.goal).toBe('Demonstrate solid understanding of alpha');
  });

  it('ships machine-readable gates G1-G6 on organic-chemistry curriculum', () => {
    const file = path.resolve('skills/tutor/domains/organic-chemistry/curriculum.json');
    const curriculum = JSON.parse(fs.readFileSync(file, 'utf8'));
    const gated = curriculum.lessons.filter((l) => l.gate).map((l) => [l.lesson, l.gate.id]);
    expect(gated).toEqual([
      [7, 'G1'],
      [13, 'G2'],
      [26, 'G3'],
      [38, 'G4'],
      [42, 'G5'],
      [49, 'G6'],
    ]);
  });
});

describe('mastery gates (#620) — end-to-end lessonTurn enforcement and release', () => {
  let root, store, adapter, score, ctx;

  beforeEach(() => {
    vi.stubEnv('OPENTUTOR_DATA_DIR', '');
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-gate-'));
    const dir = path.join(root, 'skills', 'tutor', 'domains', 'chem');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
      topic: 'Chem',
      lessons: [
        {
          lesson: 1,
          module: 'Toolkit',
          title: 'Gate lesson',
          concepts: ['arrow notation'],
          gate: { id: 'G1', concepts: ['arrow notation'], pass: '3 consecutive mechanisms' },
          status: 'pending',
        },
        { lesson: 2, module: 'Toolkit', title: 'Next lesson', concepts: ['nucleophiles'], status: 'pending' },
      ],
    }));
    store = new TutorStore(root);
    score = 0.2;
    adapter = {
      generate: vi.fn(async (system) => {
        if (!system.includes('## Current Step:')) return { text: JSON.stringify(PLAN) };
        const s = system.includes('score is below 0.7') ? score : score;
        return { text: `<assessment>{"score":${s}}</assessment>\nNoted.` };
      }),
    };
    ctx = { state: store, getAdapter: vi.fn(async () => adapter), skills: new Map() };
  });

  afterEach(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  async function finishLesson() {
    let { body } = await lessonTurn(ctx, { topicSlug: 'chem' });
    for (let i = 0; i < 12; i++) {
      const turn = await lessonTurn(ctx, {
        topicSlug: 'chem',
        answer: `my answer ${i}`,
        lessonId: body.lessonId,
        step: body.step,
        revision: body.revision,
      });
      if (turn.body.done) return turn;
      body = turn.body;
    }
    throw new Error('lesson did not finish');
  }

  const blocks = () => parseDirectives(store.readDomainFile('chem', 'practice-feedback.md'))
    .filter((d) => d.type === 'BLOCK')
    .map((d) => d.target);

  it('blocks advancement right after a failed gated lesson and releases on a passed review retest', async () => {
    // 1. Fail gated lesson 1
    score = 0.2;
    await finishLesson();
    expect(blocks()).toEqual(['arrow notation']);

    // 2. Next start holds the student in a gate review surfacing gate id and pass criteria (Web & Telegram)
    const reviewStart = (await lessonTurn(ctx, { topicSlug: 'chem' })).body;
    expect(reviewStart.lesson).toMatchObject({
      review: true,
      title: 'Gate G1 review: arrow notation',
      gate: { id: 'G1', pass: '3 consecutive mechanisms' },
    });
    expect(reviewStart.note).toBe('Gate G1 check on arrow notation — pass this review to unlock the next lesson.');
    expect(reviewStart.reply).toContain('**Goal:** Pass Gate G1: 3 consecutive mechanisms');

    // Telegram shared-lesson delivery joins body.note + body.reply via markdownToTelegramHTML
    const telegramHtml = markdownToTelegramHTML([reviewStart.note, reviewStart.reply].join('\n\n'));
    expect(telegramHtml).toContain('Gate G1 check on arrow notation');
    expect(telegramHtml).toContain('Pass Gate G1: 3 consecutive mechanisms');

    // 3. Pass the review retest
    score = 0.9;
    await finishLesson();
    expect(blocks()).toEqual([]);

    // 4. Now the student advances to lesson 2
    const next = (await lessonTurn(ctx, { topicSlug: 'chem' })).body;
    expect(next.lesson).toMatchObject({ day: 2, title: 'Next lesson' });
  });
});
