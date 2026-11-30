import { vi, describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';

// #316 — /add of a course that already exists. Commands, onboarding, curriculum
// and state are REAL and run against a temp dir; the model and research are not.

const { PATHS } = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opentutor-add-existing-'));
  const workspace = path.join(root, 'workspace');
  const PATHS = {
    root,
    workspace,
    domains: path.join(root, 'domains'),
    progress: path.join(workspace, 'tutor', 'progress.json'),
    user: path.join(workspace, 'USER.md'),
    memory: path.join(workspace, 'memory'),
  };
  for (const dir of [PATHS.domains, PATHS.memory, path.dirname(PATHS.progress)]) fs.mkdirSync(dir, { recursive: true });
  return { PATHS };
});

vi.mock('../../scripts/bot/config.js', () => ({ PATHS }));
vi.mock('../../scripts/bot/claude.js', () => ({ generate: vi.fn() }));
vi.mock('../../scripts/bot/context.js', () => ({ buildOnboardingPrompt: vi.fn(() => ({})) }));
vi.mock('../../scripts/bot/session.js', () => ({ appendMessage: vi.fn(), clearSession: vi.fn(), getRecentHistory: vi.fn(() => []) }));
vi.mock('../../scripts/bot/lesson.js', () => ({ deliverNextLesson: vi.fn() }));
vi.mock('../../scripts/bot/quiz.js', () => ({ generateQuiz: vi.fn() }));
vi.mock('../../scripts/bot/scheduler.js', () => ({ startScheduler: vi.fn(), stopScheduler: vi.fn() }));
vi.mock('../../scripts/bot/spaced-repetition.js', () => ({ getDueReviews: vi.fn(), getRepetitionSummary: vi.fn() }));
vi.mock('../../scripts/bot/typing.js', () => ({ keepTyping: vi.fn(() => () => {}) }));
vi.mock('../../scripts/bot/logger.js', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../lib/core/research.js', () => ({
  researchTopic: vi.fn(async () => ({})),
  formatResearchContext: vi.fn(() => 'new material '.repeat(50)),
  searchWikipediaSummary: vi.fn(),
  verifyUrls: vi.fn(),
}));

const { generate } = await import('../../scripts/bot/claude.js');
const { researchTopic } = await import('../../lib/core/research.js');
const { handleCommand } = await import('../../scripts/bot/commands.js');
const { handleOnboarding } = await import('../../scripts/bot/onboarding.js');

const SLUG = 'game-theory';
const topicDir = path.join(PATHS.domains, SLUG);
const researchFile = path.join(topicDir, 'research.md');
// Shipped research.md files carry no `Generated:` line, which is what made them look stale.
const SHIPPED_RESEARCH = '# Research: Game Theory\n\nShipped sources.\n';
let channel;

const activeTopics = () => JSON.parse(fs.readFileSync(PATHS.progress, 'utf-8')).active_topics;
const sent = () => channel.sendMessage.mock.calls.map((call) => call[1]).join('\n');
// The refresh runs in the background; let it finish before looking.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.clearAllMocks();
  channel = { sendMessage: vi.fn(), sendTyping: vi.fn() };
  fs.rmSync(topicDir, { recursive: true, force: true });
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(path.join(topicDir, 'curriculum.json'), JSON.stringify({
    topic: 'Game Theory',
    lessons: [
      { lesson: 1, title: 'Players and payoffs', status: 'pending' },
      { lesson: 2, title: 'Dominant strategies', status: 'pending' },
    ],
  }));
  fs.writeFileSync(researchFile, SHIPPED_RESEARCH);
  fs.writeFileSync(path.join(PATHS.workspace, 'tutor', 'completions.json'),
    JSON.stringify({ [SLUG]: { 1: { date: '2026-01-01', engagement: 'delivered' } } }));
  fs.writeFileSync(PATHS.progress, JSON.stringify({ active_topics: ['math'], history: [] }));
});

afterAll(() => fs.rmSync(PATHS.root, { recursive: true, force: true }));

describe('/add of an existing course (#316)', () => {
  it('replies with the course and the student\'s progress, and makes it the default', async () => {
    await handleCommand('/add game theory', 1, channel, new Map());

    expect(sent()).toContain('Game Theory');
    expect(sent()).toContain('1/2 lessons');
    expect(sent()).toContain('Dominant strategies');
    expect(sent()).toContain('/next');
    expect(activeTopics()).toEqual([SLUG, 'math']);
    expect(generate).not.toHaveBeenCalled();
  });

  it('moves an already active course to the front without duplicating it', async () => {
    fs.writeFileSync(PATHS.progress, JSON.stringify({ active_topics: ['math', SLUG, 'art'] }));
    await handleCommand('/add game theory', 1, channel, new Map());
    expect(activeTopics()).toEqual([SLUG, 'math', 'art']);
  });

  it('says so when every lesson is done', async () => {
    fs.writeFileSync(path.join(PATHS.workspace, 'tutor', 'completions.json'),
      JSON.stringify({ [SLUG]: { 1: { date: '2026-01-01' }, 2: { date: '2026-01-02' } } }));
    await handleCommand('/add game theory', 1, channel, new Map());
    expect(sent()).toContain('2/2 lessons');
    expect(sent()).toContain('All lessons completed');
  });

  it('leaves a shipped research.md untouched', async () => {
    await handleCommand('/add game theory', 1, channel, new Map());
    await settle();
    expect(researchTopic).not.toHaveBeenCalled();
    expect(fs.readFileSync(researchFile, 'utf-8')).toBe(SHIPPED_RESEARCH);
  });

  it('still refreshes stale research for a topic the bot built', async () => {
    fs.writeFileSync(path.join(topicDir, 'plan.md'), '# Plan\n');
    await handleCommand('/add game theory', 1, channel, new Map());
    await settle();
    expect(fs.readFileSync(researchFile, 'utf-8')).toContain('new material');
  });

  it('onboarding confirming an existing course replies and makes it the default', async () => {
    generate.mockResolvedValue({ text: '<b>Topic:</b> Game Theory' });
    await handleOnboarding('game theory', 1, channel, new Map());
    expect(sent()).toContain('1/2 lessons');
    expect(activeTopics()).toEqual([SLUG, 'math']);
  });
});
