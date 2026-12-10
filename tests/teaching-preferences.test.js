import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  onboardingProfile,
  readTeachingPreferences,
  applyTeachingPreferences,
  preferencesRequest,
} from '../lib/core/onboarding-profile.js';
import { buildLessonPlanPrompt, buildSocraticResponsePrompt } from '../lib/core/prompts.js';
import { TutorStore } from '../lib/core/store.js';

describe('Saved teaching preferences (#560)', () => {
  let root;
  let storeA;
  let storeB;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-prefs-'));
    storeA = new TutorStore(root, { userId: 'acct-alice' });
    storeB = new TutorStore(root, { userId: 'acct-bob' });
  });

  afterEach(() => {
    storeA.close();
    storeB.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reads onboarding notes, edits explicit preferences, and clears individual preferences cleanly', () => {
    const initial = onboardingProfile([
      { role: 'user', content: 'Please keep explanations very short and use bicycle-repair examples.' },
    ], 'intermediate');

    expect(readTeachingPreferences(initial)).toEqual({
      explanationLength: '',
      exampleTopics: '',
      notes: '',
      onboardingNotes: '- Please keep explanations very short and use bicycle-repair examples.',
    });

    const edited = applyTeachingPreferences(initial, {
      explanationLength: 'Very short (2 sentences max)',
      exampleTopics: 'bicycle repair',
      notes: 'Use plain language',
    });
    expect(edited).toContain('- **Level:** intermediate');
    expect(edited).toContain('## Teaching preferences');
    expect(edited).toContain('- **Explanation length:** Very short (2 sentences max)');
    expect(edited).toContain('- **Preferred examples:** bicycle repair');
    expect(edited).toContain('- **Other preferences:** Use plain language');
    expect(readTeachingPreferences(edited)).toEqual({
      explanationLength: 'Very short (2 sentences max)',
      exampleTopics: 'bicycle repair',
      notes: 'Use plain language',
      onboardingNotes: '- Please keep explanations very short and use bicycle-repair examples.',
    });

    // Clearing one preference removes only that line; clearing onboarding notes removes that section.
    const clearedOne = applyTeachingPreferences(edited, {
      explanationLength: 'Very short (2 sentences max)',
      exampleTopics: '',
      notes: 'Use plain language',
      onboardingNotes: '',
    });
    expect(clearedOne).not.toContain('bicycle repair');
    expect(clearedOne).not.toContain('In their own words (from onboarding)');
    expect(clearedOne).toContain('Very short (2 sentences max)');
    expect(readTeachingPreferences(clearedOne)).toEqual({
      explanationLength: 'Very short (2 sentences max)',
      exampleTopics: '',
      notes: 'Use plain language',
      onboardingNotes: '',
    });
  });

  it('passes updated preferences into the next freshly generated lesson and omits cleared ones', async () => {
    const skills = new Map([['teaching-method', 'Socratic method.']]);
    const lesson = { day: 2, title: 'Dominant Strategies', module: 'Foundations', concepts: ['dominant strategy'] };

    const saved = await preferencesRequest(storeA, {
      method: 'POST',
      body: {
        explanationLength: 'Very short',
        exampleTopics: 'cooking and baking',
        notes: 'Skip jargon',
      },
    });
    expect(saved.status).toBe(200);

    const userAfterSave = storeA.readUser();
    const planPrompt = buildLessonPlanPrompt(skills, lesson, { user: userAfterSave }).system;
    const turnPrompt = buildSocraticResponsePrompt({ goal: 'Explain dominant strategy' }, 'answer', 'diagnostic', userAfterSave, { markdown: true }).system;
    expect(planPrompt).toContain('Very short');
    expect(planPrompt).toContain('cooking and baking');
    expect(turnPrompt).toContain('cooking and baking');

    // Clear preferred example topics and verify subsequent lessons no longer receive it.
    const cleared = await preferencesRequest(storeA, {
      method: 'POST',
      body: {
        explanationLength: 'Very short',
        exampleTopics: '',
        notes: 'Skip jargon',
      },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.exampleTopics).toBe('');

    const userAfterClear = storeA.readUser();
    const nextPlanPrompt = buildLessonPlanPrompt(skills, lesson, { user: userAfterClear }).system;
    expect(nextPlanPrompt).toContain('Very short');
    expect(nextPlanPrompt).not.toContain('cooking and baking');
  });

  it('keeps explicit preferences inside the 2,000-char lesson prompt budget and preserves long onboarding notes', () => {
    const longOnboarding = `# Student Profile\n\n## In their own words (from onboarding)\n- ${'word '.repeat(450)}TAIL_MARKER`;
    const updated = applyTeachingPreferences(longOnboarding, {
      explanationLength: 'Ultra concise',
      exampleTopics: 'sailing',
      onboardingNotes: readTeachingPreferences(longOnboarding).onboardingNotes,
    });
    expect(updated).toContain('TAIL_MARKER');
    expect(updated.indexOf('## Teaching preferences')).toBeLessThan(updated.indexOf('## In their own words'));
    const turnPrompt = buildSocraticResponsePrompt({ goal: 'Explain alpha' }, 'answer', 'diagnostic', updated, { markdown: true }).system;
    expect(turnPrompt).toContain('Ultra concise');
    expect(turnPrompt).toContain('sailing');
  });

  it('isolates saved preferences across accounts so account B cannot read or edit account A', async () => {
    await preferencesRequest(storeA, {
      method: 'POST',
      body: { explanationLength: 'Very short', exampleTopics: 'bicycle repair' },
    });

    const bobRead = await preferencesRequest(storeB, { method: 'GET' });
    expect(bobRead.status).toBe(200);
    expect(bobRead.body).toEqual({
      explanationLength: '',
      exampleTopics: '',
      notes: '',
      onboardingNotes: '',
    });

    await preferencesRequest(storeB, {
      method: 'POST',
      body: { explanationLength: 'Detailed', exampleTopics: 'astronomy' },
    });

    const aliceRead = await preferencesRequest(storeA, { method: 'GET' });
    expect(aliceRead.body.explanationLength).toBe('Very short');
    expect(aliceRead.body.exampleTopics).toBe('bicycle repair');
  });

  it('exposes saved teaching preferences in Account and distinguishes them from inferred observations', () => {
    const html = fs.readFileSync(new URL('../public/learn.html', import.meta.url), 'utf8');
    expect(html).toContain('id="teaching-preferences"');
    expect(html).toContain('Saved teaching preferences');
    expect(html).toMatch(/separate from what Tutor infers/i);
    expect(html).toContain('id="btn-clear-explanation-length"');
    expect(html).toContain('id="btn-clear-example-topics"');
    expect(html).toContain('id="btn-clear-onboarding-notes"');
  });
});
