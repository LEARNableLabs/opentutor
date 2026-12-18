import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cron from 'node-cron';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { TutorStore } from '../../lib/core/store.js';
import { learningEvent } from '../../lib/core/learning-events.js';
import { TelegramChannel } from '../../platforms/messaging/channels/telegram.js';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-shared-group-'));
const group = -100123;
const otherGroup = -100456;
const owner = 11;
const alice = 22;
const bob = 33;
const stranger = 44;
const skills = new Map();
const jobs = new Map();

vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
vi.stubEnv('TELEGRAM_CHAT_ID', String(owner));
vi.stubEnv('TELEGRAM_SCOPED_CHAT_IDS', `${alice},${bob}`);
vi.stubEnv('OPENTUTOR_DATA_DIR', data);
vi.stubEnv('OPENTUTOR_LLM', 'openai');
vi.stubEnv('OPENAI_API_KEY', 'test');
vi.stubEnv('OPENAI_BASE_URL', 'http://test.invalid');
vi.stubEnv('SUPABASE_URL', '');

function write(file, value) {
  const filename = path.join(data, file);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, typeof value === 'string' ? value : JSON.stringify(value));
}

for (const slug of ['alpha', 'beta']) {
  write(`domains/${slug}/curriculum.json`, {
    topic: slug, slug,
    lessons: [{ lesson: 1, title: `${slug} basics`, concepts: [slug], type: 'mini-lesson', status: 'pending' }],
  });
}
const { route } = await import('../../platforms/messaging/router.js');
const shared = await import('../../platforms/messaging/shared-lesson-state.js');
const scheduler = await import('../../platforms/messaging/scheduler.js');
const { readGroupConfig } = await import('../../platforms/messaging/state.js');
const root = new TutorStore(process.cwd());
const schedule = { times: ['06:15'], timezone: 'UTC', paused: false };
const telegram = new TelegramChannel({
  token: 'test', chatId: owner, onUpdate: (update) => route(update, telegram, skills),
  acceptPrivateChat: shared.scopedChatAllowed, acceptGroupChat: shared.sharedGroupChatAllowed,
});
const calls = [];
const model = vi.fn(async (_url, options) => {
  const { messages } = JSON.parse(options.body);
  const opening = messages.at(-1).content.startsWith('Plan a Socratic lesson');
  const content = opening ? JSON.stringify({
    goal: 'Explain the concept', diagnostic: 'What is the concept?', diagnosticOptions: ['One', 'Two', "I'm not sure"],
    answerKeys: { diagnostic: { correctIndex: 0 } }, commonMisconceptions: [],
    followUp: 'Give an example.', application: 'Apply the concept.',
  }) : '<assessment>{"score":0.8,"understanding":"developing"}</assessment>\nPrivate feedback';
  return Response.json({ choices: [{ message: { content } }] });
});
vi.stubGlobal('fetch', model);

const chat = (id) => ({ id, type: id < 0 ? 'supergroup' : 'private' });
const message = (user, text, id = user) => ({ message: { chat: chat(id), from: { id: user }, text } });
const tap = (user, data, id = user) => ({
  callback_query: { id: 'tap', data, from: { id: user }, message: { chat: chat(id), message_id: 1 } },
});
const sent = (id) => calls.filter(([method, body]) => method === 'sendMessage' && body.chat_id === id).map(([, body]) => body);
const state = (id) => root.forStudent(`telegram-${id}`);
const events = (id) => state(id).readLearningEvents();
const run = (update) => route(update, telegram, skills);

beforeEach(() => {
  vi.stubEnv('TELEGRAM_SCOPED_CHAT_IDS', `${alice},${bob}`);
  scheduler.stopScheduler();
  jobs.clear();
  vi.restoreAllMocks();
  vi.spyOn(cron, 'schedule').mockImplementation((expr, run, options) => {
    const job = { run, stop: vi.fn(), ...options };
    jobs.set(expr, job);
    return job;
  });
  telegram._username = undefined;
  telegram._call = vi.fn(async (method, body) => {
    if (method === 'getMe') return { username: 'OpenTutor' };
    calls.push([method, body]);
    return { message_id: calls.length };
  });
  calls.length = 0;
  model.mockClear();
  root.db.exec('DELETE FROM kv; DELETE FROM learning_events; DELETE FROM lessons_completed;');
  write('workspace/USER.md', 'Unnamed owner profile');
  write('workspace/tutor/progress.json', { active_topics: ['beta'], schedule: { times: ['12:00'], timezone: 'UTC' } });
  for (const id of [group, otherGroup]) {
    write(`workspace/groups/${id}/config.json`, {
      chatId: id, topic: id === group ? 'alpha' : 'beta',
      members: [owner, alice, bob, stranger].map((userId) => ({ userId, name: `private-name-${userId}` })),
      schedule: id === group ? schedule : { ...schedule, times: ['08:45'] },
    });
  }
});

afterAll(() => {
  scheduler.stopScheduler();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  root.close();
  fs.rmSync(data, { recursive: true, force: true });
});

it('admits group members through polling and delivers the group topic only to scoped DMs', async () => {
  write('workspace/students/22/USER.md', 'Alice private profile');
  write('workspace/students/33/USER.md', 'Bob private profile');
  const updates = [message(stranger, '/next', group), message(alice, '/next', group)];
  const first = telegram._call;
  telegram._call = async (method, body) => {
    if (method !== 'getUpdates') return first(method, body);
    await telegram.stop();
    return updates.map((update, update_id) => ({ ...update, update_id }));
  };
  telegram.running = true;
  await telegram._poll();

  expect.soft(sent(alice).at(-1)?.text).toContain('What is the concept?');
  expect.soft(sent(bob).at(-1)?.text).toContain('What is the concept?');
  expect.soft(sent(owner).at(-1)?.text).toContain('What is the concept?');
  expect.soft(sent(stranger)).toEqual([]);
  expect.soft(sent(group).map(({ text }) => text).join()).not.toContain('What is the concept?');
  expect.soft(root.readKV('web_lesson:alpha')).toBeNull();
  expect.soft(model.mock.calls).toHaveLength(3);
  expect.soft(state(alice).readKV('bot_active_lesson_topic')).toBe('alpha');
  expect.soft(state(owner).readKV('bot_active_lesson_topic')).toBe('alpha');
  expect.soft(state(bob).readKV('user_profile')).toBe('Bob private profile');
  expect.soft(events(alice)[0]?.data).toMatchObject({ topic: 'alpha', telegram_group_id: group });
  expect.soft(events(stranger)).toEqual([]);

  const button = sent(alice).at(-1)?.reply_markup.inline_keyboard[0][0].callback_data;
  if (button) {
    await run(tap(bob, button, alice));
    await run(tap(bob, button));
    await run(tap(alice, button, group));
  }
  await run(message(alice, 'answer sent in group', group));
  expect.soft(events(alice)).toHaveLength(1);
  expect.soft(events(bob)).toHaveLength(1);

  await run(message(alice, 'Alice private answer'));
  expect.soft(sent(alice).at(-1)?.text).toContain('Private feedback');
  expect.soft(events(alice).at(-1)).toMatchObject({ event: 'step_answered', data: { grade: 0.8, telegram_group_id: group } });
  expect.soft(events(bob)).toHaveLength(1);
  expect.soft(JSON.stringify(sent(group))).not.toMatch(/private (?:answer|feedback|profile)|private-name/i);
  expect.soft(JSON.stringify(sent(bob))).not.toMatch(/Alice private|Private feedback/);
  expect.soft(JSON.stringify(model.mock.calls)).not.toContain('answer sent in group');

  await run(message(owner, 'Owner group answer'));
  expect.soft(events(owner).at(-1)?.event).toBe('step_answered');
  expect.soft(root.readLearningEvents()).toEqual([]);
});

it('uses scoped, group-attributed events for aggregate progress and suppresses small cohorts', async () => {
  for (const id of [owner, alice, bob, stranger]) {
    const event = (id, topic, groupId, grade) => learningEvent('step_answered', id, {
      topic, telegram_group_id: groupId, grade, answer: 'PRIVATE_SENTINEL',
    });
    state(id).recordLearningEvents([
      event('group', 'alpha', group, id === bob ? 0 : 1),
      event('another-topic', 'beta', group, 0),
      event('another-group', 'alpha', otherGroup, 0),
      event('private', 'alpha', undefined, 0),
    ]);
  }
  await run(message(alice, '/progress', group));
  expect.soft(sent(group).at(-1)?.text).toContain('3 graded answers');
  expect.soft(sent(group).at(-1)?.text).toContain('67% correct');
  expect.soft(sent(group).at(-1)?.text).not.toMatch(/PRIVATE_SENTINEL|private-name/);
  vi.stubEnv('TELEGRAM_SCOPED_CHAT_IDS', String(alice));
  await run(message(alice, '/progress', group));
  expect.soft(sent(group).at(-1)?.text).toContain('at least 3');
  expect.soft(sent(group).at(-1)?.text).not.toContain('67%');
});

it('publishes progress updates in batches of three distinct contributors', async () => {
  const grade = (user, id, score, groupId = group, topic = 'alpha') => state(user).recordLearningEvents([
    learningEvent('step_answered', id, { topic, telegram_group_id: groupId, grade: score }),
  ]);
  const progress = async () => {
    await run(message(owner, '/progress', group));
    return sent(group).at(-1)?.text;
  };

  for (const user of [owner, alice, bob]) grade(user, 'initial', 1);
  const first = 'Group progress for alpha: 3 graded answers · 100% correct on average.';
  expect(await progress()).toBe(first);
  grade(bob, 'next', 0);
  expect.soft(await progress()).toBe(first);

  grade(bob, 'another', 0);
  grade(owner, 'next', 1);
  grade(alice, 'other group', 0, otherGroup);
  grade(alice, 'other topic', 0, group, 'beta');
  expect.soft(await progress()).toBe(first);

  grade(alice, 'next', 0);
  const updated = 'Group progress for alpha: 7 graded answers · 57% correct on average.';
  expect(await Promise.all([progress(), progress()])).toEqual([updated, updated]);
  grade(bob, 'later', 1);
  expect.soft(await progress()).toBe(updated);
});

it('keeps startup, pause and resume on each group’s own schedule', async () => {
  scheduler.startGroupSchedulers(telegram, skills);
  const scheduled = jobs.get('15 06 * * *');
  const other = jobs.get('45 08 * * *');
  expect.soft(scheduled?.timezone).toBe('UTC');
  expect.soft(other?.timezone).toBe('UTC');
  await scheduled?.run();
  expect.soft(events(alice)[0]?.data).toMatchObject({ topic: 'alpha', telegram_group_id: group });

  await run(message(alice, '/pause', group));
  expect.soft(readGroupConfig(group).schedule.paused).toBe(true);
  expect.soft(readGroupConfig(otherGroup).schedule.paused).toBe(false);
  expect.soft(other?.stop).not.toHaveBeenCalled();
  expect.soft(JSON.parse(fs.readFileSync(path.join(data, 'workspace/tutor/progress.json'))).schedule.paused).toBeUndefined();
  model.mockClear();
  await scheduled?.run();
  expect.soft(model).not.toHaveBeenCalled();
  await run(message(alice, '/resume', group));
  expect.soft(readGroupConfig(group).schedule.paused).toBe(false);
  expect.soft(jobs.get('15 06 * * *')).not.toBe(scheduled);
  await run(message(owner, '/pause'));
  expect(jobs.get('15 06 * * *').stop).not.toHaveBeenCalled();
});

it('updates a group topic without exposing or changing another group or the owner', async () => {
  const before = fs.readFileSync(path.join(data, 'workspace/tutor/progress.json'), 'utf8');
  await run(message(stranger, '/switch beta', group));
  await run({ message: { ...message(alice, '/switch beta', group).message, sender_chat: chat(group) } });
  await run(message(alice, '/switch ../../beta', group));
  expect(readGroupConfig(group).topic).toBe('alpha');
  expect(sent(group).map(({ text }) => text)).toEqual(['Use /switch followed by an existing topic slug.']);
  await run(message(alice, '/switch@OpenTutor beta', group));
  await run(message(alice, '/topics', group));
  expect(sent(group).at(-1)?.text).toBe('Group topic: beta');
  expect(readGroupConfig(group).schedule).toEqual(schedule);
  expect(readGroupConfig(otherGroup).schedule.times).toEqual(['08:45']);
  expect(fs.readFileSync(path.join(data, 'workspace/tutor/progress.json'), 'utf8')).toBe(before);
});

it('keeps delivering after a member blocks DMs and never posts the error in the group', async () => {
  const send = telegram._call.getMockImplementation();
  telegram._call.mockImplementation(async (method, body) => {
    if (method === 'sendMessage' && body.chat_id === alice) throw new Error('PRIVATE_DM_FAILURE');
    return send(method, body);
  });
  await run(message(owner, '/next', group));
  expect(sent(bob).at(-1)?.text).toContain('What is the concept?');
  expect(state(alice).readKV('bot_active_lesson_topic')).toBeNull();
  expect(sent(group)).toEqual([]);
});

it('keeps an unfinished group attempt attributed to its original group', async () => {
  write(`workspace/groups/${otherGroup}/config.json`, { ...readGroupConfig(otherGroup), topic: 'alpha' });
  await run(message(alice, '/next', group));
  await run(message(alice, '/next', otherGroup));
  expect(sent(alice).at(-1)?.text).toContain('Finish your active lesson');
  expect(model.mock.calls).toHaveLength(3);
  await run(message(alice, 'Answer the original question'));
  expect(events(alice).at(-1)?.data.telegram_group_id).toBe(group);
});

it('routes the owner’s new private lesson back to the unnamed store', async () => {
  await run(message(owner, '/next', group));
  const button = sent(owner).at(-1).reply_markup.inline_keyboard[0][0].callback_data;
  await run(message(owner, '/next beta'));
  expect(root.readKV('bot_active_lesson_topic')).toBe('beta');
  await run(tap(owner, button));
  expect(model.mock.calls).toHaveLength(4);
  await run(message(owner, 'Answer the private lesson'));
  expect(events(owner)).toHaveLength(1);
  expect(root.readLearningEvents().at(-1)?.data).toMatchObject({ topic: 'beta', grade: 0.8 });
  expect(root.readLearningEvents().at(-1)?.data).not.toHaveProperty('telegram_group_id');
});

it('resumes the lesson the owner’s next answer goes to: the group one, kept open (#623)', async () => {
  await run(message(owner, '/next beta'));
  await run(message(owner, '/next', group));
  const { openLesson } = await import('../../platforms/messaging/shared-lesson.js');
  expect((await openLesson(owner))?.topicSlug).toBe('alpha');
  const question = sent(owner).at(-1);
  const before = sent(owner).length;
  const calls = model.mock.calls.length;
  await run(tap(owner, 'go:resume'));
  expect(model.mock.calls).toHaveLength(calls);
  expect(sent(owner)).toHaveLength(before + 1);
  expect(sent(owner).at(-1)).not.toBe(question);
  expect(sent(owner).at(-1).text).toBe(question.text);
  expect(sent(owner).at(-1).reply_markup).toEqual(question.reply_markup);
  expect(state(owner).readKV('bot_active_lesson_topic')).toBe('alpha');
  await run(message(owner, 'Answer the group lesson'));
  expect(events(owner).at(-1)?.data.telegram_group_id).toBe(group);
});

it('ignores group commands addressed to another bot', async () => {
  await run(message(alice, '/pause@SomeOtherBot', group));
  await run(message(alice, '/next@SomeOtherBot', group));
  expect(readGroupConfig(group).schedule.paused).toBe(false);
  expect(model).not.toHaveBeenCalled();
  expect(sent(group)).toEqual([]);
  await run(message(alice, '/pause@OpenTutor', group));
  expect(readGroupConfig(group).schedule.paused).toBe(true);
});
