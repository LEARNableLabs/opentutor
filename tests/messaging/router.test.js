import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../platforms/messaging/commands.js', () => ({
  handleCommand: vi.fn(),
  isCommand: vi.fn(),
}));

vi.mock('../../platforms/messaging/callbacks.js', () => ({
  handleCallback: vi.fn(),
}));

vi.mock('../../platforms/messaging/onboarding.js', () => ({
  handleOnboarding: vi.fn(),
  isOnboarding: vi.fn(),
}));

vi.mock('../../platforms/messaging/chat.js', () => ({
  handleChat: vi.fn(),
}));

vi.mock('../../platforms/messaging/state.js', () => ({
  appendMemory: vi.fn(),
  isGroupChat: vi.fn(() => false),
  addGroupMember: vi.fn(),
}));

vi.mock('../../platforms/messaging/logger.js', () => ({
  runWithReqId: vi.fn((fn) => fn()),
  log: {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

import { route } from '../../platforms/messaging/router.js';
import { isCommand, handleCommand } from '../../platforms/messaging/commands.js';
import { handleCallback } from '../../platforms/messaging/callbacks.js';
import { handleChat } from '../../platforms/messaging/chat.js';
import { isOnboarding, handleOnboarding } from '../../platforms/messaging/onboarding.js';

describe('failure is visible to the student', () => {
  const channel = { sendMessage: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    isCommand.mockReturnValue(false);
    isOnboarding.mockReturnValue(false);
  });

  const message = { message: { text: 'hello', chat: { id: 7 }, from: { id: 7 } } };

  it('tells the student when a handler throws, instead of going silent', async () => {
    handleChat.mockRejectedValue(new Error('upstream 503'));

    await expect(route(message, channel, new Map())).resolves.toBeUndefined();

    expect(channel.sendMessage).toHaveBeenCalledTimes(1);
    const [chatId, text] = channel.sendMessage.mock.calls[0];
    expect(chatId).toBe(7);
    expect(text).toMatch(/again|\/next/i);   // offers a way to recover, exact wording not pinned
  });

  it('never leaks the underlying error to the student', async () => {
    handleChat.mockRejectedValue(new Error('ENOENT: spawn claude — /Users/someone/.env'));

    await route(message, channel, new Map());

    const [, text] = channel.sendMessage.mock.calls[0];
    expect(text).not.toMatch(/ENOENT|spawn|\.env|Users/);
  });

  it('stays quiet when the handler succeeds', async () => {
    handleChat.mockResolvedValue(undefined);
    await route(message, channel, new Map());
    expect(channel.sendMessage).not.toHaveBeenCalled();
  });
});

describe('route', () => {
  const channel = {};
  const skills = new Map();

  beforeEach(() => {
    vi.clearAllMocks();
    isCommand.mockReturnValue(false);
    isOnboarding.mockReturnValue(false);
  });

  it('routes callback queries to handleCallback', async () => {
    const update = { callback_query: { data: 'test', from: { id: 1 } } };
    await route(update, channel, skills);
    expect(handleCallback).toHaveBeenCalledWith(update.callback_query, channel, skills);
  });

  it('routes slash commands to handleCommand', async () => {
    isCommand.mockReturnValue(true);
    const update = { message: { text: '/help', chat: { id: 123 }, from: { id: 123 } } };
    await route(update, channel, skills);
    expect(handleCommand).toHaveBeenCalledWith('/help', 123, channel, skills);
  });

  it('routes text to handleOnboarding when onboarding is active', async () => {
    isOnboarding.mockReturnValue(true);
    const update = { message: { text: 'hello', chat: { id: 5 }, from: { id: 5 } } };
    await route(update, channel, skills);
    expect(handleOnboarding).toHaveBeenCalledWith('hello', 5, channel, skills);
  });

  it('routes plain text to handleChat', async () => {
    const update = { message: { text: 'teach me math', chat: { id: 7 }, from: { id: 7 } } };
    await route(update, channel, skills);
    expect(handleChat).toHaveBeenCalledWith('teach me math', 7, channel, skills);
  });

  it('ignores messages without text', async () => {
    const update = { message: { photo: {} } };
    await route(update, channel, skills);
    expect(handleCommand).not.toHaveBeenCalled();
    expect(handleChat).not.toHaveBeenCalled();
  });

  it('prefers callback_query over message', async () => {
    const update = {
      callback_query: { data: 'btn', from: { id: 1 } },
      message: { text: '/help', chat: { id: 1 }, from: { id: 1 } },
    };
    await route(update, channel, skills);
    expect(handleCallback).toHaveBeenCalled();
    expect(handleCommand).not.toHaveBeenCalled();
  });
});
