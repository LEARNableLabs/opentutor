import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import { spawn } from 'child_process';
import {
  createAdapter,
  createAdapterFromEnv,
  createPipelineAdapterFromEnv,
  ClaudeCLIAdapter,
  ClaudeSDKAdapter,
  OpenAIAdapter,
  OpenRouterAdapter,
  OllamaAdapter,
  BaseLLMAdapter,
} from '../lib/adapters/index.js';
import { openRouterModels } from '../lib/adapters/openrouter-models.js';

// Keep Claude calls and the automatic Agy probe offline (#532).
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal()),
  spawn: vi.fn(),
  execFileSync: vi.fn(() => ''),
}));

describe('createAdapter', () => {
  it('creates ClaudeCLIAdapter for "cli"', () => {
    const adapter = createAdapter('cli');
    expect(adapter).toBeInstanceOf(ClaudeCLIAdapter);
    expect(adapter.name).toBe('claude-cli');
  });

  it('creates ClaudeCLIAdapter for "claude-cli"', () => {
    const adapter = createAdapter('claude-cli');
    expect(adapter).toBeInstanceOf(ClaudeCLIAdapter);
  });

  it('creates ClaudeSDKAdapter for "sdk"', () => {
    const adapter = createAdapter('sdk');
    expect(adapter).toBeInstanceOf(ClaudeSDKAdapter);
    expect(adapter.name).toBe('claude-sdk');
  });

  it('creates ClaudeSDKAdapter for "claude-sdk"', () => {
    const adapter = createAdapter('claude-sdk');
    expect(adapter).toBeInstanceOf(ClaudeSDKAdapter);
  });

  it('creates OpenAIAdapter for "openai"', () => {
    const adapter = createAdapter('openai');
    expect(adapter).toBeInstanceOf(OpenAIAdapter);
    expect(adapter.name).toBe('openai');
  });

  it('creates OpenRouterAdapter for "openrouter"', () => {
    const adapter = createAdapter('openrouter');
    expect(adapter).toBeInstanceOf(OpenRouterAdapter);
    expect(adapter.name).toBe('openrouter');
  });

  it('creates OllamaAdapter for "ollama"', () => {
    const adapter = createAdapter('ollama');
    expect(adapter).toBeInstanceOf(OllamaAdapter);
    expect(adapter.name).toBe('ollama');
  });

  it('throws for unknown backend', () => {
    expect(() => createAdapter('invalid')).toThrow('Unknown LLM backend');
    expect(() => createAdapter('invalid')).toThrow('invalid');
  });

  it('passes options to adapter', () => {
    const adapter = createAdapter('ollama', { baseURL: 'http://custom:1234' });
    expect(adapter.baseURL).toBe('http://custom:1234');
  });
});

describe('createAdapterFromEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults to CLI when no env vars set', () => {
    // Any configured provider key overrides the CLI default (#326).
    vi.stubEnv('OPENTUTOR_LLM', undefined);
    vi.stubEnv('CLAUDE_BACKEND', undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', undefined);
    vi.stubEnv('OPENAI_API_KEY', undefined);
    vi.stubEnv('OPENROUTER_API_KEY', undefined);
    const adapter = createAdapterFromEnv();
    expect(adapter).toBeInstanceOf(ClaudeCLIAdapter);
  });

  it('reads OPENTUTOR_LLM', () => {
    vi.stubEnv('OPENTUTOR_LLM', 'openai');
    const adapter = createAdapterFromEnv();
    expect(adapter).toBeInstanceOf(OpenAIAdapter);
  });

  it('OPENTUTOR_LLM takes precedence over CLAUDE_BACKEND', () => {
    vi.stubEnv('OPENTUTOR_LLM', 'ollama');
    vi.stubEnv('CLAUDE_BACKEND', 'sdk');
    const adapter = createAdapterFromEnv();
    expect(adapter).toBeInstanceOf(OllamaAdapter);
  });

  it('falls back to CLAUDE_BACKEND', () => {
    vi.stubEnv('OPENTUTOR_LLM', undefined);
    vi.stubEnv('CLAUDE_BACKEND', 'sdk');
    const adapter = createAdapterFromEnv();
    expect(adapter).toBeInstanceOf(ClaudeSDKAdapter);
  });
});

describe('createPipelineAdapterFromEnv', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('reads OPENTUTOR_PIPELINE_LLM first', () => {
    process.env.OPENTUTOR_PIPELINE_LLM = 'openrouter';
    process.env.OPENTUTOR_LLM = 'cli';
    const adapter = createPipelineAdapterFromEnv();
    expect(adapter).toBeInstanceOf(OpenRouterAdapter);
  });

  it('falls back to OPENTUTOR_LLM', () => {
    delete process.env.OPENTUTOR_PIPELINE_LLM;
    delete process.env.CLAUDE_PIPELINE_BACKEND;
    process.env.OPENTUTOR_LLM = 'openai';
    const adapter = createPipelineAdapterFromEnv();
    expect(adapter).toBeInstanceOf(OpenAIAdapter);
  });

  // #207: with only a key set, courses were built through the Claude CLI while lessons used the key.
  it('infers the backend from the key, as lessons do, when none is named', () => {
    for (const name of ['OPENTUTOR_PIPELINE_LLM', 'CLAUDE_PIPELINE_BACKEND', 'OPENTUTOR_LLM', 'CLAUDE_BACKEND', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY']) delete process.env[name];
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    expect(createPipelineAdapterFromEnv()).toBeInstanceOf(OpenRouterAdapter);
  });
});

describe('BaseLLMAdapter', () => {
  it('throws on generate()', async () => {
    const base = new BaseLLMAdapter();
    await expect(base.generate('sys', [])).rejects.toThrow('not implemented');
  });
});

describe('Adapter defaults', () => {
  it('ClaudeSDKAdapter has correct default models', () => {
    const adapter = createAdapter('claude-sdk');
    expect(adapter.cheapModel).toContain('haiku');
    expect(adapter.strongModel).toContain('sonnet');
  });

  it('OpenRouterAdapter defaults to ids OpenRouter actually accepts', () => {
    const adapter = createAdapter('openrouter');
    // OpenRouter ids carry no date suffix; the Anthropic API form 400s here.
    for (const model of [adapter.cheapModel, adapter.strongModel]) {
      expect(model).toMatch(/^[a-z0-9-]+\/[a-z0-9.-]+$/); // provider/model
      expect(model).not.toMatch(/-\d{8}$/);
    }
  });

  it('OllamaAdapter has default baseURL', () => {
    const adapter = createAdapter('ollama');
    expect(adapter.baseURL).toBe('http://localhost:11434');
  });
});

describe('Ollama generate()', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // #325: a slow local model needs a deadline, including while reading its response.
  it('aborts a stalled response at the deadline supplied by the caller', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url, { signal }) => ({
      ok: true,
      json: () => {
        if (!signal) throw new Error('Fetch received no abort signal');
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      },
    })));
    // Keep the event loop alive because AbortSignal.timeout uses an unref'ed timer.
    const keepAlive = setTimeout(() => {}, 1000);
    try {
      await expect(new OllamaAdapter().generate('system', [], { timeout: 20 }))
        .rejects.toMatchObject({ name: 'TimeoutError' });
    } finally {
      clearTimeout(keepAlive);
    }
  });

  it('gives cold local models five minutes when the caller has no deadline', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":{"content":"ok"}}')));

    await new OllamaAdapter().generate('system', []);

    expect(timeout).toHaveBeenCalledWith(300_000);
  });

  // #325: long prompts can need a larger context, which costs memory when enabled.
  it.each([
    [undefined, { num_predict: 150 }],
    ['16384', { num_predict: 150, num_ctx: 16384 }],
    ['invalid', { num_predict: 150 }],
  ])('sends context options for OLLAMA_NUM_CTX=%s', async (context, expected) => {
    vi.stubEnv('OLLAMA_NUM_CTX', context);
    const fetchMock = vi.fn(async () => new Response('{"message":{"content":"ok"}}'));
    vi.stubGlobal('fetch', fetchMock);

    await new OllamaAdapter().generate('system', [], { maxTokens: 150 });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).options).toEqual(expected);
  });
});

describe('OpenAI-compatible generate()', () => {
  afterEach(() => vi.unstubAllGlobals());

  const apiReply = (body, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('OpenRouterAdapter posts the conversation to OpenRouter and maps the reply', async () => {
    const fetchMock = apiReply({ choices: [{ message: { content: 'Hello' } }], usage: { prompt_tokens: 12, completion_tokens: 3 } });
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenRouterAdapter({ apiKey: 'secret', cheapModel: 'deepseek/deepseek-v4.1-flash' });

    const result = await adapter.generate('SYSTEM', [{ role: 'user', content: 'hi' }], { model: 'cheap' });

    expect(result).toEqual({ text: 'Hello', model: 'deepseek/deepseek-v4.1-flash', usage: { input_tokens: 12, output_tokens: 3 } });
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(request.headers.Authorization).toBe('Bearer secret');
    expect(JSON.parse(request.body)).toMatchObject({
      model: 'deepseek/deepseek-v4.1-flash',
      messages: [{ role: 'system', content: 'SYSTEM' }, { role: 'user', content: 'hi' }],
    });
  });

  // #239, #538: the models OpenTutor runs on. A deployment missing the two env vars must not
  // quietly fall back to a far more expensive one, and every surface reads the same pair.
  it('OpenRouterAdapter defaults both roles to DeepSeek V4.1 Flash 1017', () => {
    vi.stubEnv('OPENROUTER_MODEL', '');
    vi.stubEnv('OPENROUTER_CHEAP_MODEL', '');
    vi.stubEnv('OPENROUTER_STRONG_MODEL', '');
    const adapter = new OpenRouterAdapter({ apiKey: 'secret' });
    expect(openRouterModels()).toEqual({ strong: 'deepseek/deepseek-v4.1-flash-1017', cheap: 'deepseek/deepseek-v4.1-flash-1017' });
    vi.unstubAllEnvs();
    expect(adapter.cheapModel).toBe('deepseek/deepseek-v4.1-flash-1017');
    expect(adapter.strongModel).toBe('deepseek/deepseek-v4.1-flash-1017');
    // The 1017 snapshot takes images, so screenshots reach the reviewer (#287).
    expect(typeof adapter.withImages).toBe('function');
  });

  it('OPENROUTER_MODEL sets both roles when per-tier overrides are unset', () => {
    vi.stubEnv('OPENROUTER_MODEL', 'deepseek/deepseek-v4.1-flash');
    vi.stubEnv('OPENROUTER_CHEAP_MODEL', '');
    vi.stubEnv('OPENROUTER_STRONG_MODEL', '');
    expect(openRouterModels()).toEqual({ strong: 'deepseek/deepseek-v4.1-flash', cheap: 'deepseek/deepseek-v4.1-flash' });
    vi.stubEnv('OPENROUTER_STRONG_MODEL', 'anthropic/claude-sonnet-5');
    expect(openRouterModels()).toEqual({ strong: 'anthropic/claude-sonnet-5', cheap: 'deepseek/deepseek-v4.1-flash' });
    vi.unstubAllEnvs();
  });

  it('OpenRouterAdapter and openRouterModels follow the same env variables', () => {
    vi.stubEnv('OPENROUTER_CHEAP_MODEL', 'deepseek/deepseek-v4.1-flash');
    vi.stubEnv('OPENROUTER_STRONG_MODEL', 'anthropic/claude-sonnet-5');
    const adapter = new OpenRouterAdapter({ apiKey: 'secret' });
    expect(openRouterModels()).toEqual({ strong: adapter.strongModel, cheap: adapter.cheapModel });
    vi.unstubAllEnvs();
    expect(adapter.strongModel).toBe('anthropic/claude-sonnet-5');
    // #287: the older text-only flash still gets scene descriptions, not screenshots.
    expect(adapter.withImages).toBeUndefined();
  });

  it('OpenAIAdapter picks the strong model when asked', async () => {
    const fetchMock = apiReply({ choices: [{ message: { content: 'ok' } }] });
    vi.stubGlobal('fetch', fetchMock);

    const result = await new OpenAIAdapter({ apiKey: 'k', strongModel: 'big', cheapModel: 'small' }).generate('s', [], { model: 'strong' });

    expect(result).toEqual({ text: 'ok', model: 'big', usage: null });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('OpenRouterAdapter never falls back to the OpenAI key', () => {
    vi.stubEnv('OPENAI_API_KEY', 'openai-secret');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    try {
      expect(new OpenRouterAdapter().apiKey).toBeFalsy();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('surfaces an API error instead of returning empty text', async () => {
    vi.stubGlobal('fetch', apiReply({ error: { message: 'No auth credentials found' } }, 401));
    await expect(new OpenRouterAdapter({ apiKey: 'bad' }).generate('s', [], {})).rejects.toThrow('openrouter: HTTP 401');
  });

  it('keeps the HTTP status on adapter errors so a bad key can be told from an outage', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Insufficient credits', { status: 402 })));
    const err = await new OpenRouterAdapter({ apiKey: 'k' }).generate('s', [{ role: 'user', content: 'hi' }]).catch((e) => e);
    vi.unstubAllGlobals();
    expect(err.status).toBe(402);
    expect(err.message).toBe('openrouter: HTTP 402 Insufficient credits');
  });

  it('redacts anything shaped like an API key from adapter error text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad key sk-or-v1-abcdef1234567890', { status: 401 })));
    const err = await new OpenRouterAdapter({ apiKey: 'k' }).generate('s', [{ role: 'user', content: 'hi' }]).catch((e) => e);
    vi.unstubAllGlobals();
    expect(err.status).toBe(401);
    expect(err.message).not.toContain('abcdef1234567890');
    expect(err.message).toContain('sk-…');
  });

  it('lets OPENROUTER_BASE_URL point OpenRouter calls at a stand-in', () => {
    vi.stubEnv('OPENROUTER_BASE_URL', 'http://localhost:3198/api/v1');
    expect(new OpenRouterAdapter({ apiKey: 'k' }).baseURL).toBe('http://localhost:3198/api/v1');
    vi.unstubAllEnvs();
  });
});

// Review of #230: the CLI adapter took its timeout only from the constructor, so a pipeline call's
// longer one never reached it.
describe('ClaudeCLIAdapter timeout', () => {
  it('honours a timeout given with the call', async () => {
    vi.useFakeTimers();
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
    spawn.mockReturnValue(child);
    try {
      const reply = new ClaudeCLIAdapter().generate('system', [{ role: 'user', content: 'hi' }], { timeout: 200_000 });
      const settled = expect(reply).rejects.toThrow('timed out after 200000ms');
      await vi.advanceTimersByTimeAsync(120_000);
      expect(child.kill).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(80_000);
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });
});

// #330: a curriculum build on Claude Code names the model for each tier.
describe('ClaudeCLIAdapter model', () => {
  const run = async (adapter, options) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
    spawn.mockReturnValue(child);
    const reply = adapter.generate('system', [{ role: 'user', content: 'hi' }], options);
    child.stdout.emit('data', 'ok');
    child.emit('close', 0);
    await reply;
    return spawn.mock.calls.at(-1)[1];
  };

  it('passes --model for the tier asked for, and nothing when none is set', async () => {
    const adapter = new ClaudeCLIAdapter({ strongModel: 'opus', cheapModel: 'haiku' });
    const strong = await run(adapter, { model: 'strong' });
    expect(strong.slice(strong.indexOf('--model'))).toEqual(['--model', 'opus']);
    expect((await run(adapter, { model: 'cheap' })).join(' ')).toContain('--model haiku');
    expect((await run(new ClaudeCLIAdapter(), { model: 'strong' })).includes('--model')).toBe(false);
  });
});

describe('ClaudeCLIAdapter tools', () => {
  it('has none unless the call asks, then allows exactly those', async () => {
    const run = async (options) => {
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
      spawn.mockReturnValue(child);
      const reply = new ClaudeCLIAdapter().generate('system', [{ role: 'user', content: 'hi' }], options);
      child.stdout.emit('data', 'ok');
      child.emit('close', 0);
      await reply;
      return spawn.mock.calls.at(-1)[1];
    };
    const none = await run({});
    expect(none[none.indexOf('--tools') + 1]).toBe('');
    expect(none.includes('--allowedTools')).toBe(false);
    const web = await run({ tools: 'WebSearch,WebFetch' });
    expect(web[web.indexOf('--tools') + 1]).toBe('WebSearch,WebFetch');
    expect(web[web.indexOf('--allowedTools') + 1]).toBe('WebSearch,WebFetch');
  });
});

describe('ClaudeCLIAdapter failure', () => {
  it('recognizes a usage limit without including the CLI output', async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
    spawn.mockReturnValue(child);
    const reply = new ClaudeCLIAdapter().generate('system', [{ role: 'user', content: 'hi' }], {});
    const failed = expect(reply).rejects.toThrow(/^Claude CLI usage limit reached$/);
    child.stdout.emit('data', 'Usage limit reached\nprivate prompt material');
    child.emit('close', 1);
    await failed;
  });

  it('does not expose partial completions or tool diagnostics on failure', async () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
    spawn.mockReturnValue(child);
    const reply = new ClaudeCLIAdapter().generate('system', [{ role: 'user', content: 'hi' }], {});
    const failed = expect(reply).rejects.toThrow(/^Claude CLI exited with code 1$/);
    child.stdout.emit('data', 'private completion with pasted credentials');
    child.stderr.emit('data', 'private tool diagnostics');
    child.emit('close', 1);
    await failed;
  });
});

// #533: The visual tier selects Fable where available and the strong tier elsewhere.
describe('visual model tier', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ['', 'fable', 'claude-fable-5-2'],
    ['visual-override', 'visual-override', 'visual-override'],
  ])('selects the Claude models with OPENTUTOR_VISUAL_MODEL=%s', async (override, cliModel, sdkModel) => {
    vi.stubEnv('OPENTUTOR_VISUAL_MODEL', override);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    spawn.mockReturnValueOnce(child);
    const pending = new ClaudeCLIAdapter({ cheapModel: 'cheap' }).generate('system', [], { model: 'visual' });
    child.stdout.emit('data', 'ok');
    child.emit('close', 0);
    await pending;
    expect.soft(spawn.mock.lastCall[1].slice(-2)).toEqual(['--model', cliModel]);

    const sdk = new ClaudeSDKAdapter();
    const create = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] });
    sdk._client = { messages: { create } };
    await sdk.generate('system', [], { model: 'visual' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ model: sdkModel }), expect.any(Object));
  });

  it.each(['openai', 'openrouter', 'ollama', 'gemini'])('selects the strong model on %s', async (provider) => {
    const fetchMock = vi.fn(async () => Response.json({
      choices: [{ message: { content: 'ok' } }],
      message: { content: 'ok' },
      candidates: [{ content: { parts: [{ text: 'ok' }] } }],
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await createAdapter(provider, { cheapModel: 'small', strongModel: 'big' })
      .generate('system', [], { model: 'visual' });
    expect(result.model).toBe('big');
  });
});
