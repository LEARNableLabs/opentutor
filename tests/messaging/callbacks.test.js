import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../platforms/messaging/lesson.js', () => ({
  getActiveLesson: vi.fn(),
  handleLessonAnswer: vi.fn(),
}));

vi.mock('../../platforms/messaging/onboarding.js', () => ({
  handleOnboardingCallback: vi.fn(),
  isOnboarding: vi.fn(),
}));

vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { handleCallback } from '../../platforms/messaging/callbacks.js';
import { getActiveLesson, handleLessonAnswer } from '../../platforms/messaging/lesson.js';
import { handleOnboardingCallback, isOnboarding } from '../../platforms/messaging/onboarding.js';

describe('handleCallback', () => {
  const channel = {
    answerCallback: vi.fn(),
    sendMessage: vi.fn(),
    editMessageButtons: vi.fn(),
    sendTyping: vi.fn(),
  };
  const skills = new Map();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(['ex:math:1:A', 'ex:math:1:skip', 'ex:math:1:hint', 'topic_math', 'intensity_light'])(
    'acknowledges obsolete callback %s without acting on it (#294)',
    async (data) => {
      isOnboarding.mockReturnValue(true);
      const query = { id: 'obsolete', data, from: { id: 1 }, message: { chat: { id: 1 }, message_id: 10 } };

      await handleCallback(query, channel, skills);

      expect(channel.answerCallback).toHaveBeenCalledWith('obsolete');
      expect(channel.editMessageButtons).not.toHaveBeenCalled();
      expect(channel.sendMessage).not.toHaveBeenCalled();
      expect(handleOnboardingCallback).not.toHaveBeenCalled();
    },
  );

  it('does nothing for empty callback data', async () => {
    const query = { id: 'cb7', data: null, from: { id: 1 }, message: { chat: { id: 1 } } };
    await handleCallback(query, channel, skills);
    expect(channel.answerCallback).toHaveBeenCalledWith('cb7');
    expect(channel.sendMessage).not.toHaveBeenCalled();
  });

  it('turns a tapped number into an onboarding response', async () => {
    isOnboarding.mockReturnValue(true);
    const query = { id: 'cb8', data: 'ot_2', from: { id: 1 }, message: { chat: { id: 1 }, message_id: 10 } };

    await handleCallback(query, channel, skills);

    expect(channel.editMessageButtons).toHaveBeenCalledWith(1, 10, []);
    expect(handleOnboardingCallback).toHaveBeenCalledWith('ot_2', 1, channel, skills);
  });

  it('rejects number buttons from an expired onboarding question', async () => {
    isOnboarding.mockReturnValue(false);
    const query = { id: 'cb9', data: 'ot_2', from: { id: 1 }, message: { chat: { id: 1 }, message_id: 10 } };

    await handleCallback(query, channel, skills);

    expect(handleOnboardingCallback).not.toHaveBeenCalled();
    expect(channel.sendMessage).toHaveBeenCalledWith(1, expect.stringContaining('older question'));
  });
});

// #259 review: a suggested-answer button answers only the question it came with.
describe('suggested-answer buttons', () => {
  const channel = { answerCallback: vi.fn(), sendMessage: vi.fn(), editMessageButtons: vi.fn(), sendTyping: vi.fn() };
  const lesson = (step) => ({
    id: 'a1b2c3d4', topicSlug: 'game-theory', lessonDay: 3, steps: ['retrieval', 'diagnostic', 'followUp', 'application'], step,
    plan: { retrievalOptions: ['r0', 'r1', "I don't remember"], diagnosticOptions: ['d0', 'd1', "I'm not sure"] },
  });
  const tap = (data) => handleCallback({ id: 'cb', data, from: { id: 7 }, message: { chat: { id: 7 }, message_id: 70 } }, channel, new Map());
  beforeEach(() => vi.clearAllMocks());

  it('sends the tapped answer for the question being asked', async () => {
    getActiveLesson.mockReturnValue(lesson(1));
    await tap('ans:a1b2c3d4:diagnostic:1');
    expect(handleLessonAnswer).toHaveBeenCalledWith('d1', 7, channel, 1);
  });

  it('reads the cleaned list the buttons were built from, so a tap sends what it showed', async () => {
    getActiveLesson.mockReturnValue({ ...lesson(1), plan: { diagnosticOptions: ['d0', '  ', 'd1', "I'm not sure"] } });
    await tap('ans:a1b2c3d4:diagnostic:1'); // the second button shown is d1: the blank one was never shown
    expect(handleLessonAnswer).toHaveBeenCalledWith('d1', 7, channel, 1);
  });

  it.each([
    ['a question the lesson has moved past', 'ans:a1b2c3d4:retrieval:0'],
    ['a replanned lesson with the same topic, day and step', 'ans:99887766:diagnostic:0'],
    ['before lessons had ids', 'ans:game-theory:3:diagnostic:0'],
  ])('ignores a button from %s', async (_case, data) => {
    getActiveLesson.mockReturnValue(lesson(1));
    await tap(data);
    expect(handleLessonAnswer).not.toHaveBeenCalled();
    expect(channel.editMessageButtons).toHaveBeenCalledWith(7, 70, []);
    expect(channel.sendMessage).toHaveBeenCalledWith(7, expect.stringContaining('That question has passed'));
  });
});
