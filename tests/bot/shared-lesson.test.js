import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { TutorStore } from '../../lib/core/store.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-shared-bot-'));
const workspace = path.join(data, 'workspace');
const slug = 'alpha';
const lesson = (day) => ({
  lesson: day, title: `Alpha ${day}`, concepts: ['alpha'], type: 'mini-lesson', status: 'pending',
});
function write(filename, content) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, typeof content === 'string' ? content : JSON.stringify(content));
}

vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
vi.stubEnv('TELEGRAM_CHAT_ID', '11');
vi.stubEnv('BOT_SHARED_LESSONS', '1');
vi.stubEnv('OPENTUTOR_DATA_DIR', data);
vi.stubEnv('OPENTUTOR_LLM', 'openai');
vi.stubEnv('OPENAI_BASE_URL', 'http://test.invalid');
vi.stubEnv('SUPABASE_URL', '');
write(path.join(workspace, 'USER.md'), 'Owner profile');
write(path.join(workspace, 'tutor/progress.json'), { active_topics: [slug], history: [], schedule: {} });
write(path.join(workspace, 'tutor/completions.json'), { alpha: { 1: { date: '2025-01-03', engagement: 'correct' } } });
write(path.join(workspace, 'tutor/domains/alpha/learning.md'), 'Owner learning log');
write(path.join(workspace, 'students/22/USER.md'), 'Second learner profile');
write(path.join(data, 'domains/alpha/curriculum.json'), { topic: 'Alpha', slug, lessons: [lesson(1), lesson(2), lesson(3)] });

const { route } = await import('../../scripts/bot/router.js');
const skills = new Map();
const message = (id, text, userId = id) => ({ message: { chat: { id }, from: { id: userId }, text } });
const tap = (id, data, userId = id) => ({
  callback_query: { id: 'test', data, from: { id: userId }, message: { chat: { id }, message_id: 1 } },
});
const plan = {
  goal: 'Explain alpha', diagnostic: 'Explain **alpha**?', diagnosticOptions: ['Right', 'Wrong', "I'm not sure"],
  commonMisconceptions: [{ theyProbablyThink: 'A misconception' }],
  answerKeys: { diagnostic: { correctIndex: 0, misconceptions: { 1: 0 } } },
  followUp: 'Example?', application: 'Apply alpha', scaffolding: 'Start with a smaller example.',
};

const model = vi.fn(async (_url, opts) => {
  const payload = JSON.parse(opts.body);
  const opening = payload.messages.at(-1).content.startsWith('Plan a Socratic lesson');
  const content = opening ? JSON.stringify(plan) : '<assessment>{"score":0,"understanding":"none"}</assessment>\n**Feedback**';
  return Response.json({ choices: [{ message: { content } }] });
});
vi.stubGlobal('fetch', model);

const channel = {
  sendMessage: vi.fn(), sendTyping: vi.fn(), answerCallback: vi.fn(), editMessageButtons: vi.fn(),
};
const lastReply = () => channel.sendMessage.mock.lastCall;
const buttons = () => lastReply()[2]?.buttons?.flat() || [];
const button = (label) => buttons().find(({ text }) => text === label).callback_data;

afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(data, { recursive: true, force: true });
});

it('uses the learner’s scoped profile and completion history, and keeps the configured owner unnamed', async () => {
  await route(message(11, '/next'), channel, skills);
  await route(message(22, '/next alpha'), channel, skills);
  const [owner, learner] = model.mock.calls.map(([, opts]) => JSON.parse(opts.body).messages);

  expect(owner.at(-1).content).toContain('Day 2');
  expect(owner[0].content).toContain('Owner profile');
  expect(learner.at(-1).content).toContain('Day 1');
  expect(learner[0].content).toContain('Second learner profile');
  expect(learner[0].content).not.toContain('Owner profile');
  expect(lastReply()).toEqual([22, expect.stringContaining('**alpha**'), expect.objectContaining({ markdown: true })]);

  const { getSharedLessonState } = await import('../../scripts/bot/shared-lesson-state.js');
  const root = await getSharedLessonState(11);
  const scoped = await getSharedLessonState(22);
  expect(root.userId).toBeNull();
  expect(scoped.userId).toBe('telegram-22');
  expect(root.readKV('user_profile')).toBe('Owner profile');
  expect(root.readDomainFile(slug, 'learning.md')).toBe('Owner learning log');
  expect(scoped.readKV('user_profile')).toBe('Second learner profile');
  expect(scoped.readDomainFile(slug, 'learning.md')).toBeNull();
});

it('keeps taps bound to the saved question and uses the shared key, completion and closing turn', async () => {
  await route(message(22, '/next alpha'), channel, skills);
  const old = button('Right');
  const other = button('Go deeper');
  expect(Buffer.byteLength(old)).toBeLessThanOrEqual(64);
  const count = model.mock.calls.length;
  await route(tap(22, old, 11), channel, skills);
  expect(model).toHaveBeenCalledTimes(count);

  await route(tap(22, other), channel, skills);
  expect(lastReply()[1]).toContain('Start with a smaller example.');
  await route(tap(22, old), channel, skills);
  expect(lastReply()[1]).toContain('That question has passed');
  expect(model).toHaveBeenCalledTimes(count);

  await route(message(22, 'An example'), channel, skills);
  const fresh = button('Right');
  await route(tap(22, fresh), channel, skills);
  const { getSharedLessonState } = await import('../../scripts/bot/shared-lesson-state.js');
  const state = await getSharedLessonState(22);
  const active = JSON.parse(state.readKV('web_lesson:alpha'));
  expect(active.assessments.find(({ step }) => step === 'diagnostic')?.score).toBe(1);
  expect(lastReply()[1]).toContain('**Feedback**');

  for (let i = 0; i < 5 && buttons().length; i++) {
    await route(message(22, 'A considered response'), channel, skills);
  }
  expect(lastReply()[2]).toEqual({ markdown: true });
  expect(state.getNextLesson(slug).lesson).toBe(2);
  expect(state.readProgress().history).toHaveLength(1);
  expect(state.readProgress().spaced_repetition['alpha::alpha'].reps).toBe(0);
  expect(state.readDomainFile(slug, 'learning.md')).toContain('diagnostic=1');
  expect(JSON.parse(fs.readFileSync(path.join(workspace, 'tutor/completions.json'))).alpha).toHaveProperty('1.engagement', 'correct');
});

it('retries an interrupted import and keeps existing store data and the original file profile', async () => {
  const { migrateBotLessonFiles } = await import('../../scripts/bot/shared-lesson-state.js');
  const root = new TutorStore(process.cwd());
  const state = root.forStudent('telegram-33');
  const legacy = path.join(workspace, 'students/33');
  write(path.join(legacy, 'USER.md'), 'Legacy profile');
  write(path.join(legacy, 'tutor/progress.json'), { active_topics: [slug], history: [] });
  write(path.join(legacy, 'tutor/completions.json'), { alpha: { 1: { date: '2024-06-07', engagement: 'partial' } } });
  write(path.join(legacy, 'tutor/domains/alpha/learning.md'), 'Legacy log');
  const writeDomain = vi.spyOn(state, 'writeDomainFile').mockImplementationOnce(() => {
    throw new Error('simulated disk error');
  });

  try {
    await expect(migrateBotLessonFiles(state, legacy)).rejects.toThrow('simulated disk error');
    expect(state.readKV('bot_lesson_files_v1')).toBeNull();
    expect(fs.readFileSync(path.join(legacy, 'USER.md'), 'utf8')).toBe('Legacy profile');
    await migrateBotLessonFiles(state, legacy);
    expect(state.readUser()).toBe('Legacy profile');
    expect(state.readDomainFile(slug, 'learning.md')).toBe('Legacy log');
    const destination = path.join(workspace, 'students/telegram-33/tutor/completions.json');
    expect(JSON.parse(fs.readFileSync(destination)).alpha['1']).toEqual({ date: '2024-06-07', engagement: 'partial' });

    state.writeUser('Updated profile');
    await migrateBotLessonFiles(state, legacy);
    expect(state.readUser()).toBe('Updated profile');
  } finally {
    writeDomain.mockRestore();
    root.close();
  }
});

it('records a due concept once when Telegram repeats the same retrieval turn', async () => {
  const { getSharedLessonState } = await import('../../scripts/bot/shared-lesson-state.js');
  const state = await getSharedLessonState(44);
  state.writeProgress({
    active_topics: [slug], history: [],
    spaced_repetition: { 'alpha::prior-concept': {
      topic: slug, concept: 'Prior concept', ease: 2.5, interval: 1, next_review: '2000-01-01', reps: 0, streak: 0,
    } },
  });
  await route(message(44, '/next'), channel, skills);
  expect(lastReply()[1]).toContain('what is Prior concept');
  const update = message(44, 'An incorrect recollection');
  await Promise.all([route(update, channel, skills), route(update, channel, skills)]);
  expect(state.readProgress().spaced_repetition['alpha::prior-concept']).toMatchObject({ reps: 1, ease: 2.3 });
});
