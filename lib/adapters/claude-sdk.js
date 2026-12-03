/**
 * Claude SDK adapter — calls Anthropic API directly.
 * Fastest option for multi-call pipelines (no subprocess overhead).
 */

import { BaseLLMAdapter } from './base.js';

export class ClaudeSDKAdapter extends BaseLLMAdapter {
  constructor(options = {}) {
    super({ name: 'claude-sdk', ...options });
    this.apiKey = options.apiKey || process.env.ANTHROPIC_API_KEY;
    this.studentKey = options.studentKey;
    this.cheapModel = options.cheapModel || process.env.CLAUDE_CHEAP_MODEL || 'claude-haiku-4-5-20251001';
    this.strongModel = options.strongModel || process.env.CLAUDE_STRONG_MODEL || 'claude-sonnet-4-20250514';
    this.visualModel = process.env.OPENTUTOR_VISUAL_MODEL || 'claude-fable-5-2';
    this._client = null;
  }

  async _getClient() {
    if (!this._client) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      // #240: the SDK can log request headers in debug mode. Add a student's key after that boundary.
      this._client = this.studentKey
        ? new Anthropic({
          apiKey: null, authToken: null, baseURL: 'https://api.anthropic.com', maxRetries: 0,
          fetch: async (url, init) => {
            const headers = new Headers(init.headers);
            headers.set('x-api-key', this.apiKey);
            const response = await fetch(url, { ...init, headers, redirect: 'error' });
            if (response.ok) return response;
            const detail = (await response.json().catch(() => null))?.error;
            // Anthropic can report exhausted credits as invalid_request_error (400).
            const quota = detail?.type === 'insufficient_quota' || detail?.code === 'insufficient_quota'
              || (response.status === 400 && /^Your credit balance is too low\b/i.test(detail?.message));
            return Response.json(quota ? { error: { type: 'insufficient_quota' } } : {}, { status: response.status });
          },
        })
        : new Anthropic({ apiKey: this.apiKey });
    }
    return this._client;
  }

  withImages(text, images) {
    return [
      { type: 'text', text },
      ...images.flatMap(({ file, png }) => [
        { type: 'text', text: file },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } },
      ]),
    ];
  }

  async generate(system, messages, options = {}) {
    const client = await this._getClient();
    const tier = options.model || 'cheap';
    const strong = tier === 'strong' || tier === 'visual';
    const model = tier === 'visual' ? this.visualModel : (strong ? this.strongModel : this.cheapModel);
    const maxTokens = options.maxTokens || (strong ? 4096 : 1024);

    const params = {
      model,
      max_tokens: maxTokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
    };

    if (options.webSearch) {
      params.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: options.webSearchMaxUses || 5 }];
    }

    const timeout = options.timeout || (strong ? 120_000 : 60_000);
    await options.beforeSend?.();
    const response = await client.messages.create(params, { timeout, ...(this.studentKey && { headers: { 'x-api-key': null } }) });

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');

    return { text, model, usage: response.usage };
  }
}
