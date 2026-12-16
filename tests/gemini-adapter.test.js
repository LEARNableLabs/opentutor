import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAdapter, createAdapterFromEnv, createPipelineAdapterFromEnv, GeminiAdapter } from '../lib/adapters/index.js';
import { recordModelCall } from '../lib/core/model-calls.js';

// #54: the Gemini text adapter. fetch is always stubbed; nothing here calls Google.
// The factory's local fallback also stays offline (#532).
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal()),
  execFileSync: vi.fn(() => ''),
}));

const reply = (body, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
const answer = (parts, finishReason = 'STOP', extra = {}) => ({ candidates: [{ content: { role: 'model', parts }, finishReason }], ...extra });
const stub = (fetchMock) => { vi.stubGlobal('fetch', fetchMock); return fetchMock; };
const sent = (fetchMock) => JSON.parse(fetchMock.mock.calls[0][1].body);
const hi = [{ role: 'user', content: 'hi' }];

beforeEach(() => {
  for (const name of ['GEMINI_API_KEY', 'GEMINI_CHEAP_MODEL', 'GEMINI_STRONG_MODEL', 'GEMINI_BASE_URL']) vi.stubEnv(name, undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('selecting Gemini', () => {
  it('is created by name, from OPENTUTOR_LLM and for the pipeline', () => {
    vi.stubEnv('OPENTUTOR_LLM', 'gemini');
    vi.stubEnv('OPENTUTOR_PIPELINE_LLM', undefined);
    vi.stubEnv('CLAUDE_PIPELINE_BACKEND', undefined);
    vi.stubEnv('GEMINI_API_KEY', 'from-env');
    for (const adapter of [createAdapter('gemini'), createAdapterFromEnv(), createPipelineAdapterFromEnv()]) {
      expect(adapter).toBeInstanceOf(GeminiAdapter);
      expect(adapter).toMatchObject({ name: 'gemini', apiKey: 'from-env' });
    }
  });

  // A Google key in the shell is often there for something else, so it is opt-in by name.
  it('is not inferred from a key alone', () => {
    for (const name of ['OPENTUTOR_LLM', 'CLAUDE_BACKEND', 'ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY']) vi.stubEnv(name, undefined);
    vi.stubEnv('GEMINI_API_KEY', 'k');
    expect(createAdapterFromEnv().name).toBe('claude-cli');
  });

  it('has a default model pair that env and options replace', () => {
    expect(new GeminiAdapter()).toMatchObject({ cheapModel: 'gemini-3.5-flash-lite', strongModel: 'gemini-3.8-flash' });
    vi.stubEnv('GEMINI_CHEAP_MODEL', 'env-cheap');
    vi.stubEnv('GEMINI_STRONG_MODEL', 'env-strong');
    expect(new GeminiAdapter()).toMatchObject({ cheapModel: 'env-cheap', strongModel: 'env-strong' });
    expect(new GeminiAdapter({ cheapModel: 'a', strongModel: 'b' })).toMatchObject({ cheapModel: 'a', strongModel: 'b' });
  });
});

describe('Gemini generate()', () => {
  it('posts the conversation in Gemini form, with the key in a header only', async () => {
    const f = stub(reply(answer([{ text: 'Hel' }, { text: 'lo' }])));
    const result = await new GeminiAdapter({ apiKey: 'secret' }).generate('SYSTEM', [
      { role: 'user', content: 'hi' }, { role: 'assistant', content: 'yes?' }, { role: 'user', content: 'why' },
    ]);

    expect(result).toEqual({ text: 'Hello', model: 'gemini-3.5-flash-lite', usage: null });
    const [url, request] = f.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(request.headers['x-goog-api-key']).toBe('secret');
    expect(sent(f)).toEqual({
      systemInstruction: { parts: [{ text: 'SYSTEM' }] },
      contents: [
        { role: 'user', parts: [{ text: 'hi' }] },
        { role: 'model', parts: [{ text: 'yes?' }] },
        { role: 'user', parts: [{ text: 'why' }] },
      ],
      generationConfig: { maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: 'minimal' } },
    });
  });

  it('uses the strong model, its token room and its lowest thinking level when asked', async () => {
    const f = stub(reply(answer([{ text: 'ok' }])));
    await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi, { model: 'strong' });
    expect(f.mock.calls[0][0]).toContain('/models/gemini-3.8-flash:generateContent');
    expect(sent(f).generationConfig).toEqual({ maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: 'low' } });
  });

  // Levels differ by model, and models before Gemini 3 reject the field.
  it('sends no thinking setting for a model it does not know, and passes maxTokens through', async () => {
    const f = stub(reply(answer([{ text: 'ok' }])));
    await new GeminiAdapter({ apiKey: 'k', cheapModel: 'gemini-2.5-flash-lite' }).generate('s', hi, { maxTokens: 150 });
    expect(sent(f).generationConfig).toEqual({ maxOutputTokens: 150 });
  });

  it('leaves thought summaries out of the reply', async () => {
    stub(reply(answer([{ text: 'private reasoning', thought: true }, { text: 'Answer' }])));
    expect((await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi)).text).toBe('Answer');
  });

  // #298: Google bills thinking at the output rate but counts it apart from the reply.
  it('reports usage so the recorded call counts thinking as output', async () => {
    stub(reply(answer([{ text: 'ok' }], 'STOP', { usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 3, thoughtsTokenCount: 40, totalTokenCount: 55 } })));
    const rows = [];
    const result = await recordModelCall(new GeminiAdapter({ apiKey: 'k' }), { recordModelCall: (row) => rows.push(row) },
      { purpose: 'chat', payer: 'deployment', trial: false }, ['s', hi, {}]);
    expect(result.usage).toEqual({ input_tokens: 12, output_tokens: 43 });
    expect(rows[0]).toMatchObject({ backend: 'gemini', model: 'gemini-3.5-flash-lite', input_tokens: 12, output_tokens: 43, error: null });
  });

  it('returns a reply cut at the token limit, as the other adapters do', async () => {
    stub(reply(answer([{ text: 'half' }], 'MAX_TOKENS')));
    expect((await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi)).text).toBe('half');
  });

  it.each([
    ['a blocked prompt', { promptFeedback: { blockReason: 'SAFETY' } }, 'SAFETY'],
    ['a reply stopped for safety', answer([{ text: 'partial' }], 'SAFETY'), 'SAFETY'],
    ['thinking that used up the token limit', answer([], 'MAX_TOKENS'), 'MAX_TOKENS'],
  ])('throws on %s instead of returning it as an answer', async (_label, body, why) => {
    stub(reply(body));
    await expect(new GeminiAdapter({ apiKey: 'k' }).generate('s', hi)).rejects.toThrow(`gemini: no complete reply (${why})`);
  });

  it.each([429, 403, 503])('keeps HTTP %i on the error', async (status) => {
    stub(reply({ error: { code: status, message: 'nope' } }, status));
    const err = await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi).catch((e) => e);
    expect(err.status).toBe(status);
    expect(err.message).toContain(`gemini: HTTP ${status}`);
  });

  // Gemini answers a bad key with 400; the other backends' callers know it as 401.
  it('maps an invalid key to 401 and leaves other 400s alone', async () => {
    const bad = (reason) => reply({ error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ reason }] } }, 400);
    const adapter = new GeminiAdapter({ apiKey: 'k' });
    stub(bad('API_KEY_INVALID'));
    await expect(adapter.generate('s', hi)).rejects.toMatchObject({ status: 401 });
    stub(bad('SOMETHING_ELSE'));
    await expect(adapter.generate('s', hi)).rejects.toMatchObject({ status: 400 });
  });

  it('keeps the status when the error body is not JSON', async () => {
    stub(vi.fn(async () => new Response('<html>Bad Request</html>', { status: 400 })));
    await expect(new GeminiAdapter({ apiKey: 'k' }).generate('s', hi)).rejects.toMatchObject({ status: 400 });
  });

  it('redacts API keys from error text, whatever their shape', async () => {
    const bad = (message) => vi.fn(async () => new Response(JSON.stringify({ error: message }), { status: 400 }));
    stub(bad(`${'x'.repeat(280)} my-own-key AIzaSyOTHERkey1234567890`));
    const first = await new GeminiAdapter({ apiKey: 'my-own-key' }).generate('s', hi).catch((e) => e);
    // The key straddles the 300-character cut, so it must be removed before cutting.
    expect(first.message).not.toContain('my-own');
    stub(bad('bad my-own-key AIzaSyOTHERkey1234567890'));
    const second = await new GeminiAdapter({ apiKey: 'my-own-key' }).generate('s', hi).catch((e) => e);
    expect(second.message).toBe('gemini: HTTP 400 {"error":"bad … …"}');
  });

  // JSON can spell any character as \uXXXX, which hides a key from a match on the raw body.
  it.each(['AIzaSyFAKEReviewKey12345678901234567890', 'my-own-key'])('redacts %s when the error body escapes it', async (key) => {
    const escaped = `\\u${key.charCodeAt(0).toString(16).padStart(4, '0')}${key.slice(1)}`;
    stub(vi.fn(async () => new Response(`{"error":{"message":"bad ${escaped}"}}`, { status: 400 })));
    const err = await new GeminiAdapter({ apiKey: key }).generate('s', hi).catch((e) => e);
    expect(err.message).toBe('gemini: HTTP 400 {"error":{"message":"bad …"}}');
  });

  // Cut-off JSON cannot be decoded, so nothing in it can be checked.
  it('leaves a body it cannot decode out of the error', async () => {
    stub(vi.fn(async () => new Response('{"error":{"message":"\\u0041IzaSyFAKEReviewKey12345678901234567890', { status: 502 })));
    const err = await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi).catch((e) => e);
    expect(err.message).toBe('gemini: HTTP 502');
  });

  it.each([['cheap', 60_000], ['strong', 120_000]])('defaults the %s tier deadline to %i ms', async (model, ms) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    stub(reply(answer([{ text: 'ok' }])));
    await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi, { model });
    expect(timeout).toHaveBeenCalledWith(ms);
  });

  it('aborts a stalled response at the deadline supplied by the caller', async () => {
    stub(vi.fn(async (_url, { signal }) => ({
      ok: true,
      json: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    })));
    // AbortSignal.timeout uses an unref'ed timer.
    const keepAlive = setTimeout(() => {}, 1000);
    try {
      await expect(new GeminiAdapter({ apiKey: 'k' }).generate('s', hi, { timeout: 20 })).rejects.toMatchObject({ name: 'TimeoutError' });
    } finally {
      clearTimeout(keepAlive);
    }
  });
});

describe('Gemini streaming', () => {
  // Frames end in CRLF on Google's endpoint, and reads can split them anywhere.
  const sse = (frames, { eol = '\r\n', size = 7 } = {}) => {
    const bytes = new TextEncoder().encode(frames.map((f) => `data: ${JSON.stringify(f)}${eol}${eol}`).join(''));
    return vi.fn(async () => new Response(new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
        controller.close();
      },
    })));
  };
  const piece = (text, extra = {}) => ({ candidates: [{ content: { parts: [{ text }] } }], ...extra });
  const run = async () => {
    const seen = [];
    const result = await new GeminiAdapter({ apiKey: 'k' }).generate('s', hi, { onToken: (t) => seen.push(t) });
    return { seen, result };
  };

  it.each(['\r\n', '\n'])('calls onToken per chunk and returns text and final usage (line ending %j)', async (eol) => {
    const f = stub(sse([
      piece('Héllo ', { usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 } }),
      { candidates: [{ content: { parts: [{ text: 'hidden', thought: true }] } }] },
      piece('world'),
      { candidates: [{ finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 4, thoughtsTokenCount: 2 } },
    ], { eol }));
    const { seen, result } = await run();
    expect(f.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse');
    expect(seen).toEqual(['Héllo ', 'world']);
    expect(result).toEqual({ text: 'Héllo world', model: 'gemini-3.5-flash-lite', usage: { input_tokens: 5, output_tokens: 6 } });
  });

  it.each([
    ['ends without a finish reason', [piece('half')], 'stream ended early'],
    ['is stopped for safety', [piece('half'), { candidates: [{ finishReason: 'SAFETY' }] }], 'SAFETY'],
    ['carries an error', [piece('half'), { error: { code: 503, message: 'overloaded' } }], 'stream error'],
  ])('throws when the stream %s', async (_label, frames, why) => {
    stub(sse(frames));
    await expect(run()).rejects.toThrow(why);
  });

  it.each([
    ['a safety stop', { candidates: [{ content: { parts: [{ text: 'filtered' }] }, finishReason: 'SAFETY' }] }, 'SAFETY'],
    ['another rejected finish', { candidates: [{ content: { parts: [{ text: 'filtered' }] }, finishReason: 'RECITATION' }] }, 'RECITATION'],
    ['a blocked prompt', piece('filtered', { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }), 'PROHIBITED_CONTENT'],
  ])('never hands on the text of a frame that carries %s', async (_label, frame, why) => {
    stub(sse([piece('fine '), frame, piece('after')]));
    const seen = [];
    await expect(new GeminiAdapter({ apiKey: 'k' }).generate('s', hi, { onToken: (t) => seen.push(t) })).rejects.toThrow(why);
    expect(seen).toEqual(['fine ']);
  });

  it('hands on the last text of a reply that ends normally or at the token limit', async () => {
    for (const finishReason of ['STOP', 'MAX_TOKENS']) {
      stub(sse([piece('all'), { candidates: [{ content: { parts: [{ text: ' of it' }] }, finishReason }] }]));
      expect((await run()).seen).toEqual(['all', ' of it']);
    }
  });
});
