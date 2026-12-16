import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generateImage, generateVideo } from '../lib/media/fal.js';
import { generateLessonVisual } from '../lib/media/index.js';

const input = { prompt: 'Two circles intersect.' };
const secret = 'fixture-key';
const cdn = 'https://v3b.fal.media/files/diagram';
const image = (url = cdn) => Response.json({ images: [{ url }] });

let fetchMock;
beforeEach(() => {
  vi.stubEnv('FAL_KEY', secret);
  fetchMock = vi.fn(async (_url, _options) => { throw new Error('Unexpected fixture request'); });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(['png', 'jpeg', 'webp'])('downloads one %s from the fal CDN without forwarding credentials (#54)', async (format) => {
  fetchMock.mockResolvedValueOnce(image())
    .mockResolvedValueOnce(new Response('media', { headers: { 'Content-Type': `image/${format}` } }));
  await expect(generateImage(input)).resolves.toBe(`data:image/${format};base64,bWVkaWE=`);
  expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://fal.run/fal-ai/flux/schnell', {
    method: 'POST',
    redirect: 'error',
    signal: expect.any(AbortSignal),
    headers: { Authorization: `Key ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, num_images: 1, enable_safety_checker: true }),
  });
  expect(fetchMock).toHaveBeenNthCalledWith(2, cdn, { redirect: 'error', signal: fetchMock.mock.calls[0][1].signal });
});

it.each([
  'http://fal.media/file',
  'https://fal.media.example.org/file',
  'https://notfal.media/file',
  'https://fal.media:8443/file',
  'https://user:password@fal.media/file',
])('rejects the media URL %s before fetching it (#54)', async (url) => {
  fetchMock.mockResolvedValueOnce(image(url));
  await expect(generateImage(input)).rejects.toThrow('Unexpected fal media URL.');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  ['SVG', () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })],
  ['redirect', () => Response.redirect('https://example.test/private')],
  ['oversized Content-Length', () => new Response('media', { headers: {
    'Content-Type': 'image/png', 'Content-Length': String(2 * 1024 * 1024 + 1),
  } })],
  ['oversized stream without Content-Length', () => new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(new Uint8Array(2 * 1024 * 1024));
      stream.enqueue(new Uint8Array(1));
      stream.close();
    },
  }), { headers: { 'Content-Type': 'image/png' } })],
])('rejects an image response with %s (#54)', async (_reason, response) => {
  fetchMock.mockResolvedValueOnce(image()).mockResolvedValueOnce(response());
  await expect(generateImage(input)).rejects.toThrow('fal image download failed.');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('keeps provider details out of errors and does not download flagged images (#54)', async () => {
  const blocked = new Response(`Exhausted balance: ${secret}`, { status: 403 });
  fetchMock.mockResolvedValueOnce(blocked)
    .mockResolvedValueOnce(new Response(`malformed payload containing ${secret}`))
    .mockRejectedValueOnce(new Error(`network details containing ${secret}`))
    .mockResolvedValueOnce(Response.json({ images: [{ url: cdn }], has_nsfw_concepts: [true] }));
  await expect(generateImage(input)).rejects.toMatchObject({ message: 'fal image generation failed.' });
  await expect(generateImage(input)).rejects.toMatchObject({ message: 'fal request failed.' });
  await expect(generateImage(input)).rejects.toMatchObject({ message: 'fal request failed.' });
  await expect(generateImage(input)).rejects.toMatchObject({ message: 'fal image generation failed.' });
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('polls a configured video model using only fal API URLs, then returns its media URL (#54)', async () => {
  vi.stubEnv('FAL_VIDEO_MODEL', 'fal-ai/custom/video');
  const request = 'https://queue.fal.run/fal-ai/custom/requests/job-1';
  fetchMock.mockResolvedValueOnce(Response.json({
    request_id: 'job-1', status_url: 'https://example.test/status', response_url: 'https://example.test/result',
  })).mockResolvedValueOnce(Response.json({ status: 'IN_QUEUE' }))
    .mockResolvedValueOnce(Response.json({ status: 'COMPLETED' }))
    .mockResolvedValueOnce(Response.json({ video: { url: cdn + '.mp4' } }));

  await expect(generateVideo(input)).resolves.toBe(cdn + '.mp4');
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    'https://queue.fal.run/fal-ai/custom/video', request + '/status', request + '/status', request,
  ]);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(input);
  for (const [, options] of fetchMock.mock.calls) {
    expect(options.headers.Authorization).toBe(`Key ${secret}`);
    expect(options.redirect).toBe('error');
    expect(options.signal).toBe(fetchMock.mock.calls[0][1].signal);
  }
});

it('aborts a queued video within its budget (#54)', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ request_id: 'job-1' }))
    .mockResolvedValueOnce(Response.json({ status: 'IN_PROGRESS' }));
  await expect(generateVideo({ ...input, timeout: 50 })).rejects.toMatchObject({ message: 'fal video generation failed.' });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
});

it('does not return a video URL from another host (#54)', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ request_id: 'job-1' }))
    .mockResolvedValueOnce(Response.json({ status: 'COMPLETED' }))
    .mockResolvedValueOnce(Response.json({ video: { url: 'https://example.test/movie.mp4' } }));
  await expect(generateVideo(input)).rejects.toMatchObject({ message: 'fal video generation failed.' });
});

it.each([['', ''], ['unknown', secret], ['svg', secret], ['fal-image', ''], ['fal-video', ' ']])(
  'keeps SVG for provider %j with key %j (#54)', async (provider, key) => {
    vi.stubEnv('OPENTUTOR_VISUAL_PROVIDER', provider);
    vi.stubEnv('FAL_KEY', key);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><desc>Two circles intersect.</desc></svg>';
    const adapter = { generate: vi.fn(async (_system, _messages, _options) => ({ text: svg })) };
    await expect(generateLessonVisual({ concept: 'intersection', context: 'sets' }, adapter, { timeout: 3000 }))
      .resolves.toEqual({ svg, alt: 'Two circles intersect.' });
    expect(adapter.generate.mock.lastCall[2]).toMatchObject({ model: 'visual' });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
