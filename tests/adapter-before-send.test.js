import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import {
  ClaudeCLIAdapter, ClaudeSDKAdapter, OpenAIAdapter, OpenRouterAdapter, OllamaAdapter,
} from '../lib/adapters/index.js';
import { GeminiAdapter } from '../lib/adapters/gemini.js';

vi.mock('child_process', async (importOriginal) => ({ ...(await importOriginal()), spawn: vi.fn() }));

// #467: options.beforeSend is the last await before the request or spawn, and a throw sends nothing.
const ok = () => new Response(JSON.stringify({
  choices: [{ message: { content: 'hi' } }], message: { content: 'hi' },
  candidates: [{ content: { parts: [{ text: 'hi' }] } }],
}), { status: 200 });

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = vi.fn();
  queueMicrotask(() => { child.stdout.emit('data', 'hi'); child.emit('close', 0); });
  return child;
}

describe('beforeSend', () => {
  let events;
  beforeEach(() => {
    events = [];
    vi.stubGlobal('fetch', vi.fn(async () => { events.push('send'); return ok(); }));
    spawn.mockImplementation(() => { events.push('send'); return fakeChild(); });
  });
  afterEach(() => { vi.unstubAllGlobals(); spawn.mockReset(); });

  const make = {
    'claude-sdk': () => {
      const a = new ClaudeSDKAdapter({ apiKey: 'k' });
      // Initialisation is slow; the check must still come after it.
      a._getClient = async () => {
        await new Promise((r) => setTimeout(r, 10));
        events.push('init');
        return { messages: { create: async () => { events.push('send'); return { content: [{ type: 'text', text: 'hi' }], usage: {} }; } } };
      };
      return a;
    },
    'claude-cli': () => new ClaudeCLIAdapter(),
    openai: () => new OpenAIAdapter({ apiKey: 'k' }),
    openrouter: () => new OpenRouterAdapter({ apiKey: 'k' }),
    ollama: () => new OllamaAdapter(),
    gemini: () => new GeminiAdapter({ apiKey: 'k' }),
  };

  for (const [name, build] of Object.entries(make)) {
    it(`${name} runs beforeSend last, right before sending`, async () => {
      await build().generate('s', [{ role: 'user', content: 'x' }], { beforeSend: async () => { events.push('check'); } });
      expect(events.at(-2)).toBe('check');
      expect(events.at(-1)).toBe('send');
      if (name === 'claude-sdk') expect(events).toEqual(['init', 'check', 'send']);
    });

    it(`${name} sends nothing when beforeSend throws`, async () => {
      await expect(build().generate('s', [{ role: 'user', content: 'x' }], {
        beforeSend: async () => { throw new Error('consent withdrawn'); },
      })).rejects.toThrow('consent withdrawn');
      expect(events).not.toContain('send');
    });
  }
});
