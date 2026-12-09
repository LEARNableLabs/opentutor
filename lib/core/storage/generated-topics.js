import { RequestError } from '../errors.js';

// Published content and its resumable build share one versioned row. Publishing
// with compare-and-set fences out a worker whose lease expired or student was removed.
export const GENERATED_PREFIX = 'generated_topic:';
export const isTopicSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(slug);
export function generatedTopicKey(slug) {
  if (!isTopicSlug(slug)) throw new RequestError('Invalid topic slug');
  return GENERATED_PREFIX + slug;
}
export function decodeTopic(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}
