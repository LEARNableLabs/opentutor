import { describe, expect, it, vi } from 'vitest';

// #290: every prompt the bot sends asks for the markdown the web uses, never Telegram HTML.
vi.mock('../../platforms/messaging/config.js', () => ({
  PATHS: {
    skill: '/missing/skill', onboardingSkill: '/missing/onboarding', references: '/missing/references',
    templates: '/missing/templates', identity: '/missing/identity', soul: '/missing/soul', tgSoul: '/missing/tg-soul',
  },
}));
vi.mock('../../platforms/messaging/state.js', () => ({
  readUser: vi.fn(() => ''),
  readProgress: vi.fn(() => ({ onboarding: { active: true, step: 'name' }, active_topics: [] })),
  readRecentMemory: vi.fn(() => ''),
}));

import { buildChatPrompt, buildOnboardingPrompt, buildQuickStartPrompt } from '../../platforms/messaging/context.js';
import { TELEGRAM_MARKDOWN } from '../../lib/core/prompts.js';
import { buildQuickStartPrompt as coreQuickStart } from '../../lib/core/quick-start.js';

const skills = new Map();
const NO_HTML_ASK = /Telegram HTML|only Telegram|use <b>|<a href>/i;

describe('bot prompts ask for markdown (#290)', () => {
  it('the chat persona', () => {
    const { system } = buildChatPrompt(skills);
    expect(system).toContain(TELEGRAM_MARKDOWN);
    expect(system).not.toMatch(NO_HTML_ASK);
  });

  it('onboarding, with a markdown topic and level marker', () => {
    const { system } = buildOnboardingPrompt(skills);
    expect(system).toContain(TELEGRAM_MARKDOWN);
    expect(system).toContain('formatted exactly as: **Topic:** chosen topic');
    expect(system).toContain('**Level:** beginner, intermediate, or advanced');
    expect(system).not.toMatch(NO_HTML_ASK);
    expect(system).not.toContain('<b>Topic:</b>');
  });

  it.each([['the bot', () => buildQuickStartPrompt(skills, 'Topology', 'beginner', {}, '')],
    ['the core builder in telegram format', () => coreQuickStart(skills, 'Topology', 'beginner', {}, '', { format: 'telegram' })]])(
    'the quick-start taster and roadmap from %s', (_name, build) => {
      const { system } = build();
      expect(system).toContain(TELEGRAM_MARKDOWN);
      expect(system).toContain('type /next');
      expect(system).not.toMatch(NO_HTML_ASK);
    });
});
