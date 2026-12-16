import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAdapter, createAdapterFromEnv, createPipelineAdapterFromEnv, OpenAIAdapter } from '../lib/adapters/index.js';
import { CurriculumPipeline } from '../lib/core/pipeline.js';
import { findResources } from '../lib/core/resource-finder.js';

beforeEach(() => {
  vi.stubEnv('OPENTUTOR_LLM', 'openai');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    choices: [{ message: { content: '{"status":"APPROVED","lessons":[]}' } }],
  })));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const request = (index = 0) => JSON.parse(fetch.mock.calls[index][1].body);

it('routes strong and visual to strong, and every other hint to cheap (#543)', async () => {
  vi.stubEnv('OPENTUTOR_STRONG_LLM', 'ollama:llama3.1:70b');
  vi.stubEnv('OPENTUTOR_CHEAP_LLM', 'openrouter:provider/model:free');
  const adapter = createAdapterFromEnv();
  expect(adapter).toMatchObject({ name: 'tiered', strongModel: 'llama3.1:70b', cheapModel: 'provider/model:free' });
  const beforeSend = vi.fn();
  for (const model of ['strong', 'visual', 'cheap', undefined, 'other']) {
    await adapter.generate('system', [], { model, beforeSend });
  }
  expect(fetch.mock.calls.map(([url, { body }]) => [new URL(url).pathname, JSON.parse(body).model])).toEqual([
    ['/api/chat', 'llama3.1:70b'],
    ['/api/chat', 'llama3.1:70b'],
    ...Array(3).fill(['/api/v1/chat/completions', 'provider/model:free']),
  ]);
  expect(beforeSend).toHaveBeenCalledTimes(5);
});

it.each([
  ['STRONG', ['provider/strong', 'gpt-4o-mini']],
  ['CHEAP', ['gpt-4o', 'provider/cheap']],
])('uses provider defaults for a model-less %s and resolves the missing tier normally (#543)', (tier, models) => {
  vi.stubEnv('OPENTUTOR_LLM', '');
  vi.stubEnv('OPENAI_API_KEY', 'fixture');
  vi.stubEnv('OPENROUTER_STRONG_MODEL', 'provider/strong');
  vi.stubEnv('OPENROUTER_CHEAP_MODEL', 'provider/cheap');
  vi.stubEnv(`OPENTUTOR_${tier}_LLM`, 'openrouter');
  const adapter = createAdapterFromEnv();
  expect([adapter.strongModel, adapter.cheapModel]).toEqual(models);
});

it('uses the lesson pair for the pipeline and fills a missing pipeline tier from its fallback (#543)', () => {
  vi.stubEnv('OPENTUTOR_STRONG_LLM', 'cli-claude:sonnet');
  vi.stubEnv('OPENTUTOR_CHEAP_LLM', 'openrouter:lesson-cheap');
  const models = () => {
    const { strongModel, cheapModel } = createPipelineAdapterFromEnv();
    return [strongModel, cheapModel];
  };
  expect(models()).toEqual(['sonnet', 'lesson-cheap']);
  vi.stubEnv('OPENTUTOR_PIPELINE_CHEAP_LLM', 'cli-gemini:neon');
  expect(models()).toEqual(['sonnet', 'neon']);
  vi.stubEnv('OPENTUTOR_PIPELINE_LLM', 'ollama');
  expect(models()).toEqual(['llama3.1:70b', 'neon']);
  vi.stubEnv('OPENTUTOR_PIPELINE_STRONG_LLM', 'openai:pipeline-strong');
  expect(models()).toEqual(['pipeline-strong', 'neon']);
  vi.stubEnv('OPENTUTOR_PIPELINE_CHEAP_LLM', '');
  vi.stubEnv('OPENTUTOR_PIPELINE_STRONG_LLM', '');
  expect(createPipelineAdapterFromEnv().name).toBe('ollama');
});

it.each([
  ['cli-claude:sonnet', 'openai:review-vision', true],
  ['openai:strong-vision', 'cli-gemini:neon', false],
  ['openai:strong-vision', 'openrouter:deepseek/deepseek-v4.1-flash', false],
])('encodes pipeline critique frames only with the cheap backend (%s / %s) (#543)', async (strong, cheap, expectsImages) => {
  vi.stubEnv('OPENTUTOR_PIPELINE_STRONG_LLM', strong);
  vi.stubEnv('OPENTUTOR_PIPELINE_CHEAP_LLM', cheap);
  const adapter = createPipelineAdapterFromEnv();
  const generate = vi.spyOn(adapter, 'generate').mockResolvedValue({ text: '{"status":"APPROVED"}' });
  const pipeline = new CurriculumPipeline({ adapter, state: { writeDomainFile() {} } });
  await pipeline._critique({ topic: 'Test', parsed: { curriculum: {} } }, {
    sceneFrames: [{ file: 'step.png', png: Buffer.from('fixture') }],
  });
  const [, [{ content }], { model }] = generate.mock.calls[0];
  expect(model).toBe('cheap');
  if (expectsImages) expect(content).toContainEqual({
    type: 'image_url', image_url: { url: 'data:image/png;base64,Zml4dHVyZQ==' },
  });
  else expect(content).toBe('Review this curriculum for "Test".');
});

it('selects search tools from the strong backend (#543)', async () => {
  vi.stubEnv('OPENTUTOR_STRONG_LLM', 'cli-claude:sonnet');
  const adapter = createAdapterFromEnv();
  const generate = vi.spyOn(adapter, 'generate').mockResolvedValue({ text: '{"lessons":[]}' });
  const onNote = vi.fn();
  await findResources({ adapter, topic: 'Test', level: 'beginner', lessons: [{ lesson: 1 }], onNote });
  expect(generate.mock.calls[0][2]).toMatchObject({ model: 'strong', tools: 'WebSearch,WebFetch' });
  expect(onNote).not.toHaveBeenCalled();
});

it('uses the Venice endpoint, credentials and model settings and keeps refusal bodies private (#543)', async () => {
  vi.stubEnv('VENICE_API_KEY', 'fixture-venice-key');
  vi.stubEnv('VENICE_STRONG_MODEL', 'strong-override');
  vi.stubEnv('OPENAI_API_KEY', 'fixture-openai-key');
  vi.stubEnv('OPENAI_BASE_URL', 'https://unexpected.test');
  const adapter = createAdapter('venice');
  expect(adapter).toBeInstanceOf(OpenAIAdapter);
  await adapter.generate('system', [], { model: 'strong' });
  expect(fetch.mock.calls[0][0]).toBe('https://api.venice.ai/api/v1/chat/completions');
  expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer fixture-venice-key');
  expect(request().model).toBe('strong-override');
  await adapter.generate('system', []);
  expect(request(1).model).toBe('mistral-small-3-2-24b-instruct');
  fetch.mockResolvedValueOnce(new Response('echo fixture-venice-key', { status: 401 }));
  await expect(adapter.generate('system', [])).rejects.toMatchObject({ message: 'venice: HTTP 401', status: 401 });
  vi.stubEnv('VENICE_API_KEY', '');
  expect(createAdapter('venice').apiKey).toBeUndefined();
});

it('rejects an unknown tier backend without printing the setting (#543)', () => {
  vi.stubEnv('OPENTUTOR_STRONG_LLM', 'unknown:fixture-secret');
  expect(createAdapterFromEnv).toThrow(/^Invalid LLM backend in OPENTUTOR_STRONG_LLM\./);
});
