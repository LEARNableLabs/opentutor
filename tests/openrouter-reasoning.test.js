import { describe, it, expect, vi, afterEach } from 'vitest';
import { OpenRouterAdapter } from '../lib/adapters/index.js';

// #631: some OpenRouter endpoints refuse `reasoning: { enabled: false }` with a 400. The adapter
// retries once without the field and stops sending it to that model for the rest of the process.
// The memory is process-wide, so each test uses its own model id.

const MANDATORY = '{"error":{"message":"Reasoning is mandatory for this endpoint and cannot be disabled.","code":400}}';
const reply = () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
const sse = () => new Response(new ReadableStream({
  start(c) {
    c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\n\ndata: [DONE]\n\n`));
    c.close();
  },
}));

// A stand-in for an endpoint whose reasoning cannot be turned off.
function mandatoryEndpoint(ok = reply) {
  const f = vi.fn(async (_url, init) => (JSON.parse(init.body).reasoning?.enabled === false
    ? new Response(MANDATORY, { status: 400 }) : ok()));
  vi.stubGlobal('fetch', f);
  return f;
}
const sent = (f) => f.mock.calls.map(([, init]) => JSON.parse(init.body));

afterEach(() => vi.unstubAllGlobals());

describe('OpenRouter mandatory reasoning (#631)', () => {
  it('retries once without reasoning and remembers the model', async () => {
    const f = mandatoryEndpoint();
    const adapter = new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-a' });

    const r = await adapter.generate('s', [{ role: 'user', content: 'hi' }]);
    expect(r.text).toBe('ok');
    expect(sent(f).map((b) => b.reasoning)).toEqual([{ enabled: false }, undefined]);

    // A later call, even from a new adapter, skips the doomed first attempt.
    await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-a' }).generate('s', []);
    expect(f).toHaveBeenCalledTimes(3);
    expect(sent(f)[2]).not.toHaveProperty('reasoning');
  });

  it('retries on the streaming path too', async () => {
    const f = mandatoryEndpoint(sse);
    const seen = [];
    const r = await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-stream' })
      .generate('s', [], { onToken: (t) => seen.push(t) });
    expect(r.text).toBe('ok');
    expect(seen).toEqual(['ok']);
    expect(sent(f).map((b) => [b.stream, b.reasoning])).toEqual([[true, { enabled: false }], [true, undefined]]);
  });

  it('still retries when error detail is hidden from the message', async () => {
    const f = mandatoryEndpoint();
    const r = await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-quiet', includeErrorDetail: false })
      .generate('s', []);
    expect(r.text).toBe('ok');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('runs beforeSend again before the retry, and a throw there stops it', async () => {
    const f = mandatoryEndpoint();
    let calls = 0;
    const beforeSend = async () => { calls += 1; if (calls > 1) throw new Error('consent withdrawn'); };
    const err = await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-consent' })
      .generate('s', [], { beforeSend }).catch((e) => e);
    expect(err.message).toBe('consent withdrawn');
    expect(calls).toBe(2);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('keeps disabling reasoning for other models', async () => {
    const f = mandatoryEndpoint();
    const adapter = new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-b', strongModel: 'test/optional' });
    await adapter.generate('s', []);
    vi.stubGlobal('fetch', f.mockImplementation(async () => reply()));
    await adapter.generate('s', [], { model: 'strong' });
    expect(sent(f).at(-1).reasoning).toEqual({ enabled: false });
  });

  it('keeps an instance\'s own reasoning setting for a remembered model', async () => {
    const f = mandatoryEndpoint();
    await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-d' }).generate('s', []);
    await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-d', extraBody: { reasoning: { effort: 'low' } } })
      .generate('s', []);
    expect(sent(f).at(-1).reasoning).toEqual({ effort: 'low' });
  });

  it('remembers the refusal per endpoint, not per model id alone', async () => {
    const f = mandatoryEndpoint();
    await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-e' }).generate('s', []);
    vi.stubGlobal('fetch', f.mockImplementation(async () => reply()));
    await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-e', baseURL: 'http://localhost:3198/api/v1' })
      .generate('s', []);
    expect(sent(f).at(-1).reasoning).toEqual({ enabled: false });
  });

  it('keeps the HTTP status when the refusal body cannot be read', async () => {
    const broken = new Response(new ReadableStream({ pull(c) { c.error(new Error('reset')); } }), { status: 429 });
    vi.stubGlobal('fetch', vi.fn(async () => broken));
    const err = await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/broken-body' }).generate('s', []).catch((e) => e);
    expect(err.status).toBe(429);
  });

  it('does not retry other 400s', async () => {
    const f = vi.fn(async () => new Response('{"error":{"message":"not a valid model ID"}}', { status: 400 }));
    vi.stubGlobal('fetch', f);
    const err = await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/bad-id' }).generate('s', []).catch((e) => e);
    expect(err.status).toBe(400);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('surfaces the retry error when the retry fails too', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response(MANDATORY, { status: 400 }))
      .mockResolvedValueOnce(new Response('Insufficient credits', { status: 402 }));
    vi.stubGlobal('fetch', f);
    const err = await new OpenRouterAdapter({ apiKey: 'k', cheapModel: 'test/mandatory-c' }).generate('s', []).catch((e) => e);
    expect(err.status).toBe(402);
    expect(err.message).toBe('openrouter: HTTP 402 Insufficient credits');
    expect(f).toHaveBeenCalledTimes(2);
  });
});
