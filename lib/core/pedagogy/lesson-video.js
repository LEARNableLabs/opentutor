import { VIDEO_ID } from '../links.js';

const WATCH_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

// #469: Some curriculum links lead to video pages or channels rather than an embeddable player.
export function isVideoResourcePage(resource) {
  const url = typeof resource === 'string' && URL.parse(resource);
  if (!url) return false;
  const host = url.hostname.replace(/^www\.|\.$/g, '');
  return /(^|\.)(youtube(-nocookie)?\.com|youtu\.be|vimeo\.com)$/.test(host)
    || (host === 'ted.com' && url.pathname.startsWith('/talks/'))
    || (host === 'khanacademy.org' && url.pathname.includes('/v/'))
    || (host === 'coursera.org' && url.pathname.startsWith('/lecture/'));
}

/** #286: Only watch links can supply a player, and only their own t= can set its start. */
export function parseVideoResource(resource, { includeShorts = false } = {}) {
  if (typeof resource !== 'string' || !/^https?:\/\//.test(resource) || /[\s\\]/.test(resource)) return null;
  let url;
  try { url = new URL(resource); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/\.$/, '');
  let id, segment;
  if (WATCH_HOSTS.has(host) && url.pathname === '/watch') id = url.searchParams.get('v');
  else if (host === 'youtu.be') segment = url.pathname.slice(1);
  else if (includeShorts && WATCH_HOSTS.has(host) && url.pathname.startsWith('/shorts/')) segment = url.pathname.slice(8);
  if (segment) {
    try { id = decodeURIComponent(segment.replace(/\/$/, '')); } catch { return null; }
  }
  if (!id || !VIDEO_ID.test(id)) return null;

  const time = url.searchParams.get('t') ?? new URLSearchParams(url.hash.slice(1)).get('t') ?? '';
  const units = time.match(/^(?=\d)(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  const start = /^\d+$/.test(time)
    ? Number(time)
    : units && (Number(units[1] || 0) * 3600 + Number(units[2] || 0) * 60 + Number(units[3] || 0));
  return { id, ...(Number.isSafeInteger(start) && start >= 0 && { start }) };
}

export function lessonVideoResources(resources) {
  return Array.isArray(resources) ? resources.filter((url) => parseVideoResource(url)).slice(0, 8) : [];
}

/** #286: The planner can copy a listed resource, including the prompt's XML escaping. */
export function selectLessonVideo(selection, resources) {
  if (selection?.kind !== 'video' || typeof selection.url !== 'string') return null;
  const url = resources.includes(selection.url) ? selection.url : selection.url.replaceAll('&amp;', '&');
  if (!resources.includes(url)) return null;
  const video = parseVideoResource(url);
  if (!video) return null;
  const caption = typeof selection.caption === 'string' ? selection.caption.trim().slice(0, 200) : '';
  return { url, visual: { kind: 'video', ...video, caption } };
}

/** #286: Cache the availability of the video, shared by all timestamped forms of its URL. */
export function createVideoCheck(fetchVideo = (...args) => fetch(...args)) {
  const cache = new Map();
  return async (id) => {
    const now = Date.now();
    const entry = cache.get(id);
    if (entry?.expires > now) return entry.result;
    cache.delete(id);
    if (cache.size >= 2048) cache.delete(cache.keys().next().value);
    const result = checkVideo(id, fetchVideo);
    const pending = { result, expires: now + 24 * 60 * 60 * 1000 };
    cache.set(id, pending);
    const available = await result;
    // A provider outage is unconfirmed and should be retried on another lesson.
    if (available === null && cache.get(id) === pending) cache.delete(id);
    return available;
  };
}

async function checkVideo(id, fetchVideo) {
  // The only upstream destination is the fixed oEmbed endpoint. It sees a video ID,
  // without the student's query, the resource's tracking parameters, or its start time.
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('url', `https://www.youtube.com/watch?v=${id}`);
  url.searchParams.set('format', 'json');
  try {
    const response = await fetchVideo(url, { redirect: 'error', signal: AbortSignal.timeout(2500) });
    await response.body?.cancel();
    if (response.ok) return true;
    if ([401, 403, 404, 410].includes(response.status)) return false;
  } catch { /* A timeout or upstream failure leaves availability unknown. */ }
  return null;
}

export const videoIsAvailable = createVideoCheck();
