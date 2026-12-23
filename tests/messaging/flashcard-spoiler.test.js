import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../platforms/messaging/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../platforms/messaging/context.js', () => ({ buildFlashcardPrompt: vi.fn() }));
vi.mock('../../platforms/messaging/spaced-repetition.js', () => ({ getDueReviews: vi.fn(() => []) }));
vi.mock('../../platforms/messaging/recall.js', () => ({ recordCardAnswer: vi.fn(async () => true) }));
vi.mock('../../platforms/messaging/state.js', () => ({
  appendMemory: vi.fn(),
  rememberReviewCard: vi.fn(),
  findReviewCard: vi.fn(),
  findSharedReviewCard: vi.fn(),
}));
vi.mock('../../platforms/messaging/shared-lesson-state.js', () => ({
  getSharedReviewState: vi.fn(async () => null),
}));
vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { parseFlashcard, handleFlashcardCallback } from '../../platforms/messaging/flashcard.js';
import { markdownToTelegramHTML } from '../../platforms/messaging/markdown.js';
import { findReviewCard } from '../../platforms/messaging/state.js';

describe('flashcard answer spoiler & text fallback (#623)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hides the answer behind a Telegram spoiler when plain-text flashcard includes an answer', () => {
    const card = parseFlashcard('What is a Nash equilibrium?\nAnswer: A profile where no player gains by deviating alone.');
    expect(card.type).toBe('buttons');
    expect(card.answer).toBe('A profile where no player gains by deviating alone.');
    expect(card.question).toContain('Answer (tap to reveal): ||A profile where no player gains by deviating alone.||');
    expect(markdownToTelegramHTML(card.question)).toContain('<tg-spoiler>A profile where no player gains by deviating alone.</tg-spoiler>');
  });

  it('extracts JSON question+answer cards without options into spoiler button cards', () => {
    const card = parseFlashcard(JSON.stringify({
      question: 'What does |x| measure?',
      answer: 'Distance from 0 | always >= 0',
    }));
    expect(card.type).toBe('buttons');
    expect(card.answer).toBe('Distance from 0 | always >= 0');
    const html = markdownToTelegramHTML(card.question);
    expect(html).toContain('<tg-spoiler>Distance from 0 | always &gt;= 0</tg-spoiler>');
  });

  it('reveals the plain-text answer when the learner taps Forgot', async () => {
    findReviewCard.mockReturnValue({
      chatId: 42,
      topic: 'game-theory',
      concept: 'Nash equilibrium',
      answer: 'No player gains by deviating alone <strict>',
    });
    const channel = {
      editMessageButtons: vi.fn(async () => {}),
      sendMessage: vi.fn(async () => {}),
    };
    await handleFlashcardCallback('fc::a1b2c3d4::wrong', 42, channel, 99);
    expect(channel.sendMessage).toHaveBeenCalledWith(
      42,
      expect.stringContaining('Answer: No player gains by deviating alone &lt;strict&gt;'),
    );
  });
});
