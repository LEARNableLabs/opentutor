import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TutorStore } from '../../lib/core/store.js';

const { PATHS, researchTopic, startTelegram, describe: setDescriptions } = vi.hoisted(() => ({
  PATHS: {},
  researchTopic: vi.fn(),
  startTelegram: vi.fn(),
  describe: { calls: [], pending: null },
}));

vi.mock('../../platforms/messaging/config.js', () => ({ PATHS, TELEGRAM: {} }));
vi.mock('../../platforms/messaging/channels/telegram.js', () => ({
  TelegramChannel: class {
    registerCommands() {}
    setDescriptions() {
      setDescriptions.calls.push(startTelegram.mock.calls.length);
      return setDescriptions.pending ?? Promise.resolve();
    }
    async sendMessage() {}
    start() { startTelegram(); }
  },
}));
vi.mock('../../platforms/messaging/router.js', () => ({ route: vi.fn() }));
vi.mock('../../platforms/messaging/scheduler.js', async () => ({
  startGroupSchedulers: (await import('../../platforms/messaging/shared-group.js')).startGroupSchedulers,
  startScheduler: vi.fn(), stopScheduler: vi.fn(),
}));
vi.mock('../../platforms/messaging/context.js', () => ({ loadSkillFiles: () => new Map() }));
vi.mock('../../lib/core/research.js', () => ({
  researchTopic, formatResearchContext: () => '', verifyUrls: vi.fn(),
}));

const shipped = new URL('../../skills/tutor/domains/behavioral-economics/curriculum.json', import.meta.url);
let fixtureStore;
let botStore;

async function boot({ active = [], queued = [], requestedTopic } = {}) {
  vi.resetModules();
  startTelegram.mockClear();
  researchTopic.mockReset().mockImplementation(() => new Promise(() => {}));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-324-startup-'));
  vi.stubEnv('OPENTUTOR_DATA_DIR', root);
  const skills = path.join(root, 'skills', 'tutor');
  const workspace = path.join(root, 'workspace');
  Object.assign(PATHS, {
    root, skills, workspace, domains: path.join(skills, 'domains'),
    progress: path.join(workspace, 'tutor', 'progress.json'),
    user: path.join(workspace, 'USER.md'),
    sessions: path.join(workspace, 'sessions'),
  });
  for (const slug of ['behavioral-economics', 'custom']) {
    const directory = path.join(PATHS.domains, slug);
    fs.mkdirSync(directory, { recursive: true });
    const curriculum = path.join(directory, 'curriculum.json');
    if (slug === 'behavioral-economics') fs.copyFileSync(shipped, curriculum);
    else fs.writeFileSync(curriculum, '{"topic":"Custom","preliminary":true,"lessons":[]}');
  }
  fixtureStore = new TutorStore(root);
  fs.writeFileSync(PATHS.progress, JSON.stringify({ active_topics: active }));
  const jobIds = queued.map((slug) => {
    const id = fixtureStore.enqueueJob('pipeline', { slug, topic: requestedTopic || slug, level: 'beginner' });
    fixtureStore.startJob(id);
    return Number(id);
  });

  const on = process.on.bind(process);
  const signalHandlers = vi.spyOn(process, 'on').mockImplementation((event, handler) => (
    event === 'SIGINT' || event === 'SIGTERM' ? process : on(event, handler)
  ));
  try {
    ({ store: botStore } = await import('../../platforms/messaging/index.js'));
    await vi.dynamicImportSettled();
  } finally {
    signalHandlers.mockRestore();
  }
  return jobIds;
}

afterEach(() => {
  botStore?.close();
  fixtureStore?.close();
  fs.rmSync(PATHS.root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('Telegram pipeline startup (#324)', () => {
  it('keeps shipped preliminary content out of the job queue', async () => {
    await boot();
    expect(fixtureStore.getPendingJobs().map((job) => job.payload.slug)).toEqual([]);
    expect(researchTopic).not.toHaveBeenCalled();
  }, 15_000);

  it('retires a stale shipped job and starts an active orphan on this boot', async () => {
    await boot({ active: ['behavioral-economics', 'custom'], queued: ['behavioral-economics'] });
    expect(fixtureStore.getPendingJobs().map((job) => [job.payload.slug, job.status])).toEqual([['custom', 'running']]);
    expect(researchTopic).toHaveBeenCalledExactlyOnceWith('Custom', { level: 'intermediate' });
  });

  it.each([1, 2])('resumes one existing row per topic when %i were queued', async (count) => {
    const [firstId] = await boot({ active: ['custom'], queued: Array(count).fill('custom') });
    expect(fixtureStore.getPendingJobs().map((job) => [job.id, job.status])).toEqual([[firstId, 'running']]);
    expect(researchTopic).toHaveBeenCalledOnce();
  });

  it('resumes with the request from the durable job when the saved title differs', async () => {
    await boot({ queued: ['custom'], requestedTopic: 'Original custom topic' });
    expect(researchTopic).toHaveBeenCalledExactlyOnceWith('Original custom topic', { level: 'beginner' });
  });
});

it('starts polling without waiting for the bot descriptions (#623)', async () => {
  setDescriptions.calls = [];
  setDescriptions.pending = new Promise(() => {});
  try {
    await boot();
  } finally {
    setDescriptions.pending = null;
  }
  expect(startTelegram).toHaveBeenCalledOnce();
  expect(setDescriptions.calls).toEqual([1]);
});

it('starts Telegram with no groups directory', async () => {
  await boot();
  expect(fs.existsSync(path.join(PATHS.workspace, 'groups'))).toBe(false);
  expect(startTelegram).toHaveBeenCalledOnce();
});
