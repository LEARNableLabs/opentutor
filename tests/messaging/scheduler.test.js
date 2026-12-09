import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cron from 'node-cron';
import { expect, it, vi } from 'vitest';

it('delivers scheduled owner lessons and uses shared due concepts in the last slot', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-bot-scheduler-'));
  const progressFile = path.join(data, 'workspace/tutor/progress.json');
  const curriculumFile = path.join(data, 'domains/alpha/curriculum.json');
  const schedule = { times: ['09:00', '13:00'], timezone: 'UTC', paused: false };
  fs.mkdirSync(path.dirname(progressFile), { recursive: true });
  fs.mkdirSync(path.dirname(curriculumFile), { recursive: true });
  fs.writeFileSync(progressFile, JSON.stringify({ active_topics: [], history: [], schedule }));
  fs.writeFileSync(curriculumFile, JSON.stringify({
    topic: 'Alpha', slug: 'alpha',
    lessons: [{ lesson: 1, title: 'Alpha basics', concepts: ['alpha'], type: 'mini-lesson', status: 'pending' }],
  }));

  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
  vi.stubEnv('TELEGRAM_CHAT_ID', '11');
  vi.stubEnv('BOT_SHARED_LESSONS', '1');
  vi.stubEnv('OPENTUTOR_DATA_DIR', data);
  vi.stubEnv('OPENTUTOR_LLM', 'openai');
  vi.stubEnv('OPENAI_BASE_URL', 'http://test.invalid');
  vi.stubEnv('SUPABASE_URL', '');
  const plan = {
    goal: 'Explain alpha', diagnostic: 'Explain alpha?', followUp: 'Give an example.',
    application: 'Apply alpha.', commonMisconceptions: [],
  };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    choices: [{ message: { content: JSON.stringify(plan) } }],
  })));
  const cronSchedule = vi.spyOn(cron, 'schedule').mockImplementation(() => ({ stop: vi.fn() }));
  const { startScheduler, stopScheduler } = await import('../../platforms/messaging/scheduler.js');
  const { route } = await import('../../platforms/messaging/router.js');
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const channel = { sendMessage: vi.fn(), sendTyping: vi.fn() };
  const skills = new Map();

  try {
    startScheduler(schedule, channel, skills);
    const runSlot = cronSchedule.mock.calls[0][1];
    await route({ message: { chat: { id: 11 }, from: { id: 11 }, text: '/next alpha' } }, channel, skills);
    const state = await getSharedLessonState(11);
    expect(state.readProgress().active_topics).toEqual(['alpha']);
    expect(JSON.parse(fs.readFileSync(progressFile, 'utf8')).active_topics).toEqual([]);

    channel.sendMessage.mockClear();
    await runSlot();
    expect(channel.sendMessage).toHaveBeenCalledWith(
      11, expect.stringContaining('Explain alpha?'), expect.objectContaining({ buttons: expect.any(Array) }),
    );

    await state.updateProgress((p) => {
      p.spaced_repetition = { 'alpha::alpha': { topic: 'alpha', concept: 'alpha', next_review: '2020-01-01', reps: 0, streak: 0 } };
    });
    fetch.mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: 'What is alpha?' } }],
    }));
    channel.sendMessage.mockClear();
    await cronSchedule.mock.calls[1][1]();
    expect(channel.sendMessage).toHaveBeenCalledWith(
      11, '🔁 What is alpha?', expect.objectContaining({ buttons: expect.any(Array) }),
    );
  } finally {
    stopScheduler();
    cronSchedule.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(data, { recursive: true, force: true });
  }
});
