import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleChat } from '../../platforms/messaging/chat.js';
import { log } from '../../platforms/messaging/logger.js';
import { readVoice } from '../../platforms/messaging/voice.js';

vi.mock('../../platforms/messaging/voice.js', () => ({ readVoice: vi.fn() }));
vi.mock('../../platforms/messaging/chat.js', () => ({ handleChat: vi.fn() }));
vi.mock('../../platforms/messaging/lesson.js', async (importOriginal) => ({
  ...await importOriginal(), getActiveLesson: () => null, handleLessonAnswer: async () => false,
}));
vi.mock('../../platforms/messaging/onboarding.js', async (importOriginal) => ({
  ...await importOriginal(), isOnboarding: () => false,
}));
vi.mock('../../platforms/messaging/logger.js', () => ({
  runWithReqId: (fn) => fn(), log: { info: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

// The ordinary group route records membership even when chat is mocked (#296).
const data = mkdtempSync(join(tmpdir(), 'ot-dev-mode-'));
vi.stubEnv('OPENTUTOR_DATA_DIR', data);
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(data, { recursive: true, force: true });
});
const { createDevMode } = await import('../../platforms/messaging/dev-mode.js');
const { route } = await import('../../platforms/messaging/router.js');

const owner = 479;
const message = (text, fields = {}) => ({
  text, message_id: 11, chat: { id: owner, type: 'private' }, from: { id: owner }, ...fields,
});
const completed = { status: 'completed', summary: 'Tests passed.' };
let controller;
let channel;
let state;
let run;

function start() {
  controller = createDevMode({ owner, channel, read: () => state, write: (value) => { state = value; }, run });
  return controller;
}

const dispatch = (update, mode = controller) => route({ message: update }, channel, new Map(), mode);

beforeEach(() => {
  vi.clearAllMocks();
  state = null;
  channel = { sendMessage: vi.fn(), react: vi.fn() };
  run = vi.fn().mockResolvedValue(completed);
});

afterEach(() => {
  controller?.close();
  controller = null;
  vi.useRealTimers();
});

describe('Telegram owner dev routing (#479)', () => {
  it('introduces the engine by name when dev mode turns on, and stays short once it is on (#536)', async () => {
    controller = createDevMode({ owner, channel, read: () => state, write: (value) => { state = value; }, run, agentName: 'Codex' });
    await dispatch(message('[dev]'));
    const [, intro] = channel.sendMessage.mock.calls.at(-1);
    expect(intro).toMatch(/^Dev mode on 👋 I'm Codex, your coding agent for OpenTutor\./);
    expect(intro).toContain('[dev] status');
    expect(intro).toContain('[/dev]');
    await dispatch(message('[dev]'));
    expect(channel.sendMessage.mock.calls.at(-1)[1]).toBe('Dev mode is on. Send an instruction, or [/dev] to leave.');
    await dispatch(message('[dev] build it'));
    expect(channel.sendMessage).toHaveBeenCalledWith(owner, 'Working on it', expect.anything());
  });

  it('enters, acknowledges and quotes an instruction before tutor logging, then exits', async () => {
    start();
    await dispatch(message('[dev] first instruction'));
    expect(channel.react).toHaveBeenCalledWith(owner, 11, '👀');
    expect(channel.sendMessage).toHaveBeenCalledWith(owner, expect.stringMatching(/^Dev mode on 👋 I'm Claude Code,[\s\S]*\[\/dev\][\s\S]*Working on it\.$/), expect.objectContaining({ replyTo: 11 }));
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ instruction: 'first instruction' }));
    expect(handleChat).not.toHaveBeenCalled();
    expect(JSON.stringify(log.info.mock.calls)).not.toContain('first instruction');

    await dispatch(message('/help'));
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ instruction: '/help' }));
    await dispatch(message('[/dev]'));
    expect(state).toBeNull();
    await dispatch(message('Tutor again'));
    expect(handleChat).toHaveBeenCalledWith('Tutor again', owner, expect.any(Object), expect.any(Map));
  });

  it.each([
    ['non-owner sender in an owner chat', { from: { id: 480 } }],
    ['other private chat', { chat: { id: 480, type: 'private' }, from: { id: 480 } }],
    ['group with owner as sender', { chat: { id: -479, type: 'supergroup' } }],
    ['wrong chat type with matching IDs', { chat: { id: owner, type: 'group' } }],
    ['missing sender', { from: undefined }],
    ['bot sender', { from: { id: owner, is_bot: true } }],
    ['channel sender', { sender_chat: { id: -500 } }],
    ['proxied update', { is_automatic_forward: true }],
    ['modern forward', { forward_origin: { type: 'hidden_user' } }],
    ['legacy forward', { forward_date: 100 }],
    ['legacy forwarded user', { forward_from: { id: owner } }],
  ])('routes %s as ordinary tutor text even while the owner is active', async (_label, fields) => {
    vi.stubEnv('BOT_SHARED_LESSONS', '0');
    try {
      start();
      await dispatch(message('[dev]'));
      channel.sendMessage.mockClear();
      await dispatch(message('[dev] do something', fields));
      expect(handleChat).toHaveBeenCalledWith('[dev] do something', expect.any(Number), expect.any(Object), expect.any(Map));
      expect(channel.sendMessage).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      if (fields.chat?.id === -479) {
        expect(existsSync(join(data, 'workspace/groups/-479/config.json'))).toBe(true);
      }
    } finally {
      vi.stubEnv('BOT_SHARED_LESSONS', '');
    }
  });

  it('refuses scoped student messages independently of a matching owner ID', async () => {
    start();
    expect(await controller.handle(message('[dev] start'), { scoped: true })).toBe(false);
    expect(state).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it('treats tags as tutor text with the flag off', async () => {
    await dispatch(message('[dev] ordinary text'));
    expect(handleChat).toHaveBeenCalledWith('[dev] ordinary text', owner, expect.any(Object), expect.any(Map));
    expect(run).not.toHaveBeenCalled();
  });

  it('restores the mode across a restart and expires it proactively after 60 idle minutes', async () => {
    vi.useFakeTimers();
    start();
    await dispatch(message('[dev]'));
    controller.close();
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    start();
    await dispatch(message('after restart'));
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ instruction: 'after restart' }));
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    expect(state).not.toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state).toBeNull();
    expect(channel.sendMessage).toHaveBeenCalledWith(owner, 'Dev mode ended after 60 minutes idle.', expect.any(Object));
    await dispatch(message('back to tutor'));
    expect(handleChat).toHaveBeenCalledOnce();
  });

  it('uses a voice transcript only as an instruction while dev mode is active', async () => {
    start();
    await dispatch(message('[dev]'));
    readVoice.mockResolvedValue('[/dev]');
    const voice = { file_id: 'fake-voice' };
    await dispatch(message(undefined, { voice }));
    expect(readVoice).toHaveBeenCalledWith(voice, owner, channel, { echo: false });
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ instruction: '[/dev]' }));
    expect(state).not.toBeNull();
  });

  it('keeps concurrent instructions FIFO, reports identifiers, and stops only the active run', async () => {
    const finishes = [];
    run.mockImplementation(({ signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve({ status: 'stopped', summary: '' }), { once: true });
      finishes.push(() => resolve(completed));
    }));
    start();
    await Promise.all([
      dispatch(message('[dev] first')), dispatch(message('second')), dispatch(message('third')),
    ]);
    expect(run.mock.calls.map(([job]) => job.instruction)).toEqual(['first']);
    await dispatch(message('[dev] status'));
    expect(channel.sendMessage.mock.lastCall[1]).toMatch(/Current run: \S+\. Queue: \S+, \S+\./);
    expect(channel.sendMessage.mock.lastCall[1]).not.toMatch(/first|second|third/);
    await dispatch(message('[dev] stop'));
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[0][0].signal.aborted).toBe(true);
    expect(run.mock.calls[1][0].signal.aborted).toBe(false);
    finishes[1]();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(3));
    finishes[2]();
    expect(run.mock.calls.map(([job]) => job.instruction)).toEqual(['first', 'second', 'third']);
    expect(channel.sendMessage.mock.calls.some(([, text]) => text.startsWith('Dev run stopped'))).toBe(true);
  });
});
