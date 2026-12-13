import { vi, describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

// #295 Phase 1: exercises the legacy lesson.js opt-out path until Phase 2 retires it.
vi.stubEnv('BOT_SHARED_LESSONS', '0');

vi.mock('../../platforms/messaging/config.js', () => ({
  PATHS: {
    root: '/tmp/opentutor-test',
    workspace: '/tmp/opentutor-test-workspace',
    domains: '/tmp/opentutor-test-domains',
  },
}));

vi.mock('../../platforms/messaging/claude.js', () => ({
  generate: vi.fn(),
}));

vi.mock('../../platforms/messaging/state.js', async () => ({
  // The bot's core state (#315): an instance of the mocked TutorState below.
  coreState: new (await import('../../lib/core/state.js')).TutorState(),
  getNextLesson: vi.fn(),
  markLessonComplete: vi.fn(),
  readCurriculum: vi.fn(),
  readDomainFile: vi.fn(() => null),
  writeDomainFile: vi.fn(),
  readUser: vi.fn(() => ''),
  readProgress: vi.fn(() => ({ active_topics: [], history: [] })),
  appendMemory: vi.fn(),
}));

vi.mock('../../platforms/messaging/session.js', () => ({
  appendMessage: vi.fn(),
}));

vi.mock('../../platforms/messaging/spaced-repetition.js', () => ({
  registerLessonConcepts: vi.fn(),
  getDueReviews: vi.fn(() => []),
  recordReview: vi.fn(),
}));

vi.mock('../../lib/core/state.js', () => {
  class MockTutorState {
    constructor() {}
    readDomainFile() { return null; }
    readUser() { return ''; }
  }
  return { TutorState: MockTutorState };
});

vi.mock('../../lib/core/db.js', () => ({
  openDatabaseFromEnv: vi.fn(() => null),
}));

vi.mock('../../lib/core/prompts.js', () => ({
  buildLessonPlanPrompt: vi.fn(() => ({ system: 'test', model: 'strong', outputMode: 'json' })),
  buildSocraticResponsePrompt: vi.fn(() => ({ system: 'test', model: 'cheap', outputMode: 'student' })),
}));

vi.mock('../../lib/core/student-model.js', () => ({
  buildStudentModel: vi.fn(() => ({ recentAccuracy: 0.5, overallAccuracy: 0.5, trend: 'steady', difficulty: { level: 3, label: 'standard', adjustment: 'none' }, engagement: 'steady', concepts: { solid: [], shaky: [] }, exerciseCount: 0, recommendations: [] })),
  formatStudentModel: vi.fn(() => ''),
}));

vi.mock('../../lib/core/deliberate-practice.js', () => ({
  evaluatePractice: vi.fn(() => ({ directives: [], observations: [], model: {}, timestamp: '' })),
  formatPracticeFeedback: vi.fn(() => ''),
  parseDirectives: vi.fn(() => []),
  applyDirectives: vi.fn(() => ({ blocked: false, blockedConcept: null, difficultyOverride: null, formatOverride: null, revisitConcepts: [], requireGoal: false })),
  reviewLesson: vi.fn((concept) => ({ plan: { diagnostic: `Explain ${concept}.` }, steps: ['diagnostic', 'followUp', 'application'] })),
  parseRetested: vi.fn(() => ({})),
  withRetest: vi.fn((retested) => retested),
  retestOutcome: vi.fn(() => null),
  namesConcept: vi.fn(() => true),
}));

vi.mock('../../platforms/messaging/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('fs');

// Must mock fs before importing the module
fs.readFileSync.mockImplementation(() => { throw new Error('ENOENT'); });
fs.mkdirSync.mockImplementation(() => {});
fs.writeFileSync.mockImplementation(() => {});
fs.renameSync.mockImplementation(() => {});
fs.existsSync.mockReturnValue(false);

const { getCorrectAnswer, getLessonContext, deliverNextLesson, stripAnswerKey } = await import(
  '../../platforms/messaging/lesson.js'
);

describe('answer parsing', () => {
  it('returns null when no answer stored', () => {
    expect(getCorrectAnswer('test-topic', 1)).toBeNull();
  });

  it('returns context object when no lesson context stored', () => {
    const ctx = getLessonContext('test-topic', 1);
    expect(ctx).toHaveProperty('topicSlug', 'test-topic');
  });

  it('removes the private answer key from student-facing exercise text', () => {
    expect(stripAnswerKey('✏️ Pick one\nA. One\nB. Two\ncorrect: B'))
      .toBe('✏️ Pick one\nA. One\nB. Two');
  });
});

describe('deliverNextLesson', () => {
  const channel = {
    sendMessage: vi.fn(),
    sendTyping: vi.fn(),
  };
  const skills = new Map();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends completion message when all lessons are done', async () => {
    const { getNextLesson, readCurriculum } = await import('../../platforms/messaging/state.js');
    getNextLesson.mockReturnValue(null);
    readCurriculum.mockReturnValue({ topic: 'Math', lessons: [1, 2, 3] });

    await deliverNextLesson('math', 123, channel, skills);

    expect(channel.sendMessage).toHaveBeenCalledWith(
      123,
      expect.stringContaining('completed all 3 lessons'),
    );
  });

  // #235: a BLOCK raised by the last lesson was never reviewed: "all done" came first.
  it('reviews a BLOCK the last lesson raised before saying all lessons are done', async () => {
    const { getNextLesson, readCurriculum } = await import('../../platforms/messaging/state.js');
    const { applyDirectives } = await import('../../lib/core/deliberate-practice.js');
    getNextLesson.mockReturnValue(null);
    readCurriculum.mockReturnValue({ topic: 'Math', lessons: [{ lesson: 1, title: 'Sets' }, { lesson: 2, title: 'Maps' }] });
    applyDirectives.mockReturnValueOnce({ blocked: true, blockedConcept: 'sets', difficultyOverride: null, formatOverride: null, revisitConcepts: [], requireGoal: false });

    await deliverNextLesson('math', 123, channel, skills);

    expect(channel.sendMessage).toHaveBeenCalledWith(123, expect.stringContaining('<b>sets</b>'));
    expect(channel.sendMessage).not.toHaveBeenCalledWith(123, expect.stringContaining('completed all'));
  });

  it.each([
    ["Bayes' theorem", "Bayes' theorem"],
    ['C** types & List<int>', 'C&#42;&#42; types &amp; List&lt;int&gt;'],
  ])('formats the fallback retrieval question for %s', async (concept, html) => {
    const { getNextLesson, readCurriculum } = await import('../../platforms/messaging/state.js');
    const { generate } = await import('../../platforms/messaging/claude.js');
    const { getDueReviews } = await import('../../platforms/messaging/spaced-repetition.js');
    getNextLesson.mockReturnValue({ lesson: 1, title: 'Sets', concepts: ['sets'] });
    readCurriculum.mockReturnValue({ topic: 'Math', lessons: [] });
    getDueReviews.mockReturnValueOnce([{ concept }]);
    generate.mockResolvedValueOnce({ text: JSON.stringify({ diagnostic: 'How would you describe a set to a friend?' }) });

    await deliverNextLesson('math', 123, channel, skills);

    expect(channel.sendMessage).toHaveBeenCalledWith(
      123, `Before we start — quick check: what's <b>${html}</b> and why does it matter?`, {},
    );
  });

  it('hands the lesson planner values read from the store, not the store (#146)', async () => {
    const { getNextLesson, readCurriculum } = await import('../../platforms/messaging/state.js');
    const { generate } = await import('../../platforms/messaging/claude.js');
    const { buildLessonPlanPrompt } = await import('../../lib/core/prompts.js');
    const { TutorState } = await import('../../lib/core/state.js');
    const reads = [
      vi.spyOn(TutorState.prototype, 'readDomainFile').mockImplementation((slug, file) => `${file} of ${slug}`),
      vi.spyOn(TutorState.prototype, 'readUser').mockReturnValue('PROFILE'),
    ];
    const { formatStudentModel } = await import('../../lib/core/student-model.js');
    formatStudentModel.mockReturnValueOnce('MODEL-TEXT');
    getNextLesson.mockReturnValue({ lesson: 1, title: 'Sets', concepts: ['sets'] });
    readCurriculum.mockReturnValue({ topic: 'Math', lessons: [] });
    generate.mockResolvedValue({ text: JSON.stringify({ diagnostic: 'How would you describe a set to a friend?' }) });

    await deliverNextLesson('math', 123, channel, skills);

    expect(buildLessonPlanPrompt).toHaveBeenCalledWith(skills, expect.objectContaining({ title: 'Sets' }), expect.objectContaining({
      teacherConfig: 'teacher.md of math',
      resources: 'resources.md of math', // #380: the planner picks the current pack from this file.
      teachingNotes: 'teaching-notes.md of math',
      conceptMap: 'concept-map.md of math',
      user: 'PROFILE',
      // The computed model, then the bot's own directives, as one text.
      studentModel: expect.stringMatching(/^MODEL-TEXT\n\n## Deliberate Practice Directives\n[\s\S]*MODE: /),
    }));
    for (const spy of reads) spy.mockRestore();
  });

  // #212: USER.md is the installation owner's (#324), so a group's lesson is not set in their world.
  it.each([
    ['a private chat', 123, true],
    ['a group', -100123, false],
    ['a scheduled group, whose id comes from the environment as text', '-100123', false],
  ])('personalizes examples only in %s', async (_case, chatId, personalize) => {
    const { getNextLesson, readCurriculum } = await import('../../platforms/messaging/state.js');
    const { generate } = await import('../../platforms/messaging/claude.js');
    const { buildLessonPlanPrompt } = await import('../../lib/core/prompts.js');
    getNextLesson.mockReturnValue({ lesson: 1, title: 'Sets', concepts: ['sets'] });
    readCurriculum.mockReturnValue({ topic: 'Math', lessons: [] });
    generate.mockResolvedValue({ text: JSON.stringify({ diagnostic: 'How would you describe a set to a friend?' }) });

    await deliverNextLesson('math', chatId, channel, skills);

    expect(buildLessonPlanPrompt).toHaveBeenCalledWith(skills, expect.anything(), expect.objectContaining({ personalize }));
  });
});
