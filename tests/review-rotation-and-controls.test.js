import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { dueConcepts } from '../lib/core/spaced-repetition.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';

describe('multi-topic spaced-repetition review rotation', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  const records = {
    'econ::a1': { topic: 'econ', concept: 'a1', next_review: '2026-12-18', streak: 0 },
    'econ::a2': { topic: 'econ', concept: 'a2', next_review: '2026-12-19', streak: 0 },
    'econ::a3': { topic: 'econ', concept: 'a3', next_review: '2026-12-20', streak: 0 },
    'chem::b1': { topic: 'chem', concept: 'b1', next_review: '2026-12-21', streak: 1 },
    'chem::b2': { topic: 'chem', concept: 'b2', next_review: '2026-12-22', streak: 0 },
    'music::c1': { topic: 'music', concept: 'c1', next_review: '2026-12-23', streak: 2 },
  };

  it('rotates round-robin across all topics with due concepts when diversify is true', () => {
    const due = dueConcepts(records, { limit: 3, now, timeZone: 'UTC', diversify: true });
    expect(due.map((r) => `${r.topic}:${r.concept}`)).toEqual(['econ:a1', 'chem:b1', 'music:c1']);

    const dueFive = dueConcepts(records, { limit: 5, now, timeZone: 'UTC', diversify: true });
    expect(dueFive.map((r) => `${r.topic}:${r.concept}`)).toEqual(['econ:a1', 'chem:b1', 'music:c1', 'econ:a2', 'chem:b2']);
  });

  it('still fills the full limit when only one topic has due concepts', () => {
    const singleTopic = {
      'econ::a1': records['econ::a1'],
      'econ::a2': records['econ::a2'],
      'econ::a3': records['econ::a3'],
    };
    const due = dueConcepts(singleTopic, { limit: 3, now, timeZone: 'UTC', diversify: true });
    expect(due.map((r) => r.concept)).toEqual(['a1', 'a2', 'a3']);
  });

  it('respects explicit topicSlug filtering even when diversify is true', () => {
    const due = dueConcepts(records, { topicSlug: 'chem', limit: 3, now, timeZone: 'UTC', diversify: true });
    expect(due.map((r) => r.concept)).toEqual(['b1', 'b2']);
  });
});

describe('bare and punctuated skip / go deeper control commands in lessonTurn', () => {
  let root, store, adapter, ctx;

  beforeEach(() => {
    vi.stubEnv('OPENTUTOR_DATA_DIR', '');
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-controls-'));
    const dir = path.join(root, 'skills', 'tutor', 'domains', 'demo');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
      topic: 'Demo',
      lessons: [{ lesson: 1, module: 'Basics', title: 'L1', concepts: ['alpha'], status: 'pending' }],
    }));
    store = new TutorStore(root);
    adapter = {
      generate: vi.fn(async (system) => {
        if (!system.includes('## Current Step:')) {
          return {
            text: JSON.stringify({
              goal: 'Understand alpha',
              diagnostic: 'What is alpha?',
              scaffolding: 'Think of a simple case of alpha.',
              followUp: 'Give an example of alpha.',
              application: 'Apply alpha.',
              commonMisconceptions: [],
            }),
          };
        }
        return { text: '<assessment>{"score":0.1}</assessment>\nGraded as wrong answer.' };
      }),
    };
    ctx = { state: store, getAdapter: async () => adapter, skills: new Map() };
  });

  afterEach(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it.each(['skip', 'Skip.', 'skip!', 'move on!'])('handles "%s" as a skip control without grading it as a wrong answer', async (input) => {
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    const callsBefore = adapter.generate.mock.calls.length;
    const next = await lessonTurn(ctx, {
      topicSlug: 'demo',
      answer: input,
      lessonId: start.body.lessonId,
      step: start.body.step,
      revision: start.body.revision,
    });
    expect(next.status).toBe(200);
    expect(next.body.step).toBe(1);
    expect(next.body.reply).toContain('Give an example of alpha.');
    expect(adapter.generate.mock.calls.length).toBe(callsBefore);
  });

  it.each(['go deeper', 'Go deeper!', 'go   deeper.', 'explain more?'])('handles "%s" as a go-deeper control without grading it as a wrong answer', async (input) => {
    const start = await lessonTurn(ctx, { topicSlug: 'demo' });
    const callsBefore = adapter.generate.mock.calls.length;
    const deeper = await lessonTurn(ctx, {
      topicSlug: 'demo',
      answer: input,
      lessonId: start.body.lessonId,
      step: start.body.step,
      revision: start.body.revision,
    });
    expect(deeper.status).toBe(200);
    expect(deeper.body.canGoDeeper).toBe(false);
    expect(deeper.body.reply).toContain('Think of a simple case of alpha.');
    expect(adapter.generate.mock.calls.length).toBe(callsBefore);
  });
});
