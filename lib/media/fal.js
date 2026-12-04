import { setTimeout as delay } from 'node:timers/promises';

const IMAGE_ENDPOINT = 'https://fal.run/fal-ai/flux/schnell';
const QUEUE = 'https://queue.fal.run';
const DEFAULT_VIDEO_MODEL = 'blackforestlabs/flux-3-max/text-to-video';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const FAL_MEDIA_CSP = 'https://fal.media https://*.fal.media';

function mediaURL(value) {
  const url = typeof value === 'string' && URL.parse(value);
  if (url?.protocol !== 'https:' || url.port || url.username || url.password
    || (url.hostname !== 'fal.media' && !url.hostname.endsWith('.fal.media'))) {
    throw new Error('Unexpected fal media URL.');
  }
  return url.href;
}

async function falJSON(url, { signal, input, headers }) {
  const key = process.env.FAL_KEY?.trim();
  if (!key) throw new Error('fal requires FAL_KEY.');
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal,
      headers: { ...headers, Authorization: `Key ${key}`, ...(input && { 'Content-Type': 'application/json' }) },
      ...(input && { method: 'POST', body: JSON.stringify(input) }),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return null;
    }
    return await response.json();
  } catch {
    // #54: Network failures and JSON parser errors can contain upstream text or credentials.
    throw new Error('fal request failed.');
  }
}

async function downloadImage(url, signal) {
  try {
    // #54: Refuse redirects so even a trusted CDN URL cannot turn into an arbitrary fetch.
    const response = await fetch(url, { redirect: 'error', signal });
    const type = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (!response.ok || !IMAGE_TYPES.has(type) || !response.body
      || Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
      void response.body?.cancel().catch(() => {});
      throw new Error();
    }

    const chunks = [];
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_IMAGE_BYTES) {
          void reader.cancel().catch(() => {});
          throw new Error();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!size) throw new Error();
    return `data:${type};base64,${Buffer.concat(chunks, size).toString('base64')}`;
  } catch {
    throw new Error('fal image download failed.');
  }
}

export async function generateImage({ prompt, timeout = 20_000 }) {
  const signal = AbortSignal.timeout(Math.min(timeout, 20_000));
  const result = await falJSON(IMAGE_ENDPOINT, {
    signal,
    input: { prompt, num_images: 1, enable_safety_checker: true },
  });
  if (!result || result.has_nsfw_concepts?.[0]) throw new Error('fal image generation failed.');
  return downloadImage(mediaURL(result.images?.[0]?.url), signal);
}

export async function generateVideo({ prompt, timeout = 50_000 }) {
  const model = process.env.FAL_VIDEO_MODEL?.trim() || DEFAULT_VIDEO_MODEL;
  if (!/^[\w-]+(?:\/[\w.-]+)+$/.test(model) || model.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('Invalid FAL_VIDEO_MODEL.');
  }

  const budget = Math.min(timeout, 50_000);
  const signal = AbortSignal.timeout(budget);
  const input = model === DEFAULT_VIDEO_MODEL
    ? { prompt, duration: 5, reasoning_level: 'low', generate_audio: false } : { prompt };
  const submission = await falJSON(`${QUEUE}/${model}`, {
    input,
    signal,
    headers: {
      'X-Fal-Request-Start-Timeout': String(Math.max(1, Math.floor(budget / 1000))),
      'X-Fal-No-Retry': '1',
    },
  });
  const id = submission?.request_id;
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error('fal video submission failed.');

  // #54: Build status and result URLs from the fixed API origin to keep Authorization off response-supplied URLs.
  const request = `${QUEUE}/${model.split('/').slice(0, 2).join('/')}/requests/${id}`;
  try {
    for (;;) {
      const state = await falJSON(`${request}/status`, { signal });
      if (state?.status === 'COMPLETED' && !state.error && !state.error_type) break;
      if (state?.status !== 'IN_QUEUE' && state?.status !== 'IN_PROGRESS') throw new Error();
      await delay(1000, undefined, { signal });
    }
    const result = await falJSON(request, { signal });
    return mediaURL(result?.video?.url);
  } catch {
    throw new Error('fal video generation failed.');
  }
}
