import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'events';
import { execFileSync, spawn } from 'child_process';
import { PassThrough } from 'stream';

// #532: keep both local backends and the one-time discovery probe offline.
vi.mock('child_process', () => ({ execFileSync: vi.fn(), spawn: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  for (const name of [
    'OPENTUTOR_LLM', 'CLAUDE_BACKEND', 'OPENTUTOR_PIPELINE_LLM', 'CLAUDE_PIPELINE_BACKEND',
    'ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY',
    'OPENTUTOR_AGY_STRONG_MODEL', 'OPENTUTOR_AGY_CHEAP_MODEL',
    'OPENTUTOR_CLI_STRONG_MODEL', 'OPENTUTOR_CLI_CHEAP_MODEL',
  ]) vi.stubEnv(name, undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const factories = () => import('../lib/adapters/index.js');

function mockChild() {
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
  spawn.mockReturnValue(child);
  return child;
}

const messages = [{ role: 'assistant', content: 'previous turn' }, { role: 'user', content: '<question>' }];

describe('local backend selection', () => {
  it('selects the listed Neon ID for both tiers and probes once for lessons and the pipeline', async () => {
    execFileSync.mockReturnValue('Available models:\n  - gemini-4-hydrogen-low\n  - gemini-4-Neon-fast\n');
    const { createAdapterFromEnv, createPipelineAdapterFromEnv } = await factories();
    for (const adapter of [createAdapterFromEnv(), createPipelineAdapterFromEnv(), createAdapterFromEnv()]) {
      expect(adapter).toMatchObject({ name: 'agy', models: { strong: 'gemini-4-Neon-fast', cheap: 'gemini-4-Neon-fast' } });
    }
    expect(execFileSync).toHaveBeenCalledExactlyOnceWith('agy', ['models'], expect.objectContaining({
      timeout: expect.any(Number),
      stdio: ['ignore', 'pipe', 'ignore'],
    }));
    expect(execFileSync.mock.calls[0][2].timeout).toBeLessThanOrEqual(2_000);
  });

  it.each(['ENOENT', 'ETIMEDOUT', 'no Neon ID'])('uses Sonnet for both tiers and caches the miss (%s)', async (reason) => {
    if (reason === 'no Neon ID') {
      execFileSync.mockReturnValue('No Neon models available\n  - gemini-4-hydrogen-low\n');
    } else {
      execFileSync.mockImplementation(() => { throw Object.assign(new Error('private diagnostic'), { code: reason }); });
    }
    const { createAdapterFromEnv, createPipelineAdapterFromEnv } = await factories();
    for (const factory of [createAdapterFromEnv, createPipelineAdapterFromEnv]) {
      expect(factory()).toMatchObject({ name: 'claude-cli', models: { strong: 'sonnet', cheap: 'sonnet' } });
    }
    expect(execFileSync).toHaveBeenCalledTimes(1);
  });

  it('keeps CLI model overrides and only pins the missing tier in the automatic fallback', async () => {
    execFileSync.mockReturnValue('');
    vi.stubEnv('OPENTUTOR_CLI_STRONG_MODEL', 'opus');
    const { createAdapterFromEnv } = await factories();
    expect(createAdapterFromEnv().models).toEqual({ strong: 'opus', cheap: 'sonnet', visual: 'fable' });
    vi.stubEnv('OPENTUTOR_LLM', 'cli');
    expect(createAdapterFromEnv().models).toEqual({ strong: 'opus', cheap: undefined, visual: 'fable' });
  });

  it.each(['STRONG', 'CHEAP'])('uses an explicit Agy %s model for both tiers when only that tier is configured', async (tier) => {
    vi.stubEnv(`OPENTUTOR_AGY_${tier}_MODEL`, 'gemini-4-hydrogen-high');
    const { createAdapterFromEnv } = await factories();
    expect(createAdapterFromEnv()).toMatchObject({
      name: 'agy',
      models: { strong: 'gemini-4-hydrogen-high', cheap: 'gemini-4-hydrogen-high' },
    });
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('keeps backend and key precedence ahead of local discovery', async () => {
    const { createAdapterFromEnv, createPipelineAdapterFromEnv } = await factories();
    vi.stubEnv('OPENAI_API_KEY', 'test');
    expect(createAdapterFromEnv().name).toBe('openai');
    vi.stubEnv('OPENROUTER_API_KEY', 'test');
    expect(createAdapterFromEnv().name).toBe('openrouter');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    expect(createAdapterFromEnv().name).toBe('claude-sdk');
    vi.stubEnv('CLAUDE_BACKEND', 'cli');
    expect(createAdapterFromEnv().models).toEqual({ strong: undefined, cheap: undefined, visual: 'fable' });
    expect(execFileSync).not.toHaveBeenCalled();
    vi.stubEnv('OPENTUTOR_LLM', 'agy');
    vi.stubEnv('OPENTUTOR_PIPELINE_LLM', 'ollama');
    expect(createAdapterFromEnv().name).toBe('agy');
    expect(createPipelineAdapterFromEnv().name).toBe('ollama');
    // #540: naming agy without model settings looks for a Neon model, once.
    expect(execFileSync).toHaveBeenCalledExactlyOnceWith('agy', ['models'], expect.any(Object));
  });
});

describe('Agy CLI generation', () => {
  // #540: an account without Neon must not be sent a model it cannot run.
  it('omits --model when no model is configured or detected, and accepts the cli-gemini name', async () => {
    execFileSync.mockReturnValue('gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)\n');
    const { createAdapter } = await factories();
    const adapter = createAdapter('cli-gemini');
    expect(adapter.name).toBe('agy');
    const child = mockChild();
    const reply = adapter.generate('system', messages);
    await Promise.resolve();
    expect(spawn.mock.calls.at(-1)[1].slice(0, 3)).toEqual(['--output-format', 'text', '-p']);
    child.stdout.emit('data', 'ok');
    child.emit('close', 0);
    await expect(reply).resolves.toMatchObject({ text: 'ok', model: 'agy-default' });
    expect(createAdapter('cli-claude').name).toBe('claude-cli');
  });

  it('prefers a listed Neon model when cli-gemini is named without model settings', async () => {
    execFileSync.mockReturnValue('gemini-4-Neon-fast\tGemini 4 Neon\n');
    const { createAdapter } = await factories();
    expect(createAdapter('cli-gemini').models).toEqual({ strong: 'gemini-4-Neon-fast', cheap: 'gemini-4-Neon-fast' });
  });

  it.each(['strong', 'cheap', 'visual'])('sends the %s tier and prompt as arguments with -p last', async (tier) => {
    vi.stubEnv('OPENTUTOR_AGY_STRONG_MODEL', 'neon-high');
    vi.stubEnv('OPENTUTOR_AGY_CHEAP_MODEL', 'neon-low');
    const { createAdapter } = await factories();
    const child = mockChild();
    const model = tier === 'cheap' ? 'neon-low' : 'neon-high'; // #533: visual uses the strong tier
    const beforeSend = vi.fn(() => expect(spawn).not.toHaveBeenCalled());
    const reply = createAdapter('agy').generate('system instructions', messages, { model: tier, beforeSend });
    await Promise.resolve();
    expect(beforeSend).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledExactlyOnceWith('agy', [
      '--model', model, '--output-format', 'text', '-p',
      'system instructions\n\n<conversation_json>\n[{"role":"assistant","content":"previous turn"},{"role":"user","content":"&lt;question&gt;"}]\n</conversation_json>',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.emit('data', '  answer\n');
    child.emit('close', 0);
    await expect(reply).resolves.toEqual({ text: 'answer', model, usage: null });
  });

  it.each([
    ['exit', 'Agy CLI exited with code 1'],
    ['start error', 'Agy CLI could not be started'],
    ['empty output', 'Agy CLI returned empty response'],
  ])('returns a fixed error for %s and drains stderr', async (failure, message) => {
    const { createAdapter } = await factories();
    const child = mockChild();
    const reply = createAdapter('agy').generate('system', messages);
    const result = expect(reply).rejects.toMatchObject({ message });
    expect(child.stderr.readableFlowing).toBe(true);
    child.stderr.write('private diagnostics');
    if (failure === 'start error') {
      child.emit('error', new Error('private startup information'));
    } else {
      child.stdout.emit('data', failure === 'exit' ? 'private partial output' : ' \n');
      child.emit('close', failure === 'exit' ? 1 : 0);
    }
    await result;
  });

  it.each([undefined, 200_000])('kills the child at the deadline (per-call timeout %s)', async (timeout) => {
    const { createAdapter } = await factories();
    vi.useFakeTimers();
    const child = mockChild();
    const reply = createAdapter('agy').generate('system', messages, { timeout });
    const deadline = timeout ?? 120_000;
    const result = expect(reply).rejects.toMatchObject({ message: `Agy CLI timed out after ${deadline}ms` });
    await vi.advanceTimersByTimeAsync(deadline - 1);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(child.kill).toHaveBeenCalledTimes(1);
    child.emit('close', null);
    await result;
  });
});
