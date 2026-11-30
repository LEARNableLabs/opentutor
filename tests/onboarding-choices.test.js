// #255: first-run onboarding offers choices for level, goal and time available.
import { describe, it, expect } from 'vitest';
import { buildOnboardingPrompt } from '../lib/core/prompts.js';

describe('web onboarding choices (#255)', () => {
  const { system } = buildOnboardingPrompt(new Map(), '', { availableTopics: ['game-theory'] });
  const asked = system.slice(system.indexOf('## On this page'));

  it.each([
    ['goal', /What brings them here\.\n<OPTIONS>[^<>]+<\/OPTIONS>/],
    ['level', /Their level in it\.\n<OPTIONS>[^<>]+<\/OPTIONS>/],
    ['time available', /How much time they have[^\n]*\n<OPTIONS>[^<>]+<\/OPTIONS>/],
  ])('asks for %s with choices', (_, question) => {
    expect(asked).toMatch(question);
  });

  // A tapped course ends onboarding without a model call, so a later question would never be asked.
  it('asks for time before suggesting courses', () => {
    expect(asked.indexOf('How much time')).toBeGreaterThan(-1);
    expect(asked.indexOf('How much time')).toBeLessThan(asked.indexOf('ready-made courses'));
  });
});
