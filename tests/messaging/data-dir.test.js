import { vi, describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Under OPENTUTOR_DATA_DIR (npm run bot:test) the lesson planner and the Phase B pipeline must use
// the same tree as the rest of the bot, never the repo's skills/tutor/domains or workspace (#315).
// config.js, both state modules and the prompts are real; the LLM, research and pipeline are not.

const DATA_DIR = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-datadir-'));
  process.env.OPENTUTOR_DATA_DIR = dir;
  return dir;
});

vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../api/_lib/init.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getAdapter: () => ({ generate }),
}));
vi.mock('../../platforms/messaging/logger.js', () => {
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  return { log, logger: log, runWithReqId: (fn) => fn() };
});
vi.mock('../../lib/core/research.js', () => ({
  researchTopic: vi.fn(async () => ({})),
  formatResearchContext: vi.fn(() => ''),
  verifyUrls: vi.fn(),
}));
// Records the state it is handed and writes nothing, so a regression cannot dirty the repo.
const pipelineStates = [];
vi.mock('../../lib/core/pipeline.js', () => ({
  CurriculumPipeline: class {
    constructor({ state }) { pipelineStates.push(state); }
    async run() { return { curriculum: { lessons: [] }, iterations: 1, approved: true }; }
  },
}));

const { generate } = await import('../../platforms/messaging/claude.js');
const { PATHS } = await import('../../platforms/messaging/config.js');
const { deliverNextLesson } = await import('../../platforms/messaging/lesson.js');
const { enrichExistingTopic } = await import('../../platforms/messaging/curriculum.js');

const TOPIC = 'data-dir-only-topic';
const topicDir = path.join(DATA_DIR, 'domains', TOPIC);
fs.mkdirSync(topicDir, { recursive: true });
fs.writeFileSync(path.join(topicDir, 'curriculum.json'), JSON.stringify({
  topic: 'Data Dir Topic', slug: TOPIC,
  lessons: [{ lesson: 1, title: 'First', concepts: ['alpha'], status: 'pending' }],
}));
for (const name of ['teacher.md', 'teaching-notes.md', 'concept-map.md']) {
  fs.writeFileSync(path.join(topicDir, name), `marker from the data dir: ${name}\n`);
}
fs.writeFileSync(PATHS.user, 'marker from the data dir: USER.md\n');

afterAll(() => {
  delete process.env.OPENTUTOR_DATA_DIR;
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

describe('the bot under OPENTUTOR_DATA_DIR', () => {
  it('plans a lesson from the domain files and profile in the data dir', async () => {
    generate.mockResolvedValue({ text: '{}' });
    await deliverNextLesson(TOPIC, 42, { sendMessage: vi.fn(), sendTyping: vi.fn() }, new Map());

    const [system] = generate.mock.calls[0];
    for (const name of ['teacher.md', 'teaching-notes.md', 'concept-map.md', 'USER.md']) {
      expect(system).toContain(`marker from the data dir: ${name}`);
    }
  });

  it('hands the Phase B pipeline a state rooted in the data dir', async () => {
    await enrichExistingTopic(TOPIC, {});

    expect(pipelineStates).toHaveLength(1);
    expect(pipelineStates[0].paths).toMatchObject({
      domains: PATHS.domains,
      workspace: PATHS.workspace,
      progress: PATHS.progress,
      user: PATHS.user,
      memory: PATHS.memory,
      sessions: PATHS.sessions,
    });
  });
});
