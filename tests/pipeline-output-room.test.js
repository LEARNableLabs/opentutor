import { it, expect } from 'vitest';
import { CurriculumPipeline } from '../lib/core/pipeline.js';
import { buildPlanPrompt } from '../lib/core/prompts.js';

// #226: the builder's JSON for a full course is longer than 4,096 tokens, the adapters' default
// for the strong tier, so every build was cut off mid-JSON and failed to parse.
const make = (calls) => new CurriculumPipeline({
  adapter: { generate: async (system, messages, options) => { calls.push(options); return { text: '{}', model: 'fake' }; } },
  state: {},
  skills: { get: () => '' },
});

it('gives every pipeline call room for a full course, and the time to write it', async () => {
  const calls = [];
  await make(calls).generate('system', [{ role: 'user', content: 'build' }], { model: 'strong', outputMode: 'json' });
  expect(calls[0].maxTokens).toBeGreaterThanOrEqual(16384);
  expect(calls[0]).toMatchObject({ model: 'strong', outputMode: 'json', timeout: 240_000 });
});

// Review of #230: a cheap model whose output tops out below 16,384 would refuse the call.
it('keeps the cheap model to a limit every current cheap model accepts', async () => {
  const calls = [];
  await make(calls).generate('system', [], { model: 'cheap' });
  await make(calls).generate('system', []); // the adapters' default tier is cheap
  expect(calls.map((c) => c.maxTokens)).toEqual([8192, 8192]);
});

it('keeps a limit a caller asks for', async () => {
  const calls = [];
  await make(calls).generate('system', [], { maxTokens: 512 });
  expect(calls[0].maxTokens).toBe(512);
});

it('tells the critic which lessons are already the student\'s', async () => {
  const seen = [];
  const pipeline = new CurriculumPipeline({
    adapter: { generate: async (system, messages) => { seen.push(messages.at(-1).content); return { text: 'APPROVED', model: 'fake' }; } },
    state: { writeDomainFile: () => {} },
    skills: { get: () => '' },
  });
  await pipeline._critique({ topic: 'Knots', plan: '', parsed: { curriculum: { lessons: [] } }, fixedLessons: 5 });
  expect(seen[0]).toMatch(/first 5 lessons are already published/);
  // Fixed is not exempt: an error in them is still named, and put right in a later lesson.
  expect(seen[0]).toMatch(/Still name any error in them, but ask for a later lesson to correct it/);
});

// Review of #230: the critic's copy of the course was cut at 20,000 characters, so a long course's
// last lessons were approved unseen. 60 lessons of 1,000 characters is about what 16,384 tokens hold.
it('shows the critic every lesson of a long course', async () => {
  const seen = [];
  const pipeline = new CurriculumPipeline({
    adapter: { generate: async (system) => { seen.push(system); return { text: 'APPROVED', model: 'fake' }; } },
    state: { writeDomainFile: () => {} },
    skills: { get: () => '' },
  });
  const lessons = Array.from({ length: 60 }, (_, i) => ({ day: i + 1, title: `Lesson ${i + 1}`, objectives: ['x'.repeat(950)] }));
  await pipeline._critique({ topic: 'Knots', plan: '', parsed: { curriculum: { lessons } } });
  expect(seen[0]).toContain('Lesson 60');
  expect(seen[0]).not.toContain('[reference data truncated]');
});

// Review of #230: the planner read only the first 10,000 characters of the critique it revises from.
it('gives the planner the whole of a long critique', () => {
  const critique = `${'- A finding about a lesson.\n'.repeat(1200)}- The last finding.`;
  const { system } = buildPlanPrompt({ get: () => '' }, 'Knots', 'beginner', '', critique);
  expect(system).toContain('- The last finding.');
  expect(system).not.toContain('[reference data truncated]');
});


it('pairs the Critic descriptions with inline PNGs on vision adapters and keeps plain text elsewhere (#287)', async () => {
  const { OpenAIAdapter } = await import('../lib/adapters/openai.js');
  const { ClaudeSDKAdapter } = await import('../lib/adapters/claude-sdk.js');
  const sceneFrames = [{
    lesson: 'Vector length', file: 'lesson-1-step-1.png', step: 1,
    description: 'Draw the vector.', png: Buffer.from('test PNG'),
  }];
  const ctx = { topic: 'Vectors', parsed: { curriculum: { lessons: [] } } };
  const seen = [];
  for (const adapter of [new OpenAIAdapter(), new ClaudeSDKAdapter(), {}]) {
    adapter.generate = async (system, messages) => {
      expect(system).toContain('Draw the vector.');
      expect(system).not.toContain('test PNG');
      seen.push(messages[0].content);
      return { text: '{"status":"APPROVED","critique":""}' };
    };
    await new CurriculumPipeline({ adapter, state: { writeDomainFile() {} } })._critique(ctx, { sceneFrames });
  }
  const encoded = sceneFrames[0].png.toString('base64');
  expect(seen[0].slice(1)).toEqual([
    { type: 'text', text: 'lesson-1-step-1.png' },
    { type: 'image_url', image_url: { url: `data:image/png;base64,${encoded}` } },
  ]);
  expect(seen[1].slice(1)).toEqual([
    { type: 'text', text: 'lesson-1-step-1.png' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: encoded } },
  ]);
  expect(seen[2]).toBe('Review this curriculum for "Vectors".');
});
