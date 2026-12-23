import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { buildLessonPlanPrompt, buildSocraticResponsePrompt, selectLivelyStyle } from '../lib/core/prompts.js';

describe('lively lesson thinking hooks (#623)', () => {
  it('rotates predict-reveal, catch-the-tutor, and earned-callback cleanly across lessons', () => {
    expect(selectLivelyStyle({ lesson: { lesson: 1 }, type: 'mini-lesson' })).toBe('predict-reveal');
    expect(selectLivelyStyle({ lesson: { lesson: 2 }, type: 'mini-lesson' })).toBe('catch-the-tutor');
    expect(selectLivelyStyle({ lesson: { lesson: 3 }, type: 'mini-lesson', hasRetest: true })).toBe('earned-callback');
    expect(selectLivelyStyle({ lesson: { lesson: 3 }, type: 'mini-lesson', hasRetest: false })).toBe('predict-reveal');
    expect(selectLivelyStyle({ lesson: { lesson: 1, livelyStyle: 'catch-the-tutor' }, type: 'mini-lesson' })).toBe('catch-the-tutor');
    expect(selectLivelyStyle({ lesson: { lesson: 1 }, type: 'review' })).toBeNull();
    expect(selectLivelyStyle({ lesson: { lesson: 1 }, type: 'resource-drop' })).toBeNull();
    expect(selectLivelyStyle({ lesson: { lesson: 1 }, type: 'mini-lesson', hasScene: true })).toBeNull();
  });

  it('injects the selected Thinking Hook into buildLessonPlanPrompt and reveal cue into buildSocraticResponsePrompt', () => {
    const predictPrompt = buildLessonPlanPrompt(new Map(), { lesson: 1, title: 'L1', concepts: ['alpha'] }, { web: true }).system;
    expect(predictPrompt).toContain('## Thinking Hook (Predict, then reveal)');
    expect(predictPrompt).toContain('"predictReveal": true');

    const catchPrompt = buildLessonPlanPrompt(new Map(), { lesson: 2, title: 'L2', concepts: ['beta'] }, { web: true }).system;
    expect(catchPrompt).toContain('## Thinking Hook (Catch the tutor)');

    const callbackPrompt = buildLessonPlanPrompt(new Map(), { lesson: 3, title: 'L3', concepts: ['gamma'] }, { web: true, priorConcept: 'alpha' }).system;
    expect(callbackPrompt).toContain('## Thinking Hook (Earned callback)');

    const revealReply = buildSocraticResponsePrompt(
      { diagnostic: 'Predict what happens.', predictReveal: true },
      'It doubles',
      'diagnostic',
      '',
    ).system;
    expect(revealReply).toContain('committed to a prediction: reveal what actually happens');
  });

  describe('predict-then-reveal upfront choice buttons in lessonTurn', () => {
    let root, store;

    beforeEach(() => {
      vi.stubEnv('OPENTUTOR_DATA_DIR', '');
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-lively-'));
      const dir = path.join(root, 'skills', 'tutor', 'domains', 'demo');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
        topic: 'Demo',
        lessons: [{ lesson: 1, module: 'Basics', title: 'Prediction lab', concepts: ['alpha'], status: 'pending' }],
      }));
      store = new TutorStore(root);
    });

    afterEach(() => {
      store.close();
      fs.rmSync(root, { recursive: true, force: true });
      vi.unstubAllEnvs();
    });

    it('surfaces diagnosticOptions immediately when plan.predictReveal is true and routes taps through choice', async () => {
      const plan = {
        goal: 'Predict alpha behavior',
        predictReveal: true,
        diagnostic: 'Before we explain it: what happens when you double X?',
        diagnosticOptions: ['It doubles', 'It quadruples', 'It stays flat', "I'm not sure"],
        followUp: 'Why did that happen?',
        application: 'Apply it to a new case.',
        commonMisconceptions: [],
      };
      const adapter = {
        generate: vi.fn(async (system) => (system.includes('## Current Step:')
          ? { text: '<assessment>{"score":0.9}</assessment>\nIt actually quadruples because of the square law.' }
          : { text: JSON.stringify(plan) })),
      };
      const ctx = { state: store, getAdapter: async () => adapter, skills: new Map() };

      const start = await lessonTurn(ctx, { topicSlug: 'demo' });
      expect(start.body.options).toBeDefined();
      expect([...start.body.options].sort()).toEqual([...plan.diagnosticOptions].sort());

      const idx = start.body.options.indexOf('It quadruples');
      const next = await lessonTurn(ctx, {
        topicSlug: 'demo',
        answer: 'It quadruples',
        choice: idx,
        lessonId: start.body.lessonId,
        step: start.body.step,
        revision: start.body.revision,
      });
      expect(next.status).toBe(200);
      expect(next.body.reply).toContain('quadruples');
    });
  });
});
