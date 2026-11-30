import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

// #25: a Telegram voice message is transcribed and handled as typed text. Every outside call is
// stubbed: no test reaches Telegram or a paid transcription API.

vi.mock('../../scripts/bot/commands.js', () => ({
  handleCommand: vi.fn(),
  isCommand: vi.fn((text) => text.startsWith('/')),
}));
vi.mock('../../scripts/bot/callbacks.js', () => ({ handleCallback: vi.fn() }));
vi.mock('../../scripts/bot/onboarding.js', () => ({ handleOnboarding: vi.fn(), isOnboarding: vi.fn() }));
vi.mock('../../scripts/bot/chat.js', () => ({ handleChat: vi.fn() }));
vi.mock('../../scripts/bot/lesson.js', () => ({ getActiveLesson: vi.fn(), handleLessonAnswer: vi.fn() }));
vi.mock('../../scripts/bot/spaced-repetition.js', () => ({ recordReview: vi.fn() }));
vi.mock('../../scripts/bot/state.js', () => ({
  appendMemory: vi.fn(),
  findReviewCard: vi.fn(),
  isGroupChat: vi.fn(() => false),
  addGroupMember: vi.fn(),
}));
const { log, logged } = vi.hoisted(() => {
  const logged = [];
  const log = Object.fromEntries(['info', 'debug', 'warn', 'error']
    .map((level) => [level, (...args) => logged.push(args)]));
  return { log, logged };
});
vi.mock('../../scripts/bot/logger.js', () => ({ runWithReqId: (fn) => fn(), log, logger: log }));

import { route } from '../../scripts/bot/router.js';
import { handleCommand } from '../../scripts/bot/commands.js';
import { handleChat } from '../../scripts/bot/chat.js';
import { handleOnboarding, isOnboarding } from '../../scripts/bot/onboarding.js';
import { getActiveLesson, handleLessonAnswer } from '../../scripts/bot/lesson.js';
import { isGroupChat, addGroupMember } from '../../scripts/bot/state.js';
import { TelegramChannel } from '../../scripts/bot/channels/telegram.js';

const TOKEN = '123:SECRET-TOKEN';
const SPOKEN = 'the gradient points uphill';
const AUDIO = 'OggS-not-really-audio';
const skills = new Map();
let channel;
let calls;
let replies;
let chat = 100; // each test its own chat: the unavailable notice is sent once per chat

function stubFetch(overrides = {}) {
  replies = {
    getFile: () => Response.json({ ok: true, result: { file_path: 'voice/file_1.oga' } }),
    download: () => new Response(AUDIO),
    transcribe: () => Response.json({ text: ` ${SPOKEN} ` }),
    ...overrides,
  };
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const u = String(url);
    const kind = u.includes('/audio/transcriptions') ? 'transcribe' : u.includes('/file/bot') ? 'download' : u.split('/').pop();
    calls.push({ kind, url: u, init });
    if (!replies[kind]) throw new Error(`unexpected request: ${kind}`);
    return replies[kind](u, init);
  }));
}

const voiceUpdate = (voice = {}) => ({
  message: { chat: { id: chat }, from: { id: chat, first_name: 'Ada' }, voice: { file_id: 'v1', duration: 5, file_size: 900, ...voice } },
});
const said = () => channel.sendMessage.mock.calls.map(([, text]) => text);
const send = (voice) => route(voiceUpdate(voice), channel, skills);

beforeEach(() => {
  vi.clearAllMocks();
  logged.length = 0;
  chat += 1;
  vi.stubEnv('OPENAI_API_KEY', 'sk-openai-test');
  for (const name of ['GROQ_API_KEY', 'WHISPER_BACKEND', 'OPENAI_BASE_URL', 'OPENAI_TRANSCRIBE_MODEL', 'GROQ_TRANSCRIBE_MODEL']) vi.stubEnv(name, '');
  stubFetch();
  channel = new TelegramChannel({ token: TOKEN });
  vi.spyOn(channel, 'sendMessage').mockResolvedValue({});
  vi.spyOn(channel, 'sendTyping').mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('voice messages are handled as typed text (#25)', () => {
  it('answers the active lesson, after showing what was heard', async () => {
    getActiveLesson.mockReturnValue({ id: 'x' });
    await send();
    expect(handleLessonAnswer).toHaveBeenCalledWith(SPOKEN, chat, channel);
    expect(said()).toHaveLength(1);
    expect(said()[0]).toContain(SPOKEN);
    expect(said()[0]).toMatch(/misheard/i);
    expect(channel.sendMessage.mock.invocationCallOrder[0]).toBeLessThan(handleLessonAnswer.mock.invocationCallOrder[0]);
  });

  it('continues onboarding', async () => {
    getActiveLesson.mockReturnValue(null);
    isOnboarding.mockReturnValue(true);
    await send();
    expect(handleOnboarding).toHaveBeenCalledWith(SPOKEN, chat, channel, skills);
  });

  it('goes to general chat', async () => {
    getActiveLesson.mockReturnValue(null);
    isOnboarding.mockReturnValue(false);
    await send();
    expect(handleChat).toHaveBeenCalledWith(SPOKEN, chat, channel, skills);
  });

  it('tracks a group member as a typed message does', async () => {
    isGroupChat.mockReturnValueOnce(true);
    await send();
    expect(addGroupMember).toHaveBeenCalledWith(chat, chat, 'Ada');
  });

  it('never runs a command from a transcript', async () => {
    stubFetch({ transcribe: () => Response.json({ text: '/pause' }) });
    await send();
    expect(handleCommand).not.toHaveBeenCalled();
  });

  it.each([['Skip.', 'Skip'], ['Move on!', 'Move on'], ['Go deeper.', 'Go deeper'], ['It is next.', 'It is next.']])(
    'a spoken control phrase works despite punctuation: %s', async (heard, handled) => {
      stubFetch({ transcribe: () => Response.json({ text: heard }) });
      getActiveLesson.mockReturnValue({ id: 'x' });
      await send();
      expect(handleLessonAnswer).toHaveBeenCalledWith(handled, chat, channel);
    });

  it('shows markup in a transcript literally, in messages Telegram accepts', async () => {
    const long = `<b>a & b</b> __init__ **x** ${'word '.repeat(1500)}end`;
    stubFetch({ transcribe: () => Response.json({ text: long }) });
    getActiveLesson.mockReturnValue(null);
    isOnboarding.mockReturnValue(false);
    await send();
    expect(said().length).toBeGreaterThan(1);
    expect(said()[0]).toContain('&lt;b&gt;a &amp; b&lt;/b&gt; &#95;&#95;init&#95;&#95; &#42;&#42;x&#42;&#42;');
    expect(said().at(-1)).toContain('end');
    for (const text of said()) expect(text.replace(/<\/?i>/g, '').replace(/&[#\w]+;/g, '.').length).toBeLessThan(4096);
    expect(handleChat.mock.calls[0][0]).toBe(long);
  });
});

describe('transcription backends (#25)', () => {
  const transcription = () => calls.find((c) => c.kind === 'transcribe');

  it('uses OpenAI Whisper with its key, as an .ogg file', async () => {
    await send();
    const { url, init } = transcription();
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(init.headers.Authorization).toBe('Bearer sk-openai-test');
    expect(init.body.get('model')).toBe('whisper-1');
    // Telegram names voice files .oga, which the transcription APIs do not list.
    expect(init.body.get('file').name).toBe('voice.ogg');
    expect(await init.body.get('file').text()).toBe(AUDIO);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(calls.find((c) => c.kind === 'download').url).toBe(`https://api.telegram.org/file/bot${TOKEN}/voice/file_1.oga`);
  });

  it('keeps an OPENAI_BASE_URL key on its own endpoint, with a chosen model', async () => {
    vi.stubEnv('OPENAI_BASE_URL', 'https://gateway.example/v1/');
    vi.stubEnv('OPENAI_TRANSCRIBE_MODEL', 'my-model');
    await send();
    expect(transcription().url).toBe('https://gateway.example/v1/audio/transcriptions');
    expect(transcription().init.body.get('model')).toBe('my-model');
  });

  it('prefers Groq when its key is set, and never sends it the OpenAI one', async () => {
    vi.stubEnv('GROQ_API_KEY', 'gsk-test');
    vi.stubEnv('OPENAI_BASE_URL', 'https://gateway.example/v1');
    await send();
    expect(transcription().url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect(transcription().init.headers.Authorization).toBe('Bearer gsk-test');
    expect(transcription().init.body.get('model')).toBe('whisper-large-v3-turbo');
  });

  it('WHISPER_BACKEND=openai overrides the preference', async () => {
    vi.stubEnv('GROQ_API_KEY', 'gsk-test');
    vi.stubEnv('WHISPER_BACKEND', 'openai');
    await send();
    expect(transcription().url).toBe('https://api.openai.com/v1/audio/transcriptions');
  });

  it.each([
    ['no key', { OPENAI_API_KEY: '' }],
    ['a backend whose key is missing', { WHISPER_BACKEND: 'groq' }],
    ['the unimplemented local backend', { WHISPER_BACKEND: 'local' }],
  ])('with %s, says once that voice is unavailable and does nothing else', async (_what, env) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    isGroupChat.mockReturnValue(true);
    await send();
    await send();
    isGroupChat.mockReturnValue(false);
    expect(said()).toHaveLength(1);
    expect(said()[0]).toMatch(/voice messages aren't available/i);
    expect(calls).toEqual([]);
    for (const handler of [handleLessonAnswer, handleChat, handleOnboarding, addGroupMember, channel.sendTyping]) {
      expect(handler).not.toHaveBeenCalled();
    }
  });
});

describe('limits and failures (#25)', () => {
  const nothingHandled = () => {
    for (const handler of [handleLessonAnswer, handleChat, handleOnboarding]) expect(handler).not.toHaveBeenCalled();
  };

  it.each([
    ['too long', { duration: 301 }, /5 minutes/],
    ['too large', { file_size: 5 * 1024 * 1024 + 1 }, /too large/],
  ])('refuses a message that is %s before fetching it', async (_what, voice, notice) => {
    await send(voice);
    expect(calls).toEqual([]);
    expect(said()).toEqual([expect.stringMatching(notice)]);
    nothingHandled();
  });

  it('accepts a message at both limits', async () => {
    await send({ duration: 300, file_size: 5 * 1024 * 1024 });
    expect(calls.map((c) => c.kind)).toEqual(['getFile', 'download', 'transcribe']);
  });

  it('stops a download over the size limit when Telegram stated no size', async () => {
    const cancel = vi.fn();
    const chunk = new Uint8Array(1024 * 1024);
    stubFetch({ download: () => new Response(new ReadableStream({ pull: (c) => c.enqueue(chunk), cancel })) });
    await send({ file_size: undefined });
    expect(cancel).toHaveBeenCalled();
    expect(calls.map((c) => c.kind)).toEqual(['getFile', 'download']);
    expect(said()).toEqual([expect.stringMatching(/too large/)]);
    nothingHandled();
  });

  it.each([
    ['getFile', { getFile: () => Response.json({ ok: false, description: 'Bad Request' }) }],
    ['the download', { download: () => new Response('gone', { status: 404 }) }],
    ['the download connection', { download: () => { throw new TypeError(`cannot reach /file/bot${TOKEN}/x`); } }],
    ['transcription', { transcribe: () => new Response(`echo ${SPOKEN} sk-openai-test`, { status: 500 }) }],
    ['the transcription reply', { transcribe: () => new Response(`${SPOKEN} is not JSON`) }],
  ])('tells the student when %s fails, and logs nothing private', async (_what, broken) => {
    vi.useFakeTimers(); // getFile is retried with a backoff
    stubFetch(broken);
    const done = send();
    await vi.runAllTimersAsync();
    await done;
    expect(said()).toEqual([expect.stringMatching(/couldn't transcribe.*type/is)]);
    nothingHandled();
    const output = logged.map((args) => args.map((a) => `${JSON.stringify(a)} ${a?.err?.message ?? ''}`).join(' ')).join('\n');
    for (const secret of [SPOKEN, AUDIO, TOKEN, 'sk-openai-test']) expect(output).not.toContain(secret);
  });

  it.each(['getFile', 'download', 'transcribe'])('times out a %s call that never answers', async (kind) => {
    // AbortSignal.timeout runs on a real clock, so hand out signals the test can expire at once.
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('timed out', 'TimeoutError')));
    const real = { ...replies };
    stubFetch({
      [kind]: (url, init) => new Promise((resolve, reject) => {
        if (init.signal?.aborted) reject(init.signal.reason);
      }),
    });
    for (const other of Object.keys(real)) if (other !== kind) replies[other] = real[other];
    vi.useFakeTimers();
    const done = send();
    await vi.runAllTimersAsync();
    await done;
    expect(timeout).toHaveBeenCalled();
    expect(said()).toEqual([expect.stringMatching(/couldn't transcribe/i)]);
    nothingHandled();
  });

  it('says so when there were no words', async () => {
    stubFetch({ transcribe: () => Response.json({ text: '  ' }) });
    await send();
    expect(said()).toEqual([expect.stringMatching(/couldn't hear any words/i)]);
    nothingHandled();
  });

  it('logs neither audio nor transcript on success', async () => {
    await send();
    const output = JSON.stringify(logged);
    for (const secret of [SPOKEN, AUDIO, TOKEN, 'sk-openai-test']) expect(output).not.toContain(secret);
  });
});
