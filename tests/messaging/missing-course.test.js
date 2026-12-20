import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cron from 'node-cron';
import { afterAll, expect, it, vi } from 'vitest';

// #626: a scheduled or /next lesson for a topic with no course used to reach the student as the
// API's bare "No curriculum" error, and the scheduler logged it as a delivery.
const fake = vi.hoisted(() => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  logger.child = () => logger;
  return logger;
});
vi.mock('../../platforms/messaging/logger.js', async (importOriginal) => ({
  ...await importOriginal(), log: fake, logger: fake,
}));
// The build itself is curriculum.js's to test; here, only that the tap asks for it.
vi.mock('../../platforms/messaging/curriculum.js', async (importOriginal) => ({
  ...await importOriginal(),
  generateAndRegisterTopic: vi.fn(async () => ({ slug: 'why-some-infinities-are-bigger-than-others', intro: 'Starter intro' })),
}));

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-missing-course-'));
const progressFile = path.join(data, 'workspace/tutor/progress.json');
const slug = 'why-some-infinities-are-bigger-than-others';
const schedule = { times: ['09:00', '13:00', '19:00'], timezone: 'UTC', paused: false };
fs.mkdirSync(path.dirname(progressFile), { recursive: true });
fs.writeFileSync(progressFile, JSON.stringify({ active_topics: [slug, 'alpha'], history: [], schedule }));
fs.mkdirSync(path.join(data, 'domains/alpha'), { recursive: true });
fs.writeFileSync(path.join(data, 'domains/alpha/curriculum.json'), JSON.stringify({
  topic: 'Alpha', slug: 'alpha',
  lessons: [{ lesson: 1, title: 'Alpha basics', concepts: ['alpha'], type: 'mini-lesson', status: 'pending' }],
}));

vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
vi.stubEnv('TELEGRAM_CHAT_ID', '11');
vi.stubEnv('OPENTUTOR_DATA_DIR', data);
vi.stubEnv('OPENTUTOR_LLM', 'openai');
vi.stubEnv('OPENAI_BASE_URL', 'http://test.invalid');
vi.stubEnv('SUPABASE_URL', '');
// No model call is needed to say a course is missing.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
const cronSchedule = vi.spyOn(cron, 'schedule').mockImplementation(() => ({ stop: vi.fn() }));
const { startScheduler, stopScheduler } = await import('../../platforms/messaging/scheduler.js');
const { route } = await import('../../platforms/messaging/router.js');
const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
const { generateAndRegisterTopic } = await import('../../platforms/messaging/curriculum.js');

const channel = { sendMessage: vi.fn(), sendTyping: vi.fn(), answerCallback: vi.fn(), editMessageButtons: vi.fn() };
const skills = new Map();
const sent = () => channel.sendMessage.mock.calls;
const warnings = (msg) => fake.warn.mock.calls.filter(([, m]) => m === msg).map(([fields]) => fields);
const tap = (data) => route({
  callback_query: { id: 'cb', data, from: { id: 11 }, message: { chat: { id: 11 }, message_id: 5 } },
}, channel, skills);

startScheduler(schedule, channel, skills);
const slot = (i) => cronSchedule.mock.calls[i][1]();

afterAll(() => {
  stopScheduler();
  cronSchedule.mockRestore();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(data, { recursive: true, force: true });
});

it('tells the student once a day, with a way out, and logs a warning instead of a delivery', async () => {
  await slot(0);
  expect(sent()).toHaveLength(1);
  const [chatId, text, options] = sent()[0];
  expect(chatId).toBe(11);
  expect(text).toContain("I can't teach **why some infinities are bigger than others** yet");
  expect(text).not.toContain('No curriculum');
  expect(options.markdown).toBe(true);
  expect(options.buttons.flat().map(({ text: label }) => label)).toEqual(['🔨 Build it now', '🗑 Drop this topic']);
  for (const { callback_data: cb } of options.buttons.flat()) expect(Buffer.byteLength(cb)).toBeLessThanOrEqual(64);
  expect(warnings('scheduler: no course for topic, no lesson sent')).toEqual([{ time: '09:00', topic: slug }]);
  expect(warnings('lesson: topic has no course')).toEqual([
    expect.objectContaining({ topic: slug, scheduled: true, notified: true }),
  ]);

  // The next slot that day says nothing new, but still logs it.
  await slot(1);
  expect(sent()).toHaveLength(1);
  expect(warnings('scheduler: no course for topic, no lesson sent')).toHaveLength(2);
  expect(warnings('lesson: topic has no course').at(-1)).toMatchObject({ notified: false });

  // Asking for it is always answered.
  await route({ message: { chat: { id: 11 }, from: { id: 11 }, text: '/next' } }, channel, skills);
  expect(sent()).toHaveLength(2);
  expect(sent()[1][1]).toContain("I can't teach **why some infinities are bigger than others** yet");
});

it('builds the course from the notice through /add', async () => {
  channel.sendMessage.mockClear();
  await route({ message: { chat: { id: 11 }, from: { id: 11 }, text: '/next' } }, channel, skills);
  const data = sent().at(-1)[2].buttons[0][0].callback_data;
  channel.sendMessage.mockClear();
  await tap(data);
  expect(generateAndRegisterTopic).toHaveBeenCalledWith('why some infinities are bigger than others', skills, 11, channel);
  expect(sent().map(([, text]) => text)).toEqual(['Starter intro', expect.stringContaining('building the full course')]);
  expect(channel.editMessageButtons).toHaveBeenCalledWith(11, 5, []);
});

it('drops the topic from both stores and moves on to the next one', async () => {
  await route({ message: { chat: { id: 11 }, from: { id: 11 }, text: '/next' } }, channel, skills);
  const drop = sent().at(-1)[2].buttons[0][1].callback_data;
  await tap(drop);
  expect(sent().at(-1)[1]).toContain('Dropped why some infinities are bigger than others');
  expect(sent().at(-1)[1]).toContain('carry on with alpha');
  expect(JSON.parse(fs.readFileSync(progressFile, 'utf8')).active_topics).toEqual(['alpha']);
  expect((await getSharedLessonState(11)).readProgress().active_topics || []).not.toContain(slug);

  // A second tap on the same notice finds nothing to act on.
  await tap(drop);
  expect(sent().at(-1)[1]).toContain('no longer on your list');
});

it('keeps each missing topic quiet for the rest of the day, however the slots alternate', async () => {
  const { deliverSharedLesson } = await import('../../platforms/messaging/shared-lesson.js');
  channel.sendMessage.mockClear();
  for (const topic of ['gamma-one', 'gamma-two', 'gamma-one', 'gamma-two']) {
    await deliverSharedLesson(topic, 11, channel, skills, undefined, { scheduled: true });
  }
  expect(sent().map(([, text]) => text.match(/\*\*(.+?)\*\*/)[1])).toEqual(['gamma one', 'gamma two']);
});

it('offers only a build for a topic asked for by slug that is not on the list, and the build works', async () => {
  channel.sendMessage.mockClear();
  generateAndRegisterTopic.mockClear();
  await route({ message: { chat: { id: 11 }, from: { id: 11 }, text: '/next delta-unlisted' } }, channel, skills);
  const [, text, { buttons }] = sent().at(-1);
  expect(text).toContain('I can build it now.');
  expect(text).not.toContain('drop');
  expect(buttons.flat().map(({ text: label }) => label)).toEqual(['🔨 Build it now']);
  await tap(buttons[0][0].callback_data);
  expect(generateAndRegisterTopic).toHaveBeenCalledWith('delta unlisted', skills, 11, channel);
});

it("counts a scheduled notice's day in the schedule's zone, not the learner's", async () => {
  const { deliverSharedLesson } = await import('../../platforms/messaging/shared-lesson.js');
  channel.sendMessage.mockClear();
  // UTC+14 and UTC-11 are always on different dates.
  for (const scheduleZone of ['Pacific/Kiritimati', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    await deliverSharedLesson('zeta-zone', 11, channel, skills, undefined, { scheduled: true, scheduleZone });
  }
  expect(sent()).toHaveLength(2);
});

it('logs a notice whose send failed as not sent, and tries again next slot', async () => {
  const { deliverSharedLesson } = await import('../../platforms/messaging/shared-lesson.js');
  fake.warn.mockClear();
  channel.sendMessage.mockRejectedValueOnce(new Error('blocked'));
  await expect(deliverSharedLesson('eta-fail', 11, channel, skills, undefined, { scheduled: true })).rejects.toThrow('blocked');
  expect(warnings('lesson: topic has no course')).toEqual([expect.objectContaining({ topic: 'eta-fail', notified: false })]);
  channel.sendMessage.mockClear();
  await deliverSharedLesson('eta-fail', 11, channel, skills, undefined, { scheduled: true });
  expect(sent()).toHaveLength(1);
});

it('waits for a running delivery before dropping, so the chat is not pointed back at the dropped topic', async () => {
  const { deliverSharedLesson } = await import('../../platforms/messaging/shared-lesson.js');
  const theta = 'theta-race';
  const state = await getSharedLessonState(11);
  await state.updateProgress((p) => { p.active_topics = [...(p.active_topics || []), theta]; });
  await deliverSharedLesson(theta, 11, channel, skills);
  const drop = sent().at(-1)[2].buttons[0][1].callback_data;

  // The course is built after the notice; a delivery for it is mid-turn when Drop is tapped.
  fs.mkdirSync(path.join(data, `domains/${theta}`), { recursive: true });
  fs.writeFileSync(path.join(data, `domains/${theta}/curriculum.json`), JSON.stringify({
    topic: 'Theta', slug: theta,
    lessons: [{ lesson: 1, title: 'Theta basics', concepts: ['theta'], type: 'mini-lesson', status: 'pending' }],
  }));
  fetch.mockImplementation(async () => Response.json({ choices: [{ message: { content: JSON.stringify({
    goal: 'Explain theta', diagnostic: 'Explain theta?', followUp: 'Example?', application: 'Apply theta.', commonMisconceptions: [],
  }) } }] }));
  let release;
  channel.sendTyping.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
  const delivery = deliverSharedLesson(theta, 11, channel, skills);
  await vi.waitFor(() => expect(release).toBeTypeOf('function'));
  const tapped = tap(drop);
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  await Promise.all([delivery, tapped]);

  expect(sent().at(-1)[1]).toContain('Dropped theta race');
  expect(state.readKV('bot_active_lesson_topic')).not.toBe(theta);
  expect(state.readProgress().active_topics).not.toContain(theta);
});

it('keeps notices current in other zones when groups in different zones alternate', async () => {
  const { deliverSharedLesson } = await import('../../platforms/messaging/shared-lesson.js');
  channel.sendMessage.mockClear();
  const slots = [['iota-east', 'Pacific/Kiritimati'], ['iota-west', 'Pacific/Pago_Pago']];
  for (const [topic, scheduleZone] of [...slots, ...slots]) {
    await deliverSharedLesson(topic, 11, channel, skills, undefined, { scheduled: true, scheduleZone });
  }
  expect(sent().map(([, text]) => text.match(/\*\*(.+?)\*\*/)[1])).toEqual(['iota east', 'iota west']);
});
