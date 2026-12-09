import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/context.js', () => ({ buildOnboardingPrompt: vi.fn() }));
vi.mock('../../platforms/messaging/state.js', () => ({
  readProgress: vi.fn(),
  readUser: vi.fn(),
  writeUser: vi.fn(),
  updateProgress: vi.fn(),
}));
vi.mock('../../platforms/messaging/session.js', () => ({
  appendMessage: vi.fn(),
  clearSession: vi.fn(),
  getRecentHistory: vi.fn(),
}));
vi.mock('../../platforms/messaging/curriculum.js', () => ({ generateAndRegisterTopic: vi.fn() }));
vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), error: vi.fn() },
}));

import { extractConfirmedTopic, handleOnboarding, startOnboarding } from '../../platforms/messaging/onboarding.js';
import { readUser, writeUser, updateProgress } from '../../platforms/messaging/state.js';
import { appendMessage, clearSession, getRecentHistory } from '../../platforms/messaging/session.js';

import { generate } from '../../platforms/messaging/claude.js';
import { buildOnboardingPrompt } from '../../platforms/messaging/context.js';
import { generateAndRegisterTopic } from '../../platforms/messaging/curriculum.js';

describe('startOnboarding', () => {
  let channel;

  beforeEach(() => {
    vi.clearAllMocks();
    channel = { sendMessage: vi.fn() };
  });

  it('sends a concise, name-first welcome message', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await startOnboarding(123, channel, new Map());

    const message = channel.sendMessage.mock.calls[0][1];
    expect(channel.sendMessage).toHaveBeenCalledWith(123, message);
    expect(message.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(35);
    expect(message).toMatch(/\?/);
    expect(message).toContain('weirdly good at explaining things');
    expect(message).toContain('What’s your name?');
    expect(message).toContain('noble art of internet rabbit holes');
    expect(message).toContain('🐇');
    expect(updateProgress).toHaveBeenCalledOnce();
    expect(clearSession).toHaveBeenCalledWith(123);
    expect(appendMessage).toHaveBeenCalledWith(123, 'assistant', message);
  });

  it('starts onboarding at the name step', async () => {
    let progress;
    updateProgress.mockImplementation((update) => {
      progress = {};
      update(progress);
    });

    await startOnboarding(123, channel, new Map());

    expect(progress.onboarding.step).toBe('name');
  });

  it('varies the playful context question', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await startOnboarding(123, channel, new Map());
    const firstWelcome = channel.sendMessage.mock.calls[0][1];

    vi.clearAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    await startOnboarding(123, channel, new Map());
    const lastWelcome = channel.sendMessage.mock.calls[0][1];

    expect(lastWelcome).not.toBe(firstWelcome);
    expect(lastWelcome).toContain('1 a.m. question');
  });
});

describe('extractConfirmedTopic', () => {
  it('accepts only the explicit HTML topic marker', () => {
    expect(extractConfirmedTopic('<b>Topic:</b> Why Nations Fail')).toBe('Why Nations Fail');
  });

  // #290: the prompt asks for markdown; the older HTML marker still counts.
  it('accepts the markdown topic marker and stops at its line', () => {
    expect(extractConfirmedTopic('Great!\n**Topic:** Why Nations Fail\n**Level:** beginner')).toBe('Why Nations Fail');
    expect(extractConfirmedTopic('**Topic:**Statistics')).toBe('Statistics');
  });

  it.each([
    ['A* search algorithms', 'A* search algorithms'],
    ['Dijkstra and A* search', 'Dijkstra and A* search'],
    ['**A* search algorithms**', 'A* search algorithms'],
  ])('reads %s with its literal asterisk intact', (marked, topic) => {
    expect(extractConfirmedTopic(`**Topic:** ${marked}`)).toBe(topic);
  });

  it('does not infer a topic from ordinary tutor prose', () => {
    expect(extractConfirmedTopic('A couple quick things so I can pitch this right:')).toBeNull();
    expect(extractConfirmedTopic('I am building a curriculum for you.')).toBeNull();
  });
});

describe('confirmed onboarding profile (#324)', () => {
  const channel = { sendMessage: vi.fn(), sendTyping: vi.fn() };
  const history = [
    { role: 'user', content: "I'm Jane; I'd like to apply statistics at work." },
    { role: 'assistant', content: 'Assistant-only text' },
    { role: 'user', content: 'I prefer a steady pace.' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    buildOnboardingPrompt.mockReturnValue({});
    getRecentHistory.mockReturnValue(history);
    generate.mockResolvedValue({ text: '<b>Topic:</b> Statistics\n<b>Level:</b> beginner' });
    generateAndRegisterTopic.mockResolvedValue({ slug: 'statistics', intro: '' });
  });

  it('saves the learner’s words and uses the confirmed familiarity for the course', async () => {
    readUser.mockReturnValue('# Student Profile\n- **Educational level:** _(high school)_');
    await handleOnboarding('I prefer a steady pace.', 123, channel, new Map());

    expect.soft(writeUser).toHaveBeenCalledWith(expect.stringContaining(history[0].content));
    expect.soft(writeUser).toHaveBeenCalledWith(expect.stringContaining(history[2].content));
    expect.soft(writeUser).not.toHaveBeenCalledWith(expect.stringContaining(history[1].content));
    expect(generateAndRegisterTopic).toHaveBeenCalledWith('Statistics', expect.any(Map), 123, channel, 'beginner');
  });

  it('keeps an existing profile on subsequent onboarding', async () => {
    readUser.mockReturnValue('# Student Profile\n- **Name:** Jane');
    await handleOnboarding('I prefer a steady pace.', 123, channel, new Map());

    expect(readUser).toHaveBeenCalledOnce();
    expect(writeUser).not.toHaveBeenCalled();
  });
});

describe('onboarding replies are model markdown (#290)', () => {
  const channel = { sendMessage: vi.fn(), sendTyping: vi.fn() };
  beforeEach(() => {
    vi.clearAllMocks();
    buildOnboardingPrompt.mockReturnValue({});
    getRecentHistory.mockReturnValue([{ role: 'user', content: 'hi' }]);
    readUser.mockReturnValue('# Student Profile\n- **Name:** Jane');
  });

  it('converts a question once, and its numbered choices still become buttons', async () => {
    generate.mockResolvedValue({ text: 'Nice, **Jane** & friends!\n\nWhat is your goal?\n\n1. Work <career>\n\n2. *Fun*' });
    await handleOnboarding('hi', 123, channel, new Map());
    const [, text, options] = channel.sendMessage.mock.lastCall;
    expect(text).toBe('Nice, <b>Jane</b> &amp; friends!\n\nWhat is your goal?\n\n1. Work &lt;career&gt;\n\n2. <i>Fun</i>');
    expect(options.buttons.flat().map((b) => b.text)).toEqual(['1', '2']);
  });

  it('confirms a **Topic:** line, reads its level, and shows neither as raw markdown', async () => {
    generate.mockResolvedValue({ text: 'Perfect.\n**Topic:** Statistics\n**Level:** beginner' });
    generateAndRegisterTopic.mockResolvedValue({ slug: 'statistics', intro: 'Welcome to **stats**' });
    await handleOnboarding('hi', 123, channel, new Map());
    expect(generateAndRegisterTopic).toHaveBeenCalledWith('Statistics', expect.any(Map), 123, channel, 'beginner');
    const texts = channel.sendMessage.mock.calls.map(([, text]) => text);
    expect(texts[0]).toBe('Perfect.\n<b>Topic:</b> Statistics');
    expect(channel.sendMessage).toHaveBeenCalledWith(123, 'Welcome to **stats**', { markdown: true });
  });
});
