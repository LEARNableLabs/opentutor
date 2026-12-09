// #255: Telegram onboarding offers level, goal and time as buttons, and a tap records the option's words.
import { vi, describe, it, expect, beforeEach } from 'vitest';

const session = vi.hoisted(() => ({ log: [] }));
vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/state.js', () => ({
  readProgress: vi.fn(() => ({ onboarding: { active: true, step: 'needs-discovery' } })),
  readUser: vi.fn(() => ''),
  readRecentMemory: vi.fn(() => ''),
  writeUser: vi.fn(),
  updateProgress: vi.fn(),
}));
vi.mock('../../platforms/messaging/session.js', () => ({
  appendMessage: (_, role, content) => session.log.push({ role, content }),
  clearSession: vi.fn(),
  getRecentHistory: () => [...session.log],
}));
vi.mock('../../platforms/messaging/curriculum.js', () => ({ generateAndRegisterTopic: vi.fn() }));
vi.mock('../../platforms/messaging/logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { handleOnboarding, handleOnboardingCallback } from '../../platforms/messaging/onboarding.js';
import { buildOnboardingPrompt } from '../../platforms/messaging/context.js';
import { generate } from '../../platforms/messaging/claude.js';

const LEVEL = '🎯 Your level?\n1. <b>New</b> to it\n\n2. Know the basics &amp; more\n\nOr say it your way.';
const TIME = '❓ Time on a typical day?\n1. 5 minutes\n\n2. 20 minutes';

describe('Telegram onboarding choices (#255)', () => {
  let channel;
  const said = () => session.log.filter((turn) => turn.role === 'user').map((turn) => turn.content);
  const buttons = () => channel.sendMessage.mock.calls.flatMap((call) => call[2]?.buttons?.flat() ?? []);
  const ask = async (question, answer) => {
    generate.mockResolvedValueOnce({ text: question });
    await handleOnboarding(answer, 1, channel, new Map());
  };

  beforeEach(() => {
    vi.clearAllMocks();
    session.log.length = 0;
    channel = { sendMessage: vi.fn(), sendTyping: vi.fn() };
    generate.mockResolvedValue({ text: 'Noted.' });
  });

  it('asks one question per reply, covering level, goal and time', () => {
    const { system } = buildOnboardingPrompt(new Map());
    expect(system).toContain('Ask exactly one question per message');
    expect(system).toContain('their goal, their level in it, and the time they have');
    expect(system).not.toMatch(/four compact questions|in one compact reply/);
  });

  it('records the tapped option’s words', async () => {
    await ask(LEVEL, 'Jane');
    await handleOnboardingCallback(buttons()[1].callback_data, 1, channel, new Map());

    expect(said()).toEqual(['Jane', 'Know the basics & more']);
  });

  it('still takes a typed answer as written', async () => {
    await ask(LEVEL, 'Jane');
    await ask(TIME, 'somewhere in between');

    expect(said()).toEqual(['Jane', 'somewhere in between']);
  });

  it.each([['an earlier question', null], ['a button from before question ids', 'ot_2']])('refuses a tap on %s', async (_, data) => {
    await ask(LEVEL, 'Jane');
    const old = buttons()[1].callback_data;
    await ask(TIME, 'typed instead');
    generate.mockClear();
    await handleOnboardingCallback(data ?? old, 1, channel, new Map());

    expect(generate).not.toHaveBeenCalled();
    expect(said()).toEqual(['Jane', 'typed instead']);
    expect(channel.sendMessage).toHaveBeenLastCalledWith(1, expect.stringContaining('older question'));
  });
});
