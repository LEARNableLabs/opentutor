import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../lib/core/store.js';
import { changeLearnerRecord, describeLearner, formatLearner } from '../lib/core/learner-record.js';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { DIMENSIONS, RUBRIC, judgeLesson } from '../scripts/eval-lessons/judge.js';
import { stubAdapter } from '../scripts/eval-lessons/stub.js';

describe('eval-lessons charm dimension (#623)', () => {
  it('includes charm in RUBRIC and DIMENSIONS and scores it via judgeLesson', async () => {
    expect(DIMENSIONS).toContain('charm');
    expect(RUBRIC.charm).toMatch(/concrete hook/i);
    expect(RUBRIC.charm).toMatch(/praise padding/i);

    const { scores } = await judgeLesson({
      adapter: stubAdapter,
      teachingMethod: 'Keep lessons warm and concise.',
      lesson: { title: 'Test lesson' },
      persona: 'strong',
      transcript: [
        { role: 'tutor', text: 'What happens if both players defect?' },
        { role: 'student', text: 'They both end up worse off than cooperating.' },
        { role: 'tutor', text: 'Exactly — you nailed the Prisoner’s Dilemma.' },
      ],
      ended: true,
      resources: [],
    });
    expect(scores.charm).toEqual({ score: 3, reason: 'Stub verdict.' });
  });
});

describe('interest rotation and group-chat privacy (#623)', () => {
  let root, store;

  beforeEach(() => {
    vi.stubEnv('OPENTUTOR_DATA_DIR', '');
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-interests-rot-'));
    const dir = path.join(root, 'skills', 'tutor', 'domains', 'demo');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'curriculum.json'), JSON.stringify({
      topic: 'Demo',
      lessons: [
        { lesson: 1, module: 'Basics', title: 'L1', concepts: ['alpha'], status: 'pending' },
      ],
    }));
    store = new TutorStore(root);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('rotates which interest leads formatLearner across completed lessons', () => {
    const baseRecord = {
      observations: [],
      context: [
        { text: 'Builds robot arms' },
        { text: 'Bakes sourdough bread' },
        { text: 'Plays jazz piano' },
      ],
    };

    const orderAt = (n) => {
      const record = { ...baseRecord, observations: Array.from({ length: n }, (_, i) => ({ topic: `t${i}` })) };
      return formatLearner(describeLearner(record)).filter((l) => l.startsWith('  - "'));
    };

    expect(orderAt(0)).toEqual(['  - "Builds robot arms"', '  - "Bakes sourdough bread"', '  - "Plays jazz piano"']);
    expect(orderAt(1)).toEqual(['  - "Bakes sourdough bread"', '  - "Plays jazz piano"', '  - "Builds robot arms"']);
    expect(orderAt(2)).toEqual(['  - "Plays jazz piano"', '  - "Builds robot arms"', '  - "Bakes sourdough bread"']);
    expect(orderAt(3)).toEqual(['  - "Builds robot arms"', '  - "Bakes sourdough bread"', '  - "Plays jazz piano"']);
  });

  it('excludes private interests from the planner prompt in Telegram group lessons', async () => {
    await changeLearnerRecord(store, (record) => ({
      ...record,
      context: [{ text: 'Secret hobby: competitive bonsai', at: new Date().toISOString() }],
    }));

    const prompts = [];
    const adapter = {
      generate: vi.fn(async (system) => {
        prompts.push(system);
        return {
          text: JSON.stringify({
            goal: 'Understand alpha',
            diagnostic: 'What is alpha?',
            followUp: 'Give an example.',
            application: 'Apply alpha.',
            commonMisconceptions: [],
          }),
        };
      }),
    };
    const ctx = { state: store, getAdapter: async () => adapter, skills: new Map() };

    // Group lesson: private interest must NOT appear in planner prompt
    await lessonTurn(ctx, { topicSlug: 'demo' }, { surface: 'telegram', telegramGroupId: -100987 });
    expect(prompts.at(-1)).not.toContain('competitive bonsai');

    // Clear active lesson and start a private lesson: private interest SHOULD appear
    store.deleteKV('web_lesson:demo');
    await lessonTurn(ctx, { topicSlug: 'demo' }, { surface: 'telegram' });
    expect(prompts.at(-1)).toContain('competitive bonsai');
  });
});
