import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/context.js', () => ({
  buildChatPrompt: vi.fn(() => ({ system: 'chat', model: 'cheap', outputMode: 'student' })),
}));
vi.mock('../../platforms/messaging/session.js', () => ({
  appendMessage: vi.fn(),
  getRecentHistory: vi.fn(),
}));
vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), error: vi.fn() },
}));
const mockSharedState = { readKV: vi.fn(async () => null) };
vi.mock('../../platforms/messaging/shared-lesson-state.js', () => ({
  getSharedViewState: vi.fn(async () => mockSharedState),
}));

import { handleChat } from '../../platforms/messaging/chat.js';
import { buildChatPrompt } from '../../platforms/messaging/context.js';
import { generate } from '../../platforms/messaging/claude.js';
import { getRecentHistory } from '../../platforms/messaging/session.js';

describe('handleChat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes role-preserving history without duplicating the newest user turn', async () => {
    const history = [
      { role: 'assistant', content: 'What would you like to learn?' },
      { role: 'user', content: 'Topology' },
    ];
    getRecentHistory.mockReturnValue(history);
    generate.mockResolvedValue({ text: '🧠 Let’s begin.' });
    const channel = { sendTyping: vi.fn().mockResolvedValue(), sendMessage: vi.fn().mockResolvedValue() };

    await handleChat('Topology', 42, channel, new Map());

    expect(generate).toHaveBeenCalledWith('chat', history, {
      model: 'cheap', outputMode: 'student',
    });
    expect(history.filter((turn) => turn.content === 'Topology')).toHaveLength(1);
  });

  // #290: the chat prompt asks for markdown, so the reply is converted here, once.
  it('converts the model\'s markdown reply to Telegram HTML', async () => {
    getRecentHistory.mockReturnValue([{ role: 'user', content: 'Explain' }]);
    generate.mockResolvedValue({ text: '**Key idea:** use `a < b` & <b>not raw</b>' });
    const channel = { sendTyping: vi.fn().mockResolvedValue(), sendMessage: vi.fn().mockResolvedValue() };

    await handleChat('Explain', 42, channel, new Map());

    expect(channel.sendMessage).toHaveBeenCalledExactlyOnceWith(
      42, '<b>Key idea:</b> use <code>a &lt; b</code> &amp; &lt;b&gt;not raw&lt;/b&gt;', {},
    );
  });

  it('passes saved private interests to buildChatPrompt in DMs and omits them in group chats', async () => {
    mockSharedState.readKV.mockResolvedValue({
      observations: [],
      context: [{ text: 'Builds robot arms' }, { text: 'Bakes sourdough' }],
    });
    getRecentHistory.mockReturnValue([{ role: 'user', content: 'Hi' }]);
    generate.mockResolvedValue({ text: 'Hey!' });
    const channel = { sendTyping: vi.fn().mockResolvedValue(), sendMessage: vi.fn().mockResolvedValue() };

    await handleChat('Hi', 42, channel, new Map());
    expect(buildChatPrompt).toHaveBeenLastCalledWith(expect.any(Map), {
      interests: ['Builds robot arms', 'Bakes sourdough'],
    });

    await handleChat('Hi group', -100123, channel, new Map());
    expect(buildChatPrompt).toHaveBeenLastCalledWith(expect.any(Map), { interests: [] });
  });
});
