/**
 * Adapter factory — resolves the right LLM adapter from config or env.
 *
 * Supported backends:
 *   claude-sdk  — Anthropic API (requires ANTHROPIC_API_KEY)
 *   cli-claude  — Claude Code CLI, `claude -p` (requires `claude` in PATH); also `cli`, `claude-cli`
 *   cli-gemini  — Antigravity CLI, `agy -p`, Gemini models (requires `agy` in PATH); also `agy` (#540)
 *   openai      — OpenAI API (requires OPENAI_API_KEY)
 *   openrouter  — 200+ models via OpenRouter (requires OPENROUTER_API_KEY)
 *   ollama      — Local models via Ollama (requires Ollama running)
 *   gemini      — Google Gemini API (requires GEMINI_API_KEY; only when named, #54)
 */

import { execFileSync } from 'child_process';
import { stripVTControlCharacters } from 'util';
import { ClaudeSDKAdapter } from './claude-sdk.js';
import { ClaudeCLIAdapter } from './claude-cli.js';
import { AgyCLIAdapter } from './agy.js';
import { OpenAIAdapter } from './openai.js';
import { OpenRouterAdapter } from './openrouter.js';
import { OllamaAdapter } from './ollama.js';
import { GeminiAdapter } from './gemini.js';

const ADAPTERS = {
  'claude-sdk': ClaudeSDKAdapter,
  sdk: ClaudeSDKAdapter,
  'cli-claude': ClaudeCLIAdapter,
  'claude-cli': ClaudeCLIAdapter,
  cli: ClaudeCLIAdapter,
  'cli-gemini': AgyCLIAdapter,
  agy: AgyCLIAdapter,
  openai: OpenAIAdapter,
  openrouter: OpenRouterAdapter,
  ollama: OllamaAdapter,
  gemini: GeminiAdapter,
};

export function createAdapter(backend, options = {}) {
  const AdapterClass = ADAPTERS[backend];
  if (!AdapterClass) {
    throw new Error(`Unknown LLM backend: "${backend}". Available: ${Object.keys(ADAPTERS).join(', ')}`);
  }
  // #540: a named agy backend without model settings still prefers a listed Neon model.
  if (AdapterClass === AgyCLIAdapter && !options.defaultModel && !options.strongModel && !options.cheapModel
    && !process.env.OPENTUTOR_AGY_STRONG_MODEL && !process.env.OPENTUTOR_AGY_CHEAP_MODEL) {
    const defaultModel = detectNeonModel();
    if (defaultModel) return new AdapterClass({ ...options, defaultModel });
  }
  return new AdapterClass(options);
}

let neonModel;
function detectNeonModel() {
  if (neonModel !== undefined) return neonModel;
  // Cache misses as well so Hydrogen-only listings don't trigger repeated probes (#532).
  neonModel = null;
  try {
    const output = execFileSync('agy', ['models'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1_500,
      killSignal: 'SIGKILL',
    });
    for (const line of stripVTControlCharacters(output).split('\n')) {
      const id = line.trim().match(/^(?:[-*•|]\s*)?([\w][\w./-]*)(?=\s|$)/)?.[1];
      if (id && /neon/i.test(id)) {
        neonModel = id;
        break;
      }
    }
  } catch {
    // A missing CLI or failed listing leaves Claude available without exposing diagnostics (#532).
  }
  return neonModel;
}

export function createAdapterFromEnv() {
  const backend = process.env.OPENTUTOR_LLM
    || process.env.CLAUDE_BACKEND
    || (process.env.ANTHROPIC_API_KEY ? 'claude-sdk'
      : process.env.OPENROUTER_API_KEY ? 'openrouter'
      : process.env.OPENAI_API_KEY ? 'openai' : null);
  if (backend) return createAdapter(backend);

  if (process.env.OPENTUTOR_AGY_STRONG_MODEL || process.env.OPENTUTOR_AGY_CHEAP_MODEL) {
    return createAdapter('agy');
  }
  const defaultModel = detectNeonModel();
  if (defaultModel) return createAdapter('agy', { defaultModel });

  // Pin Sonnet only when neither a backend nor an API key selected one (#532).
  return createAdapter('cli', {
    strongModel: process.env.OPENTUTOR_CLI_STRONG_MODEL || 'sonnet',
    cheapModel: process.env.OPENTUTOR_CLI_CHEAP_MODEL || 'sonnet',
  });
}

// Its own override, else the same backend as lessons, key inference included (#207).
export function createPipelineAdapterFromEnv() {
  const backend = process.env.OPENTUTOR_PIPELINE_LLM || process.env.CLAUDE_PIPELINE_BACKEND;
  return backend ? createAdapter(backend) : createAdapterFromEnv();
}

export { BaseLLMAdapter } from './base.js';
export { ClaudeSDKAdapter } from './claude-sdk.js';
export { ClaudeCLIAdapter } from './claude-cli.js';
export { AgyCLIAdapter } from './agy.js';
export { OpenAIAdapter } from './openai.js';
export { OpenRouterAdapter } from './openrouter.js';
export { OllamaAdapter } from './ollama.js';
export { GeminiAdapter } from './gemini.js';
