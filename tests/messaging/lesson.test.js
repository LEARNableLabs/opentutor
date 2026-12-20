import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../platforms/messaging/shared-lesson.js', () => ({
  deliverSharedLesson: vi.fn(),
  answerSharedLesson: vi.fn(),
}));

import { deliverNextLesson, handleLessonAnswer } from '../../platforms/messaging/lesson.js';
import { deliverSharedLesson, answerSharedLesson } from '../../platforms/messaging/shared-lesson.js';

describe('Telegram lesson delegation (#295)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('delegates deliverNextLesson directly to deliverSharedLesson', async () => {
    const channel = { sendMessage: vi.fn() };
    const skills = new Map();
    await deliverNextLesson('game-theory', 42, channel, skills, -100, { scheduled: true });
    expect(deliverSharedLesson).toHaveBeenCalledWith('game-theory', 42, channel, skills, -100, { scheduled: true });
  });

  it('delegates handleLessonAnswer directly to answerSharedLesson', async () => {
    const channel = { sendMessage: vi.fn() };
    const options = { callbackData: 'sl:abc:0', messageId: 9 };
    answerSharedLesson.mockResolvedValueOnce(true);
    const handled = await handleLessonAnswer('Take turns', 42, channel, options);
    expect(handled).toBe(true);
    expect(answerSharedLesson).toHaveBeenCalledWith('Take turns', 42, channel, options);
  });
});
