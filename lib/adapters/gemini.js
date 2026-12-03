/**
 * Gemini adapter — Google's generateContent API with native fetch, no SDK (#54).
 * Text only; images and media generation are not handled here.
 *
 * Streaming is opt-in through `onToken`, as in the OpenAI adapter.
 */

import { BaseLLMAdapter } from './base.js';

// Thinking counts toward maxOutputTokens and is billed as output, so the default
// models run at the lowest level each accepts. Any other model keeps its own default:
// levels differ by model, and models before Gemini 3 reject the field.
const LOWEST_THINKING = { 'gemini-3.5-flash-lite': 'minimal', 'gemini-3.8-flash': 'low' };

export class GeminiAdapter extends BaseLLMAdapter {
  constructor(options = {}) {
    super({ name: 'gemini', ...options });
    this.apiKey = options.apiKey || process.env.GEMINI_API_KEY || '';
    this.baseURL = options.baseURL || process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
    this.cheapModel = options.cheapModel || process.env.GEMINI_CHEAP_MODEL || 'gemini-3.5-flash-lite';
    this.strongModel = options.strongModel || process.env.GEMINI_STRONG_MODEL || 'gemini-3.8-flash';
  }

  async generate(system, messages, options = {}) {
    const tier = options.model === 'visual' ? 'strong' : (options.model || 'cheap');
    const model = tier === 'strong' ? this.strongModel : this.cheapModel;
    const streaming = typeof options.onToken === 'function';
    const thinkingLevel = LOWEST_THINKING[model];

    await options.beforeSend?.();
    const response = await fetch(`${this.baseURL}/models/${model}:${streaming ? 'streamGenerateContent?alt=sse' : 'generateContent'}`, {
      method: 'POST',
      // The key goes in a header: a `?key=` URL ends up in logs.
      headers: { 'x-goog-api-key': this.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: {
          maxOutputTokens: options.maxTokens || (tier === 'strong' ? 4096 : 1024),
          ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        },
      }),
      signal: AbortSignal.timeout(options.timeout || (tier === 'strong' ? 120_000 : 60_000)),
    });

    if (!response.ok) throw await this._httpError(response);

    const reply = { text: '', finishReason: null, blockReason: null, usage: null };
    if (streaming) await this._readStream(response, reply, options.onToken);
    else this._take(await response.json(), reply);

    // A blocked or filtered reply arrives as HTTP 200. Returning it would show the
    // student an empty or cut-off answer, or grade one.
    this._refuse(reply);
    const why = (!reply.finishReason && streaming ? 'stream ended early' : null)
      || (!reply.text ? reply.finishReason || 'empty' : null);
    if (why) throw this._incomplete(why);

    return { text: reply.text, model, usage: reply.usage };
  }

  _incomplete(why) {
    return new Error(`${this.name}: no complete reply (${why})`);
  }

  // Throws if Google blocked or filtered the reply. `rejected` tells the web routes to
  // withdraw any text of it the student has already been shown.
  _refuse({ blockReason, finishReason }) {
    const why = blockReason || (finishReason && !['STOP', 'MAX_TOKENS'].includes(finishReason) ? finishReason : null);
    if (why) throw Object.assign(this._incomplete(why), { rejected: true });
  }

  async _httpError(response) {
    // Redact decoded values: \uXXXX escapes would hide a key from a match on the raw body.
    // A body that is not JSON cannot be decoded, so it stays out of the error.
    let data;
    try { data = JSON.parse(await response.text()); } catch { /* not JSON: keep the HTTP status */ }
    const body = data === undefined ? '' : ` ${this._redact(JSON.stringify(data)).slice(0, 300)}`;
    const err = new Error(`${this.name}: HTTP ${response.status}${body}`);
    // Callers tell a rejected key by 401; Gemini answers it with 400 and this reason.
    const details = data?.error?.details;
    const badKey = response.status === 400 && Array.isArray(details) && details.some((d) => d?.reason === 'API_KEY_INVALID');
    err.status = badKey ? 401 : response.status;
    return err;
  }

  _redact(text) {
    const own = this.apiKey ? text.replaceAll(this.apiKey, '…') : text;
    return own.replace(/AIza[\w-]{10,}/g, '…');
  }

  // One response body, or one streamed chunk of it. Returns the new text.
  _take(data, reply) {
    const candidate = data.candidates?.[0];
    const text = (candidate?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
    reply.text += text;
    reply.finishReason = candidate?.finishReason || reply.finishReason;
    reply.blockReason = data.promptFeedback?.blockReason || reply.blockReason;
    reply.usage = toUsage(data.usageMetadata) || reply.usage;
    return text;
  }

  async _readStream(response, reply, onToken) {
    const decoder = new TextDecoder();
    let buffer = '';

    const consume = (frame) => {
      for (const line of frame.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        let data;
        try { data = JSON.parse(line.slice(5)); } catch { continue; }
        if (data.error) throw new Error(`${this.name}: stream error ${this._redact(String(data.error.message || '')).slice(0, 300)}`);
        const chunk = this._take(data, reply);
        this._refuse(reply); // before this frame's text reaches the student
        if (chunk) onToken(chunk);
      }
    };

    for await (const value of response.body) {
      buffer += decoder.decode(value, { stream: true });
      // Frames end at a blank line, CRLF here, and can arrive split across reads.
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop();
      frames.forEach(consume);
    }
    consume(buffer + decoder.decode());
  }
}

// Thinking is billed as output but counted apart from the reply (#298).
function toUsage(usage) {
  return usage
    ? { input_tokens: usage.promptTokenCount, output_tokens: (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0) }
    : null;
}
