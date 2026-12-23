import { it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { buildSocraticResponsePrompt, buildLessonPlanPrompt, buildOnboardingPrompt, buildDemoPrompt, VOICE, teachingFallback } from '../lib/core/prompts.js';
import { chatTurn } from '../api/chat.js';
import { buildQuickStartPrompt } from '../lib/core/quick-start.js';

// #256: one voice for everything a student reads, so the wit and the engagement rules
// can't drift apart between the web, Telegram and the chat.
const PLAN = { goal: 'g', diagnostic: 'd', followUp: 'f', application: 'a', commonMisconceptions: [] };

it('names the voice once, with the wit, its limits and the engagement rules', () => {
  expect(VOICE).toMatch(/^## Voice/);
  // #509: playful and charismatic, not dry or preachy.
  expect(VOICE).toMatch(/playful/);
  expect(VOICE).toMatch(/capable adult/);
  expect(VOICE).toMatch(/Don't lecture, moralise/);
  expect(VOICE).toMatch(/dry or playful/);
  expect(VOICE).toMatch(/Never more than one per reply/);
  expect(VOICE).toMatch(/frustrated/);
  expect(VOICE).toMatch(/never a definition/i);
  // The step's rules win: wit never adds or replaces a question, never stretches a reply.
  expect(VOICE).toMatch(/length limit and its question rule come first/);
  expect(VOICE).not.toMatch(/\?"\)/); // no question-shaped example to copy
});

it('grounds wit in shared experience and gives learner comfort priority', () => {
  expect(VOICE).toContain('with a counterexample');
  expect(VOICE).toContain('source and exact wording');
  expect(VOICE).toContain('prior exchanges show both a familiar harmless habit and that the learner welcomes banter');
  expect(VOICE).toContain('Never invent shared history');
  expect(VOICE).toContain('plain, kind help immediately');
});

it('varies the opening between courses and keeps it for a course', () => {
  const intro = (topicSlug) => buildLessonPlanPrompt(new Map(), PLAN, { firstLessonOfCourse: true, firstTimeEver: true, topicSlug })
    .system.match(/"intro": "[^"]*?lines open with ([^(]+)\(/)[1];
  const slugs = ['game-theory', 'sourdough-science', 'ethics', 'quantum-mechanics', 'poetry', 'epidemiology', 'plate-tectonics', 'jazz'];
  expect(new Set(slugs.map(intro)).size).toBeGreaterThan(2);
  expect(intro('ethics')).toBe(intro('ethics'));
});

it('asks for no recall question on a first lesson with nothing to recall', () => {
  const plan = (options) => buildLessonPlanPrompt(new Map(), PLAN, { web: true, ...options }).system;
  expect(plan({ firstLessonOfCourse: true })).toContain('"retrieval": null,');
  expect(plan({ firstLessonOfCourse: true, priorConcept: 'set theory' })).toContain('30-second retrieval check');
  expect(plan({})).toContain('30-second retrieval check');
});

it('teaches plainly, closing included, when the student asked for that', () => {
  const close = buildSocraticResponsePrompt(PLAN, 'x', 'application', '', { final: true, markdown: true, plainTone: true }).system;
  expect(close).toContain('The student asked for plain teaching');
  expect(close).toContain('Skip recapping what they already got right');
  expect(close).not.toContain('one short original aphorism');
  expect(buildSocraticResponsePrompt(PLAN, 'x', 'application', '', { final: true, markdown: true }).system).not.toContain('asked for plain teaching');
});

it('passes teaching fallbacks from curriculum notes to the planner and replies, but omits build-time notes (#619)', () => {
  const joinery = JSON.parse(fs.readFileSync('skills/tutor/domains/traditional-joinery/curriculum.json', 'utf8'));
  const l1 = joinery.lessons.find((l) => (l.day || l.lesson) === 1);
  const l20 = joinery.lessons.find((l) => (l.day || l.lesson) === 20);
  expect(teachingFallback(l1)).toBe('');
  expect(teachingFallback(l20)).toMatch(/^Text fallback \(3D\)/);
  expect(teachingFallback({ teach_fallback: 'Explicit fallback.' })).toBe('Explicit fallback.');
  expect(buildLessonPlanPrompt(new Map(), l1, { web: true }).system).not.toContain('Search directions');
  const plan20 = buildLessonPlanPrompt(new Map(), l20, { web: true }).system;
  expect(plan20).toContain('teach_fallback');
  expect(plan20).toContain('koshikake');
  const reply20 = buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '', { markdown: true, teachFallback: teachingFallback(l20) }).system;
  expect(reply20).toContain('teaching-fallback');
  expect(reply20).toContain('koshikake');
});

it('asks for a tailored push question when a web diagnostic can shorten, and calibrates plans for rigorous profiles', () => {
  const pushPrompt = buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '', { markdown: true, deferQuestion: true, canPush: true }).system;
  expect(pushPrompt).toContain('"push":"0.85 or higher only');
  expect(pushPrompt).toContain('Put a "push" string in the assessment');
  expect(buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '', { markdown: false, canPush: true }).system).not.toContain('"push"');
  expect(buildLessonPlanPrompt(new Map(), PLAN, { web: true }).system).toContain('goal of rigorous understanding');
});

it('asks web feedback to lead with something new, answer a challenge first, and keep it plain', () => {
  const web = buildSocraticResponsePrompt(PLAN, 'x', 'followUp', '', { markdown: true }).system;
  expect(web).toContain('never open on a stock verdict');
  expect(web).toContain('answer the challenge first');
  expect(web).toContain('State a definition or criterion in its standard form');
  expect(web).toContain("Leave for the student what the lesson plan's later questions ask");
  expect(web).toContain('no idioms');
  expect(buildSocraticResponsePrompt(PLAN, 'x', 'followUp', '').system).not.toContain('Shape of your feedback');
  const shape = buildSocraticResponsePrompt(PLAN, 'x', 'followUp', '', { markdown: true }).system;
  expect(shape).toContain("don't re-explain what they clearly know");
  expect(shape).toContain('one small concrete example drawn from their profile');
  // No step instruction may hand the web tutor the stock verdict the shape forbids (Codex on #651).
  for (const step of ['retrieval', 'diagnostic', 'followUp', 'scaffolding', 'teachBack', 'application']) {
    expect(buildSocraticResponsePrompt(PLAN, 'x', step, '', { markdown: true }).system).not.toMatch(/Solid — that's exactly right|Clear and accurate — you own this/);
  }
});

it('saves the fill-in-the-blank frame for learners who need it', () => {
  const { system } = buildLessonPlanPrompt(new Map(), PLAN, { web: true });
  expect(system).toContain('Ask the same why directly, with no blank, by default');
  expect(system).toContain('only when the student model or profile explicitly shows a beginner');
  const retryPrompt = buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '', { markdown: true, retryBelow: 0.4 }).system;
  expect(retryPrompt).toContain('Also put an "ask" string in the assessment');
  expect(retryPrompt).toContain('ground the clue in one concrete everyday detail from their profile');
  expect(buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '', { markdown: true, teachAnswer: true }).system).toContain('name the one missing piece plainly and warmly first');
});

it('uses a parallel as the worked example while protecting hints and source accuracy', () => {
  const { system } = buildLessonPlanPrompt(new Map(), { day: 1, title: 'Choices', concepts: ['tradeoffs'] }, { web: true });
  expect(system).toContain('explain the shared mechanism');
  expect(system).toContain('Retell literary scenes in your own words');
  expect(system).toContain('Skip the aside on hints, retries');
  expect(system).toContain('Never give away an answer through an analogy');
  expect(system).toContain('Leave its quote null unless a supplied passage includes the exact short line');
  expect(system).toContain('at most 80 words');
});

it('opens a first lesson with the subject and leaves room for just the planned question', () => {
  const { system } = buildLessonPlanPrompt(new Map(), PLAN, { firstLessonOfCourse: true, firstTimeEver: true });
  expect(system).toContain('never announce it with a phrase like "here\'s a surprise"');
  expect(system).toContain('without asking a second question');
  expect(system).not.toContain('a knowledgeable friend who teaches by asking good questions');
});

it.each(['skills/tutor/SKILL.md', 'platforms/claude-web/SKILL.md', 'workspace/SOUL.md', 'platforms/agents/claws/hermes/SOUL.md', 'platforms/agents/claws/openclaw/SOUL.md'])(
  'the portable skill %s carries the wit and both of its limits',
  (file) => {
    const text = fs.readFileSync(file, 'utf8');
    // The portable tutors ship independently. Compare the whole shared block, including examples.
    const shared = VOICE.slice(VOICE.indexOf('- Have a point'), VOICE.indexOf('- Start from something concrete')).trim();
    expect(shared).toContain('Follow the learner');
    expect(text).toContain(shared);
    expect(text).toMatch(/playful analogy/);
    expect(text).toMatch(/capable adult/);
    expect(text).toMatch(/dry or playful/);
    expect(text).toMatch(/frustrated/);
    expect(text).toMatch(/missed twice/);
    expect(text).toMatch(/short original aphorism/);
    expect(text).toMatch(/never attributes? a quote unless you are certain/i);
    expect(text).not.toMatch(/memorable quote or aphorism/);
    expect(text).not.toMatch(/End each lesson\/session with a short aphorism of your own related to the topic \(a quote only when you are certain who said it\)\. It counts/); // must yield to the humor limits
  },
);

it.each([
  ['a lesson reply', () => buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '', { markdown: true }).system],
  ['a Telegram lesson reply', () => buildSocraticResponsePrompt(PLAN, 'x', 'diagnostic', '').system],
  ['the lesson plan that writes the questions', () => buildLessonPlanPrompt(new Map(), { lesson: 1, title: 't', concepts: ['c'] }).system],
  ['onboarding', () => buildOnboardingPrompt(new Map()).system],
  ['the landing-page demo', () => buildDemoPrompt().system],
])('%s speaks in the voice', (_what, build) => {
  expect(build()).toContain(VOICE);
});

it('the chat speaks in the voice', async () => {
  let system = '';
  const adapter = { generate: async (s) => ((system = s), { text: 'ok', model: 'm' }) };
  await chatTurn({ state: { readUser: async () => '', readProgress: async () => ({ active_topics: [] }) }, getAdapter: async () => adapter }, { message: 'hi' });
  expect(system).toContain(VOICE);
});

it('the Telegram persona uses the shared voice, not its own', () => {
  const source = fs.readFileSync('platforms/messaging/context.js', 'utf8');
  expect(source).toMatch(/import \{[^}]*\bVOICE\b[^}]*\} from '..\/..\/lib\/core\/prompts\.js'/);
  expect(source).not.toMatch(/use smart, light humor only when it helps/);
});

it('the course taster, the Telegram quiz and flashcards speak in the voice', async () => {
  expect(buildQuickStartPrompt(null, 'Topic', 'beginner', {}, '').system).toContain(VOICE);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token'); // the bot's config checks it on import
  const bot = await import('../platforms/messaging/context.js');
  vi.unstubAllEnvs();
  expect(bot.buildQuizPrompt(null, 'demo', []).system).toContain(VOICE);
  expect(bot.buildFlashcardPrompt(null, { streak: 1, reps: 0 }).system).toContain(VOICE);
});
