import { createHash } from 'node:crypto';

const asciiSlug = (text, limit = 80) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '').slice(0, limit).replace(/-$/, '');
const identity = (topic) => topic.trim().toLowerCase().normalize('NFC');
const shortHash = (topic) => createHash('sha1').update(identity(topic)).digest('hex').slice(0, 8);

export const sameTopicName = (a, b) => typeof a === 'string' && typeof b === 'string' && identity(a) === identity(b);
export const mainTopicTitle = (title) => title.split(/\s+[—–-]\s+/)[0];

export function matchesTopicName(title, name, slug) {
  // #319: preserve old requests such as game-theory for the title Game Theory.
  return sameTopicName(title, name)
    || (sameTopicName(name, slug) && sameTopicName(title, slug.replaceAll('-', ' ')));
}

export function topicSlug(topic) {
  if (!/[\p{L}\p{N}]/u.test(topic)) return '';
  // #319: keep the original spelling of working keys, including caf-culture.
  return asciiSlug(topic) || `t-${shortHash(topic)}`;
}

export function topicSlugCandidates(topic, first = topicSlug(topic)) {
  if (!first) return [];
  const readable = asciiSlug(topic.replace(/\+/g, ' plus ').replace(/#/g, ' sharp ')) || first;
  return [...new Set([first, readable, `${asciiSlug(readable, 71)}-${shortHash(topic)}`])];
}
