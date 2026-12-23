import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../../platforms/messaging/state.js', () => ({
  readProgress: vi.fn(),
  updateProgress: vi.fn(),
  getTopicProgress: vi.fn(),
  listTopics: vi.fn(),
  readDomainFile: vi.fn(() => null),
  readCurriculum: vi.fn(() => ({ topic: 'Math', lessons: [] })),
}));

vi.mock('../../platforms/messaging/lesson.js', () => ({
  deliverNextLesson: vi.fn(),
}));

vi.mock('../../platforms/messaging/quiz.js', () => ({
  generateQuiz: vi.fn(),
}));

vi.mock('../../platforms/messaging/scheduler.js', () => ({
  startScheduler: vi.fn(),
  stopScheduler: vi.fn(),
}));

vi.mock('../../platforms/messaging/curriculum.js', () => ({
  generateAndRegisterTopic: vi.fn(),
}));

vi.mock('../../platforms/messaging/spaced-repetition.js', () => ({
  getDueReviews: vi.fn(),
  getRepetitionSummary: vi.fn(),
}));

vi.mock('../../platforms/messaging/onboarding.js', () => ({
  startOnboarding: vi.fn(),
}));

vi.mock('../../platforms/messaging/intro.js', () => ({ sendIntro: vi.fn() }));

vi.mock('../../platforms/messaging/logger.js', () => ({
  log: {
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

// The real one exits without a Telegram token.
vi.mock('../../platforms/messaging/config.js', () => ({ SCHEDULE: { timezone: 'America/Los_Angeles' }, TELEGRAM: { chatId: 123 } }));

vi.mock('../../platforms/messaging/shared-lesson-state.js', () => ({
  isScopedLessonChat: () => false,
  validTopicSlug: (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(s),
  getSharedLessonState: async () => ({
    readProgress: () => readProgress(),
    updateProgress: (fn) => updateProgress(fn),
    readCurriculum: (slug) => readCurriculum(slug),
    readDomainFile: (slug, file) => readDomainFile(slug, file),
  }),
  getSharedViewState: async () => null,
  getSharedReviewState: async () => null,
}));

import { isCommand, handleCommand } from '../../platforms/messaging/commands.js';
import { readProgress, updateProgress, getTopicProgress, listTopics, readCurriculum, readDomainFile } from '../../platforms/messaging/state.js';
import { deliverNextLesson } from '../../platforms/messaging/lesson.js';
import { startScheduler } from '../../platforms/messaging/scheduler.js';
import { generateAndRegisterTopic } from '../../platforms/messaging/curriculum.js';
import { getRepetitionSummary } from '../../platforms/messaging/spaced-repetition.js';
import { sendIntro } from '../../platforms/messaging/intro.js';
import { startOnboarding } from '../../platforms/messaging/onboarding.js';

describe('isCommand', () => {
  it('returns true for slash commands', () => {
    expect(isCommand('/help')).toBe(true);
    expect(isCommand('/next')).toBe(true);
    expect(isCommand('/add linear algebra')).toBe(true);
  });

  it('returns false for regular text', () => {
    expect(isCommand('hello')).toBe(false);
    expect(isCommand('what is calculus')).toBe(false);
  });
});

describe('handleCommand', () => {
  let channel;

  beforeEach(() => {
    vi.clearAllMocks();
    channel = { sendMessage: vi.fn(), sendTyping: vi.fn() };
  });

  it('/start gives a returning student the intro card, and a new one onboarding (#623)', async () => {
    readProgress.mockReturnValue({ active_topics: ['math'] });
    await handleCommand('/start', 123, channel, new Map());
    expect(sendIntro).toHaveBeenCalledWith(123, channel);
    expect(startOnboarding).not.toHaveBeenCalled();
    readProgress.mockReturnValue({ active_topics: [] });
    await handleCommand('/start', 123, channel, new Map());
    expect(startOnboarding).toHaveBeenCalled();
    expect(sendIntro).toHaveBeenCalledTimes(1);
  });

  it('/add with no topic says how to name one, since a bare reply is not collected (#623)', async () => {
    await handleCommand('/add', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(123, expect.stringContaining('/add how volcanoes work'));
    expect(generateAndRegisterTopic).not.toHaveBeenCalled();
  });

  it('sends help text for /help', async () => {
    await handleCommand('/help', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining('Commands'),
      expect.objectContaining({ buttons: expect.any(Array) }),
    );
  });

  it('help text lists available commands', async () => {
    await handleCommand('/help', 123, channel, new Map());
    const text = channel.sendMessage.mock.calls[0][1];
    expect(text).toContain('/next');
    expect(text).toContain('/quiz');
    expect(text).toContain('/progress');
    expect(text).toContain('/add');
  });

  // #290: the quick-start prompt asks for markdown, so the intro is sent as markdown for conversion.
  it('sends the /add quick-start intro as model markdown', async () => {
    generateAndRegisterTopic.mockResolvedValue({ slug: 'topology', intro: '**Topology** studies shape' });
    await handleCommand('/add topology', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(123, '**Topology** studies shape', { markdown: true });
  });

  it('responds to unknown commands with guidance', async () => {
    await handleCommand('/nonexistent', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining("don't know"),
    );
  });

  it('handles /next with no active topics', async () => {
    readProgress.mockReturnValue({ active_topics: [] });
    await handleCommand('/next', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining('/add'),
    );
  });

  it('handles /next with active topics', async () => {
    readProgress.mockReturnValue({ active_topics: ['math'] });
    await handleCommand('/next', 123, channel, new Map());
    expect(deliverNextLesson).toHaveBeenCalledWith('math', 123, channel, expect.anything());
  });

  // #163
  it('/progress shows the streak and each active topic', async () => {
    // Three days in a row up to today, counted by the streak the web shows too (#292).
    const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    readProgress.mockReturnValue({ active_topics: ['math'], schedule: { timezone: 'UTC' }, history: [day(2), day(1), day(0)].map((date) => ({ date })) });
    getTopicProgress.mockReturnValue({ topic: 'Math', percent: 50, completed: 1, total: 2, current: { title: 'Sets' } });
    getRepetitionSummary.mockReturnValue({ total: 0, due: 0, mastered: 0 });
    await handleCommand('/progress', 123, channel, new Map());
    const text = channel.sendMessage.mock.calls.at(-1)[1];
    expect(text).toContain('Streak: 3 days');
    expect(text).toContain('Math');
  });

  // #310: two lessons on one UTC date, and two days where the daily lessons are scheduled.
  it.each([
    ['the zone of the student\'s schedule', { timezone: 'America/Los_Angeles' }],
    ['the scheduler\'s default zone when the schedule names none', {}],
  ])('/progress counts the streak in %s', async (_name, schedule) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-10-01T23:30:00Z'));
    try {
      const history = ['2026-10-01T02:00:00.000Z', '2026-10-01T23:00:00.000Z'].map((at) => ({ date: '2026-10-01', at }));
      readProgress.mockReturnValue({ active_topics: ['math'], schedule, history });
      await handleCommand('/progress', 123, channel, new Map());
      expect(channel.sendMessage.mock.calls.at(-1)[1]).toContain('Streak: 2 days');
    } finally {
      vi.useRealTimers();
    }
  });

  it('/resume restarts the scheduler with the skills it was given', async () => {
    const skills = new Map([['teaching-method', 'x']]);
    updateProgress.mockImplementation((fn) => { const p = { schedule: { paused: true } }; fn(p); return p; });
    await handleCommand('/resume', 123, channel, skills);
    expect(startScheduler).toHaveBeenCalledWith({ paused: false }, channel, skills);
    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining('Lessons resumed'),
      expect.objectContaining({ buttons: [[{ text: '▶️ Next lesson', callback_data: 'go:next' }]] }),
    );
  });

  it('offers tap-to-switch buttons when /switch is sent with no arguments and multiple topics', async () => {
    readProgress.mockReturnValue({ active_topics: ['game-theory', 'ethics'] });
    await handleCommand('/switch', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining('Which topic'),
      {
        buttons: [[
          { text: '📖 game theory', callback_data: 'go:switch:game-theory' },
          { text: '📖 ethics', callback_data: 'go:switch:ethics' },
        ]],
      },
    );
  });

  it('attaches one-tap topic buttons on /topics', async () => {
    readProgress.mockReturnValue({ active_topics: ['game-theory'] });
    getTopicProgress.mockReturnValue({ topic: 'Game Theory', percent: 50, completed: 5, total: 10 });
    await handleCommand('/topics', 123, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining('Game Theory'),
      {
        buttons: [
          [{ text: '📖 Game Theory', callback_data: 'go:topic:game-theory' }],
          [{ text: '➕ New topic', callback_data: 'go:add' }],
        ],
      },
    );
  });

  it('/topics lists the active topics only, as /help says', async () => {
    readProgress.mockReturnValue({ active_topics: ['math'] });
    listTopics.mockReturnValue(Array.from({ length: 293 }, (_, i) => `shipped-${i}`));
    getTopicProgress.mockImplementation((slug) => ({ topic: slug === 'math' ? 'Math' : slug, percent: 0, completed: 0, total: 3 }));
    await handleCommand('/topics', 123, channel, new Map());
    const text = channel.sendMessage.mock.calls.at(-1)[1];
    expect(text).toContain('Math');
    expect(text).not.toContain('shipped-');
    expect(text.length).toBeLessThan(4096);
  });

  it('/topics splits a long list under Telegram\'s 4,096-character limit', async () => {
    const slugs = Array.from({ length: 100 }, (_, i) => `a-rather-long-topic-name-${i}`);
    readProgress.mockReturnValue({ active_topics: slugs });
    getTopicProgress.mockImplementation((slug) => ({ topic: slug, percent: 0, completed: 0, total: 30 }));
    await handleCommand('/topics', 123, channel, new Map());
    const sent = channel.sendMessage.mock.calls.map((call) => call[1]);
    expect(sent.length).toBeGreaterThan(1);
    for (const text of sent) expect(text.length).toBeLessThan(4096);
    expect(sent.join('\n')).toContain('a-rather-long-topic-name-99');
  });
});
