// #623: the tutor introducing itself on /start and when the bot comes back up.
import { vi, describe, it, expect, beforeEach } from 'vitest';

let progress = {};
let open = null;
vi.mock('../../platforms/messaging/state.js', () => ({
  readProgress: () => progress,
  updateProgress: vi.fn(),
  readCurriculum: () => ({ topic: 'Behavioral Economics', lessons: [{ status: 'completed', title: 'Nudges' }, { status: 'pending', title: 'Anchoring' }] }),
  getTopicProgress: () => null,
}));
vi.mock('../../platforms/messaging/spaced-repetition.js', () => ({ getDueReviews: (_t, _n, p) => Object.keys(p.spaced_repetition || {}) }));
let scoped = false;
vi.mock('../../platforms/messaging/shared-lesson-state.js', () => ({
  getSharedViewState: async () => null,
  isScopedLessonChat: () => scoped,
  usesSharedLessons: (id) => id > 0,
  validTopicSlug: (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(s),
}));
vi.mock('../../platforms/messaging/shared-lesson.js', () => ({ openLesson: async () => open, resendOpenLesson: vi.fn(async () => !!open) }));
vi.mock('../../platforms/messaging/lesson.js', () => ({ deliverNextLesson: vi.fn() }));
vi.mock('../../platforms/messaging/commands.js', () => ({ handleCommand: vi.fn() }));
vi.mock('../../platforms/messaging/logger.js', () => ({ log: { warn: vi.fn(), info: vi.fn() } }));

import { introCard, introFor, greetOwnerOnStart, handleIntroButton, BOT_DESCRIPTION, BOT_SHORT_DESCRIPTION } from '../../platforms/messaging/intro.js';
import { deliverNextLesson } from '../../platforms/messaging/lesson.js';
import { resendOpenLesson } from '../../platforms/messaging/shared-lesson.js';
import { handleCommand } from '../../platforms/messaging/commands.js';

const callbacks = (card) => card.buttons.flat().map((b) => b.callback_data);
const HOUR = 3_600_000;

beforeEach(() => {
  progress = { active_topics: ['behavioral-economics'] };
  open = null;
  scoped = false;
  vi.clearAllMocks();
});

describe('introCard', () => {
  it('offers to resume an open lesson at its step, with titles escaped', () => {
    const card = introCard({ open: { title: 'Why <b> prices stick', step: 2, totalSteps: 5, topic: 'Econ' }, due: 2 });
    expect(card.text).toContain('<i>Why &lt;b&gt; prices stick</i> in <b>Econ</b>: step 3 of 5');
    expect(card.text).toContain('2 ideas ready for a quick review');
    expect(card.buttons[0]).toEqual([{ text: '▶️ Resume at step 3', callback_data: 'go:resume' }]);
    expect(callbacks(card)).toEqual(['go:resume', 'go:review', 'go:progress', 'go:add', 'go:help']);
  });

  it('names the next lesson, and leaves out review when nothing is due', () => {
    const card = introCard({ next: { topic: 'Econ', title: 'Anchoring', completed: 3, total: 27 } });
    expect(card.text).toContain('Next in <b>Econ</b> (3/27 done): <i>Anchoring</i>.');
    expect(callbacks(card)).toEqual(['go:next', 'go:progress', 'go:add', 'go:help']);
    expect(introCard({ next: { topic: 'Volcanoes', title: 'Why explode?', completed: 0, total: 9 } }).text).toContain('<i>Why explode?</i>\n');
  });

  it('gives a scoped chat only the commands it can use', () => {
    const card = introCard({ next: { topic: 'Econ', title: 'Anchoring', completed: 0, total: 5 }, due: 3, scoped: true });
    expect(callbacks(card)).toEqual(['go:next', 'go:progress', 'go:topics']);
    expect(card.text).not.toContain('review');
  });

  it('says it is back when the bot restarted', () => {
    expect(introCard({ restarted: true }).text).toMatch(/^<i>Back online\.<\/i>/);
    expect(introCard({}).text).not.toContain('Back online');
  });

  it('shows active streaks of 2+ days and hides 0 or 1 day streaks', () => {
    expect(introCard({ streak: 4 }).text).toContain('🔥 4-day streak.');
    expect(introCard({ streak: 1 }).text).not.toContain('streak');
    expect(introCard({ streak: 0 }).text).not.toContain('streak');
  });

  it('handles go:debrief by opening the Advisor/Tutor check-in prompt in private chats', async () => {
    const channel = { sendMessage: vi.fn(async () => {}) };
    await handleIntroButton('debrief', 42, channel, new Map());
    expect(channel.sendMessage).toHaveBeenCalledWith(
      42,
      expect.stringContaining('Tutor here.'),
      expect.objectContaining({ buttons: [[{ text: '▶️ Next lesson', callback_data: 'go:next' }, { text: '📊 Progress', callback_data: 'go:progress' }]] }),
    );
  });

  it('fits Telegram\'s description limits', () => {
    expect(BOT_DESCRIPTION.length).toBeLessThanOrEqual(512);
    expect(BOT_SHORT_DESCRIPTION.length).toBeLessThanOrEqual(120);
  });
});

describe('introFor', () => {
  it('reads the course, the open lesson and due reviews from saved state', async () => {
    progress.spaced_repetition = { a: {}, b: {} };
    open = { topicSlug: 'behavioral-economics', view: { lesson: { title: 'Anchoring' }, step: 1, totalSteps: 4 } };
    const card = await introFor(42);
    expect(card.text).toContain('<i>Anchoring</i> in <b>Behavioral Economics</b>: step 2 of 4');
    expect(card.text).toContain('2 ideas ready');
  });
});

describe('greetOwnerOnStart', () => {
  it('stays quiet while the owner has paused', async () => {
    const c = { sendMessage: vi.fn() };
    const write = vi.fn();
    expect(await greetOwnerOnStart(c, 42, { version: 'v', read: () => null, write, paused: () => true })).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(c.sendMessage).not.toHaveBeenCalled();
  });

  const channel = () => ({ sendMessage: vi.fn(async () => ({})) });

  it('greets on a new version, and the same version at most every six hours', async () => {
    let saved = { version: 'abc', at: 0 };
    const io = { read: () => saved, write: (g) => { saved = g; } };
    const c = channel();
    expect(await greetOwnerOnStart(c, 42, { version: 'abc', now: 5 * HOUR, ...io })).toBe(false);
    expect(await greetOwnerOnStart(c, 42, { version: 'def', now: 5 * HOUR, ...io })).toBe(true);
    expect(await greetOwnerOnStart(c, 42, { version: 'def', now: 10 * HOUR, ...io })).toBe(false);
    expect(await greetOwnerOnStart(c, 42, { version: 'def', now: 11 * HOUR + 1, ...io })).toBe(true);
    expect(c.sendMessage).toHaveBeenCalledTimes(2);
    expect(c.sendMessage.mock.calls[0][1]).toContain('Back online');
    expect(c.sendMessage.mock.calls[0][2].buttons.flat().length).toBeGreaterThan(0);
  });

  it('never greets a group or an unset chat', async () => {
    const c = channel();
    expect(await greetOwnerOnStart(c, -100, { version: 'x', read: () => null, write() {} })).toBe(false);
    expect(await greetOwnerOnStart(c, undefined, { version: 'x', read: () => null, write() {} })).toBe(false);
    expect(c.sendMessage).not.toHaveBeenCalled();
  });

  it('records the greeting before sending, and survives a failed send', async () => {
    let saved = null;
    const c = { sendMessage: vi.fn(async () => { throw new Error('Forbidden: bot was blocked by the user'); }) };
    await expect(greetOwnerOnStart(c, 42, { version: 'x', now: 1, read: () => saved, write: (g) => { saved = g; } })).resolves.toBe(false);
    expect(saved).toEqual({ version: 'x', at: 1 });
  });
});

describe('handleIntroButton', () => {
  it('shows the open question again instead of delivering a lesson', async () => {
    open = { topicSlug: 'volcanology', view: { step: 1, totalSteps: 4 } };
    await handleIntroButton('resume', 42, {}, 'skills');
    expect(resendOpenLesson).toHaveBeenCalledWith(42, {});
    expect(deliverNextLesson).not.toHaveBeenCalled();
    expect(handleCommand).not.toHaveBeenCalled();
  });

  it('sends a fresh card, not the next lesson, when the lesson closed since the card was sent', async () => {
    const channel = { sendMessage: vi.fn() };
    await handleIntroButton('resume', 42, channel, 'skills');
    expect(handleCommand).not.toHaveBeenCalled();
    expect(deliverNextLesson).not.toHaveBeenCalled();
    expect(channel.sendMessage).toHaveBeenCalledOnce();
    expect(channel.sendMessage.mock.calls[0][2].buttons.flat().map((b) => b.callback_data)).not.toContain('go:resume');
  });

  it('runs a listed command, and nothing else', async () => {
    await handleIntroButton('progress', 42, {}, 'skills');
    await handleIntroButton('pause', 42, {}, 'skills');
    await handleIntroButton('topic:game-theory', 42, {}, 'skills');
    await handleIntroButton('switch:ethics', 42, {}, 'skills');
    await handleIntroButton('topic:../bad', 42, {}, 'skills');
    await handleIntroButton('resume_sched', 42, {}, 'skills');
    expect(handleCommand.mock.calls).toEqual([
      ['/progress', 42, {}, 'skills'],
      ['/next game-theory', 42, {}, 'skills'],
      ['/switch ethics', 42, {}, 'skills'],
      ['/resume', 42, {}, 'skills'],
    ]);
  });
});
