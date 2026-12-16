import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import { lessonTurn } from '../lib/core/lesson-turn.js';
import { buildLessonPlanPrompt } from '../lib/core/prompts.js';
import { onboardingProfile } from '../lib/core/onboarding-profile.js';

// #212: the planner had the profile in front of it, but nothing asked it to set its examples there.
const NURSE = onboardingProfile([
  { role: 'user', content: 'I am a nurse on a cardiac ward and want to read the audits we get.' },
]);
const TEMPLATE = fs.readFileSync(new URL('../workspace/templates/USER.md', import.meta.url), 'utf8');
const THEIR_WORLD = 'Set the example in the diagnostic question and the application scenario in the student\'s world when the student-profile section says something about their work, goals or interests';
const GENERIC = 'Set the example in the diagnostic question and the application scenario in a generic real-world setting';
const NO_INVENTING = 'Never invent a fact about the student';

// The planner's system prompt, as the web lesson sends it to a stub model.
async function plannerSystem(user) {
  const generate = vi.fn(async () => ({
    text: JSON.stringify({ goal: 'g', diagnostic: 'What is a mean?', followUp: 'f', application: 'a' }),
  }));
  const kv = new Map();
  const state = {
    async readKV(k) { return kv.get(k) ?? null; },
    async compareAndSetLesson(key, version, next) {
      if (kv.get(key)?.turnVersion !== version) return false;
      kv.set(key, next);
      return true;
    },
    async readUser() { return user; },
    async readProgress() { return { active_topics: [], history: [] }; },
    getNextLesson() { return this.readCurriculum().lessons[0]; },
    readCurriculum() { return { topic: 'Statistics', lessons: [{ lesson: 1, title: 'Means', concepts: ['mean'] }] }; },
    readDomainFile() { return null; },
  };
  const { status } = await lessonTurn({ state, skills: new Map(), getAdapter: async () => ({ generate }) }, { topicSlug: 'statistics' });
  expect(status).toBe(200);
  return generate.mock.calls[0][0];
}

describe('lesson examples in the student\'s world (#212)', () => {
  it('asks the planner to use the ward a nurse described, without inventing more', async () => {
    const system = await plannerSystem(NURSE);
    expect(system).toContain('nurse on a cardiac ward');
    expect(system).toContain(THEIR_WORLD);
    expect(system).toContain(NO_INVENTING);
    expect(system).not.toContain(GENERIC);
  });

  it.each([
    ['empty', ''],
    ['missing', null],
    ['the untouched template', TEMPLATE],
  ])('asks for generic examples when the profile is %s', async (_case, user) => {
    const system = await plannerSystem(user);
    expect(system).toContain(GENERIC);
    expect(system).toContain(NO_INVENTING);
    expect(system).not.toContain(THEIR_WORLD);
  });

  // #225: a profile that mentions another subject must not take the lesson over.
  it('lets the profile choose the setting only', () => {
    const { system } = buildLessonPlanPrompt(new Map(), { lesson: 1 }, { user: NURSE });
    expect(system).toContain('The profile chooses the setting only');
  });

  it('keeps generic examples when the caller turns personalization off', () => {
    const { system } = buildLessonPlanPrompt(new Map(), { lesson: 1 }, { user: NURSE, personalize: false });
    expect(system).toContain(GENERIC);
    expect(system).not.toContain(THEIR_WORLD);
  });
});
