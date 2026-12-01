/**
 * Adapter factory — resolves the right LLM adapter from config or env.
 *
 * Supported backends:
 *   claude-sdk  — Anthropic API (requires ANTHROPIC_API_KEY)
 *   claude-cli  — Claude Code CLI (requires `claude` in PATH)
 *   openai      — OpenAI API (requires OPENAI_API_KEY)
 *   openrouter  — 200+ models via OpenRouter (requires OPENROUTER_API_KEY)
 *   ollama      — Local models via Ollama (requires Ollama running)
 *   gemini      — Google Gemini API (requires GEMINI_API_KEY; only when named, #54)
 */

import { ClaudeSDKAdapter } from './claude-sdk.js';
import { ClaudeCLIAdapter } from './claude-cli.js';
import { OpenAIAdapter } from './openai.js';
import { OpenRouterAdapter } from './openrouter.js';
import { OllamaAdapter } from './ollama.js';
import { GeminiAdapter } from './gemini.js';

const ADAPTERS = {
  'claude-sdk': ClaudeSDKAdapter,
  sdk: ClaudeSDKAdapter,
  'claude-cli': ClaudeCLIAdapter,
  cli: ClaudeCLIAdapter,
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
  return new AdapterClass(options);
}

export function createAdapterFromEnv() {
  const backend = process.env.OPENTUTOR_LLM
    || process.env.CLAUDE_BACKEND
    || (process.env.ANTHROPIC_API_KEY ? 'claude-sdk'
      : process.env.OPENROUTER_API_KEY ? 'openrouter'
      : process.env.OPENAI_API_KEY ? 'openai'
      : 'cli');
  return createAdapter(backend);
}

// Its own override, else the same backend as lessons, key inference included (#207).
export function createPipelineAdapterFromEnv() {
  const backend = process.env.OPENTUTOR_PIPELINE_LLM || process.env.CLAUDE_PIPELINE_BACKEND;
  return backend ? createAdapter(backend) : createAdapterFromEnv();
}

export { BaseLLMAdapter } from './base.js';
export { ClaudeSDKAdapter } from './claude-sdk.js';
export { ClaudeCLIAdapter } from './claude-cli.js';
export { OpenAIAdapter } from './openai.js';
export { OpenRouterAdapter } from './openrouter.js';
export { OllamaAdapter } from './ollama.js';
export { GeminiAdapter } from './gemini.js';
