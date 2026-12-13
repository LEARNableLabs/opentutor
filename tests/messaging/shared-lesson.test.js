import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { TutorStore } from '../../lib/core/store.js';
import { provisionStudent } from '../../lib/core/students.js';
import { settleOptions } from '../../lib/core/answer-options.js';
import { lessonTurn } from '../../lib/core/lesson-turn.js';
import { TelegramChannel } from '../../platforms/messaging/channels/telegram.js';
import { stripTelegramHtml } from '../../platforms/messaging/message.js';
import { markdownToTelegramHTML } from '../../platforms/messaging/markdown.js';
import { log } from '../../platforms/messaging/logger.js';

vi.mock('../../platforms/messaging/logger.js', async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, log: { ...original.log, error: vi.fn() } };
});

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

const { route } = await import('../../platforms/messaging/router.js');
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

  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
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
  expect(buttons().map(({ text }) => text)).not.toContain('Right');
  const old = button('Hint');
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

  model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
    content: '<assessment>{"score":0.8}</assessment>Scaffolding feedback.',
  } }] }));
  await route(message(22, 'An example'), channel, skills);
  model.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Think about a small example.' } }] }));
  await route(tap(22, button('Hint')), channel, skills);
  expect(lastReply()[1]).toContain('Think about a small example');
  const fresh = button('Right');
  await route(tap(22, fresh), channel, skills);
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const state = await getSharedLessonState(22);
  const active = JSON.parse(state.readKV('web_lesson:alpha'));
  expect(active.assessments.find(({ step }) => step === 'diagnostic')).toMatchObject({ score: 1, assisted: true });
  expect(lastReply()[1]).toContain('**Feedback**');

  for (let i = 0; i < 8 && buttons().length; i++) {
    await route(message(22, 'A considered response'), channel, skills);
  }
  expect(lastReply()[2]).toEqual({ markdown: true });
  expect(state.getNextLesson(slug).lesson).toBe(2);
  expect(state.readProgress().history).toHaveLength(1);
  expect(state.readProgress().spaced_repetition['alpha::alpha'].reps).toBe(0);
  expect(state.readDomainFile(slug, 'learning.md')).toContain('diagnostic=1');
  expect(JSON.parse(fs.readFileSync(path.join(workspace, 'tutor/completions.json'))).alpha).toHaveProperty('1.engagement', 'correct');
});

it('sends a safety reply without buttons and keeps the current question for the next answer', async () => {
  const chatId = 47;
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const state = await getSharedLessonState(chatId);
  const activeKey = `web_lesson:${slug}`;
  await route(message(chatId, '/next alpha'), channel, skills);
  expect(lastReply()[1]).toContain('Explain **alpha**?');
  expect(buttons().length).toBeGreaterThan(0);
  const current = JSON.parse(state.readKV(activeKey));

  const reply = 'Please reach out to someone you trust for support.';
  model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
    content: `<assessment>{"safety":true}</assessment>\n${reply}`,
  } }] }));
  await route(message(chatId, 'I am worried I might hurt myself.'), channel, skills);
  expect(lastReply()).toEqual([chatId, reply, { markdown: true }]);
  expect(JSON.parse(state.readKV(activeKey))).toEqual({
    ...current, turnVersion: expect.any(String), turnExpires: null,
  });

  model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
    content: '<assessment>{"score":0.9}</assessment>\n**Feedback**',
  } }] }));
  await route(message(chatId, 'Alpha is the first letter.'), channel, skills);
  const next = JSON.parse(state.readKV(activeKey));
  expect(next.step).toBe(current.step + 1);
  expect(next.assessments).toHaveLength(1);
  expect(lastReply()[1]).toContain('**Feedback**');
  expect(buttons().map(({ text }) => text)).toContain('Skip');
});

it('retries an interrupted import and keeps existing store data and the original file profile', async () => {
  const { migrateBotLessonFiles } = await import('../../platforms/messaging/shared-lesson-state.js');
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

it.each(['/progress', '/topics'])('%s gives scoped learners an available command when empty', async (command) => {
  await route(message(34, command), channel, skills);
  expect(lastReply()).toEqual([34, expect.stringContaining('/next followed by a topic slug')]);
  expect(lastReply()[1]).not.toContain('/add');
});

it.each([
  ['1', '35', [0, 1, 2]], // listed scoped learner gets in
  ['1', '', [0]], // shared lessons on, but nobody listed: owner only (#25: strangers stay off the quota)
  ['0', '35', [0]], // listed but shared lessons explicitly off: owner only
])('restricts polling to the owner and listed private chats (flag %j, list %j)', async (flag, listed, routed) => {
  const { scopedChatAllowed } = await import('../../platforms/messaging/shared-lesson-state.js');
  const onUpdate = vi.fn((update) => route(update, channel, skills));
  const telegram = new TelegramChannel({ token: 'test', chatId: 11, onUpdate, acceptPrivateChat: scopedChatAllowed });
  const owner = message(11, '/topics');
  const learner = message(35, '/topics');
  const callback = tap(35, 'sl:stale:skip');
  const unrelated = [message(-100, '/topics', 35), message(36, '/topics', 35), tap(35, 'sl:stale:skip', 36)];
  for (const update of [owner, learner, callback, ...unrelated]) {
    const chat = update.message?.chat || update.callback_query.message.chat;
    chat.type = chat.id > 0 ? 'private' : 'supergroup';
  }
  telegram._call = vi.fn(async () => {
    await telegram.stop();
    return [owner, learner, callback, ...unrelated].map((update, update_id) => ({ ...update, update_id }));
  });
  telegram.running = true;
  vi.stubEnv('BOT_SHARED_LESSONS', flag);
  vi.stubEnv('TELEGRAM_SCOPED_CHAT_IDS', listed);
  try {
    await telegram._poll();
    expect(onUpdate.mock.calls.map(([update]) => update.update_id)).toEqual(routed);
    expect(telegram.offset).toBe(6);
  } finally {
    vi.stubEnv('BOT_SHARED_LESSONS', '1');
  }
});

it.each([
  [37, 'tutor/progress.json', 'secret-fixture', 'SyntaxError', { active_topics: [slug] }],
  [38, 'progress.json', [], 'TypeError', { active_topics: [slug] }],
  [39, 'tutor/completions.json', 'secret-fixture', 'SyntaxError', {}],
  [40, 'tutor/completions.json', { alpha: { 1: 'secret-fixture' } }, 'TypeError', {}],
])('logs a safe migration diagnostic and retries after repairing chat %i', async (chatId, file, bad, errorClass, good) => {
  const filename = path.join(workspace, 'students', String(chatId), file);
  write(filename, bad);
  const root = new TutorStore(process.cwd());
  const state = root.forStudent(`telegram-${chatId}`);
  try {
    log.error.mockClear();
    await route(message(chatId, '/next'), channel, skills);
    expect(lastReply()[1]).toContain('Something went wrong');
    expect(state.readKV('bot_lesson_files_v1')).toBeNull();
    expect(log.error).toHaveBeenCalledExactlyOnceWith({
      chat_id: chatId, file, error_class: errorClass,
    }, 'legacy lesson state migration failed');
    expect(JSON.stringify([log.error.mock.calls, lastReply()])).not.toContain('secret-fixture');

    write(filename, good);
    await route(message(chatId, '/topics'), channel, skills);
    expect(state.readKV('bot_lesson_files_v1')).not.toBeNull();
  } finally {
    root.close();
  }
});

it('records a graded course retest in the existing Telegram SM-2 schedule', async () => {
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const state = await getSharedLessonState(41);
  state.writeDomainFile(slug, 'practice-feedback.md', '**REVISIT** [high]: Prior concept');
  state.writeProgress({
    active_topics: [slug], history: [],
    spaced_repetition: { 'alpha::prior-concept': {
      topic: slug, concept: 'Prior concept', ease: 2.5, interval: 1, next_review: '2099-01-01', reps: 0, streak: 0,
    } },
  });
  await route(message(41, '/next'), channel, skills);
  expect(lastReply()[1]).toContain('Prior concept');
  await route(message(41, 'An incorrect recollection'), channel, skills);
  expect(state.readLearningEvents().find(({ event }) => event === 'recall_checked')?.data)
    .toMatchObject({ concept: 'Prior concept', grade: 0, surface: 'telegram' });
  expect(state.readProgress().spaced_repetition['alpha::prior-concept'].reps).toBe(1);

  await route(message(41, 'skip'), channel, skills);
  expect(state.getNextLesson(slug).lesson).toBe(1);
  let active = JSON.parse(state.readKV(`web_lesson:${slug}`));
  while (active?.plan) {
    await route(message(41, 'skip'), channel, skills);
    const advanced = JSON.parse(state.readKV(`web_lesson:${slug}`));
    if (advanced?.plan) expect(advanced.step).toBe(active.step + 1);
    active = advanced;
  }
  expect(state.getNextLesson(slug).lesson).toBe(2);
  expect(state.readProgress().spaced_repetition['alpha::prior-concept']).toMatchObject({ reps: 1, ease: 2.3 });
});

it.each(['hint', 'retry'])('keeps a web retrieval %s assisted when answered in Telegram', async (help) => {
  const chatId = help === 'hint' ? 45 : 46;
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const state = await getSharedLessonState(chatId);
  const key = 'alpha::prior-concept';
  const card = {
    topic: slug, concept: 'Prior concept', ease: 2.5, interval: 1, next_review: '2000-01-01', reps: 0, streak: 0,
  };
  state.writeProgress({ active_topics: [slug], history: [], spaced_repetition: { [key]: card } });
  let text = JSON.stringify(plan);
  const ctx = { state, skills, getAdapter: async () => ({ generate: async () => ({ text }) }) };
  const { body: open } = await lessonTurn(ctx, { topicSlug: slug });
  expect(open.reply).toContain('Prior concept');
  text = help === 'hint' ? 'Think of a familiar example.' : '<assessment>{"score":0}</assessment>';
  const helped = await lessonTurn(ctx, {
    topicSlug: slug, lessonId: open.lessonId, step: open.step,
    ...(help === 'hint' ? { hint: true } : { answer: 'Time is measured in grams.' }),
  });
  expect(helped.status).toBe(200);
  if (help === 'hint') expect(helped.body.hint).toBe(text);
  else expect(helped.body).toMatchObject({ step: open.step, revision: expect.any(String) });
  const recall = () => state.readLearningEvents().filter(({ event }) => event === 'recall_checked').map(({ data }) => data);
  const before = recall();
  const beforeSchedule = state.readProgress().spaced_repetition[key];
  expect(beforeSchedule.reps).toBe(help === 'hint' ? 0 : 1);

  await route(message(chatId, '/next'), channel, skills);
  model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
    content: '<assessment>{"score":1}</assessment>Good.',
  } }] }));
  await route(message(chatId, 'Use the Sun.'), channel, skills);

  const active = JSON.parse(state.readKV(`web_lesson:${slug}`));
  expect({
    assessment: active.assessments.at(-1),
    recall: recall(),
    card: state.readProgress().spaced_repetition[key],
  }).toEqual({
    assessment: expect.objectContaining({ step: 'retrieval', score: 1, assisted: true }),
    recall: before,
    card: beforeSchedule,
  });
});

it('records a due concept once when Telegram repeats the same retrieval turn', async () => {
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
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
  const recall = state.readLearningEvents().filter(({ event }) => event === 'recall_checked');
  expect(recall).toHaveLength(1);
  expect(recall[0].data).toMatchObject({ topic: slug, concept: 'Prior concept', grade: 0, surface: 'telegram', source: 'retrieval' });
});

it('leaves a registered numeric web student’s files out of Telegram migration', async () => {
  const root = new TutorStore(process.cwd(), { domains: path.join(data, 'domains') });
  try {
    await provisionStudent(root, '55');
    const web = root.forStudent('55');
    write(path.join(workspace, 'students/55/USER.md'), 'Web-only profile');
    web.writeDomainFile(slug, 'learning.md', 'Web-only learning log');
    web.markLessonComplete(slug, 1, 'correct');

    await route(message(55, '/next alpha'), channel, skills);
    const telegram = root.forStudent('telegram-55');
    expect({
      profile: telegram.readKV('user_profile'),
      log: telegram.readDomainFile(slug, 'learning.md'),
      day: telegram.getNextLesson(slug).lesson,
    }).toEqual({ profile: null, log: null, day: 1 });
    expect(web.readDomainFile(slug, 'learning.md')).toBe('Web-only learning log');
    expect(web.getNextLesson(slug).lesson).toBe(2);
  } finally {
    root.close();
  }
});

function saveLegacyLesson(chatId) {
  const root = new TutorStore(process.cwd());
  const savedPlan = structuredClone(plan);
  settleOptions(savedPlan);
  try {
    root.writeKV(`active_lesson:${chatId}`, {
      id: '79a82dd1', topicSlug: slug, lessonDay: 2, lesson: lesson(2), mode: 'quick',
      plan: savedPlan, steps: ['diagnostic', 'application'], step: 0, history: [], assessments: [], startedAt: Date.now(),
    });
    return savedPlan.settledAnswerKeys.diagnostic.correctIndex;
  } finally {
    root.close();
  }
}

it('routes text to a saved legacy lesson while the shared flag is on', async () => {
  saveLegacyLesson(66);
  const { getActiveLesson } = await import('../../platforms/messaging/lesson.js');
  await route(message(66, 'My legacy answer'), channel, skills);
  expect(getActiveLesson(66).step, lastReply()[1]).toBe(1);
  await route(message(66, '/next alpha'), channel, skills);
  expect(lastReply()[1]).toContain('already in progress');
  await route(message(66, 'My application answer'), channel, skills);
  expect(getActiveLesson(66)).toBeNull();
  await route(message(66, '/next alpha'), channel, skills);
  expect(button('Skip')).toMatch(/^sl:/);
});

it('routes a current legacy button with the shared flag on and rejects a stale tap', async () => {
  const choice = saveLegacyLesson(77);
  const { getActiveLesson } = await import('../../platforms/messaging/lesson.js');
  const data = `ans:79a82dd1:diagnostic:${choice}`;
  const count = model.mock.calls.length;
  await route(tap(77, data, 11), channel, skills);
  expect(model).toHaveBeenCalledTimes(count);
  await route(tap(77, data), channel, skills);
  expect(getActiveLesson(77).step, lastReply()[1]).toBe(1);
  expect(getActiveLesson(77).assessments[0].score).toBe(1);
  await route(tap(77, data), channel, skills);
  expect(lastReply()[1]).toContain('That question has passed');
  expect(model).toHaveBeenCalledTimes(count + 1);
});

it('preserves video and article URLs when splitting a resumed lesson reply', async () => {
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const state = await getSharedLessonState(88);
  const article = 'https://en.wikipedia.org/wiki/Alpha?oldid=123&action=view';
  const videoId = 'M7lc1UVf-VE';
  state.writeKV('web_lesson:alpha', {
    id: 'long-reply', lesson: lesson(1), step: 0, steps: ['diagnostic'], plan,
    reply: `[Read the article](${article})\n\n${'An example of alpha. '.repeat(220)}\n\nWhat did you notice?`,
    resources: [article], visual: { kind: 'video', id: videoId },
  });
  const telegram = new TelegramChannel({ token: 'test' });
  const send = vi.spyOn(telegram, '_call').mockResolvedValue({});
  await route(message(88, '/next alpha'), telegram, skills);

  const messages = send.mock.calls.filter(([method]) => method === 'sendMessage').map(([, body]) => body);
  const visible = messages.map(({ text }) => stripTelegramHtml(text));
  expect(messages).toHaveLength(2);
  expect(visible.every((text) => text.length <= 4096)).toBe(true);
  expect(visible.join('\n')).toContain(article);
  expect(visible.join('\n')).toContain(`https://www.youtube.com/watch?v=${videoId}`);
  expect(messages[0].reply_markup).toBeUndefined();
  expect(messages.at(-1).reply_markup.inline_keyboard.flat()).toContainEqual(expect.objectContaining({ text: 'Skip' }));
});

it('shows the four Moon positions before each authored question on Telegram', async () => {
  const topic = 'archaeoastronomy';
  const chatId = 99;
  write(path.join(data, 'domains', topic, 'curriculum.json'),
    fs.readFileSync(new URL('../../skills/tutor/domains/archaeoastronomy/curriculum.json', import.meta.url), 'utf8'));
  const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  const state = await getSharedLessonState(chatId);
  state.markLessonComplete(topic, 1, 'correct');

  const telegram = new TelegramChannel({ token: 'test' });
  const send = vi.spyOn(telegram, '_call').mockResolvedValue({});
  for (const [input, question] of [
    [`/next ${topic}`, 'At the marked 90° position'],
    [`/next ${topic}`, 'At the marked 90° position'],
    ['Half of the disk looks lit.', 'Explain why we see a half-lit disk at 90°'],
    ['The lit side points toward the Sun.', 'Compare 0° and 180°'],
  ]) {
    send.mockClear();
    if (!input.startsWith('/')) {
      model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
        content: '<assessment>{"score":0.8}</assessment>Scene feedback.',
      } }] }));
    }
    await route(message(chatId, input), telegram, skills);
    const messages = send.mock.calls.filter(([method]) => method === 'sendMessage').map(([, body]) => body);
    const visible = messages.map(({ text }) => stripTelegramHtml(text)).join('\n');
    expect(visible).toContain(question);
    const beforeQuestion = visible.split(question)[0];
    expect(beforeQuestion).toContain('0° to its right and angles increasing counterclockwise');
    expect(beforeQuestion).toContain('Sunlight comes from the right.');
    expect(beforeQuestion).toContain([
      '0° · New Moon · 0% lit from Earth',
      '90° · First quarter · 50% lit from Earth',
      '180° · Full Moon · 100% lit from Earth',
      '270° · Third quarter · 50% lit from Earth',
    ].join('\n'));
    expect(messages.at(-1).reply_markup.inline_keyboard.flat().map(({ text }) => text)).toEqual(['Hint', 'Skip']);
  }
});

it('sends the planner’s scene captions as literal text before the Telegram question', async () => {
  const topic = 'classical-mechanics';
  const chatId = 101;
  const diagnostic = 'What is the magnitude of the vector in the diagram?';
  const captions = [
    'Draw **v** from (0, 0) to (3, 4).',
    'Highlight <b>v</b> & label it &lt;v&gt;.',
  ];
  const scene = {
    axes: { x: [-1, 5], y: [-1, 5], grid: true },
    objects: [{ id: 'v', type: 'arrow', from: [0, 0], to: [3, 4] }],
    timeline: [
      { type: 'create', target: 'v', caption: captions[0] },
      { type: 'highlight', target: 'v', caption: captions[1] },
    ],
  };
  const visual = { kind: 'scene', scene };
  write(path.join(data, 'domains', topic, 'curriculum.json'), {
    topic: 'Classical Mechanics', slug: topic, lessons: [lesson(1)],
  });
  model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
    content: JSON.stringify({ ...plan, diagnostic, visual }),
  } }] }));
  const telegram = new TelegramChannel({ token: 'test' });
  const send = vi.spyOn(telegram, '_call').mockResolvedValue({});

  vi.stubEnv('OPENTUTOR_VISUALS', 'scene');
  try {
    const { getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
    const state = await getSharedLessonState(chatId);
    const animate = vi.fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('animation unavailable'));
    telegram.sendSceneAnimation = animate;
    for (let turn = 0; turn < 2; turn++) {
      send.mockClear();
      await route(message(chatId, `/next ${topic}`), telegram, skills);
      expect(JSON.parse(state.readKV(`web_lesson:${topic}`)).visual).toEqual(visual);
      const messages = send.mock.calls.filter(([method]) => method === 'sendMessage').map(([, body]) => body);
      expect(messages.map(({ text }) => stripTelegramHtml(text))).toEqual([
        captions.join('\n'), expect.stringContaining(diagnostic),
      ]);
      expect(animate).toHaveBeenNthCalledWith(turn + 1, chatId, scene);
      expect(messages[0].reply_markup).toBeUndefined();
      expect(messages[1].reply_markup.inline_keyboard.flat()).toContainEqual(expect.objectContaining({ text: 'Skip' }));
    }
  } finally {
    vi.stubEnv('OPENTUTOR_VISUALS', '');
  }
});

it('sends resource facts inline on Telegram and when the lesson resumes (#516)', async () => {
  const topic = 'video-text';
  const chatId = 516;
  const resourceUrl = 'https://vimeo.com/123456';
  const resourceSummary = 'Alpha fell from 10 to 6 when the valve opened.';
  const resourceQuestion = 'What changed when the valve opened?';
  write(path.join(data, 'domains', topic, 'curriculum.json'), {
    topic: 'Video Text', slug: topic, lessons: [{ ...lesson(1), type: 'resource-drop', resources: [resourceUrl] }],
  });
  model.mockResolvedValueOnce(Response.json({ choices: [{ message: {
    content: JSON.stringify({ ...plan, resourceUrl, resourceSummary, resourceQuestion, resourceFollowUp: 'What would you measure next?' }),
  } }] }));
  for (let turn = 0; turn < 2; turn++) {
    await route(message(chatId, `/next ${topic}`), channel, skills);
    const shown = stripTelegramHtml(markdownToTelegramHTML(lastReply()[1]));
    expect(shown).toContain(`Text version: ${resourceSummary}`);
    expect(shown).toContain(resourceQuestion);
  }
});

it('enables shared lessons by default when BOT_SHARED_LESSONS is unset and supports /next empty + /switch (#295)', async () => {
  const { sharedLessonsEnabled, getSharedLessonState } = await import('../../platforms/messaging/shared-lesson-state.js');
  vi.stubEnv('BOT_SHARED_LESSONS', '');
  expect(sharedLessonsEnabled()).toBe(true);
  vi.stubEnv('BOT_SHARED_LESSONS', '0');
  expect(sharedLessonsEnabled()).toBe(false);
  vi.stubEnv('BOT_SHARED_LESSONS', 'false');
  expect(sharedLessonsEnabled()).toBe(false);
  vi.stubEnv('BOT_SHARED_LESSONS', '');

  // Owner /switch updates shared SQLite active_topics even for topics started on the web.
  const ownerState = await getSharedLessonState(11);
  await ownerState.updateProgress((p) => { p.active_topics = ['alpha', 'beta']; });
  await route(message(11, '/switch beta'), channel, skills);
  expect(lastReply()).toEqual([11, 'Switched to beta as your default topic.']);
  expect((await ownerState.readProgress()).active_topics[0]).toBe('beta');
});
