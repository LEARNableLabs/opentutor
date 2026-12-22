// Short encyclopedia excerpts that ground a lesson's facts. Tutors recalled names, dates and origin
// stories from memory and got some wrong ("named after a San Francisco bakery"); with excerpts in the
// prompt, a specific claim either comes from them or is left out.

const API = 'https://en.wikipedia.org/w/api.php';
const ARTICLE = /^https:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/;
const PER_EXCERPT = 1_200;
const MAX_EXCERPTS = 3;
const TIMEOUT_MS = 2_500;
// Wikipedia limits bursts of anonymous requests, and a lesson's excerpts rarely change: each is
// fetched once per process for a day.
const CACHE_MS = 24 * 60 * 60 * 1000;
const CACHE_SIZE = 500;
const cache = new Map();
export const clearReferenceCache = () => cache.clear();

export const referencesEnabled = () => !/^(?:0|off|false|no)$/i.test(process.env.OPENTUTOR_REFERENCES ?? '');

async function query(params, signal) {
  const url = `${API}?${new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1',
    prop: 'extracts', exintro: '1', explaintext: '1', exchars: String(PER_EXCERPT), ...params,
  })}`;
  const response = await fetch(url, { signal, redirect: 'error', headers: { 'User-Agent': 'OpenTutor lesson references (https://github.com/LEARNableLabs/opentutor)' } });
  if (!response.ok) return [];
  const pages = (await response.json())?.query?.pages;
  return (Array.isArray(pages) ? pages : [])
    .filter((page) => !page.missing && typeof page.extract === 'string' && page.extract.trim().length > 80)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

// The course name's telling words: "Sourdough Science" is about sourdough, not science in general.
const GENERIC = new Set(['science', 'sciences', 'theory', 'introduction', 'basics', 'fundamentals', 'principles', 'essentials', 'advanced', 'beginners', 'course', 'guide', 'history', 'practice', 'applied', 'modern']);
function subjectWords(topic) {
  const words = String(topic ?? '').toLowerCase().match(/\p{L}{4,}/gu)?.filter((w) => !GENERIC.has(w)) ?? [];
  return words.length ? new RegExp(`\\b(?:${words.map((w) => w.slice(0, Math.max(4, w.length - 2))).join('|')})`, 'iu') : null;
}

const articleOf = (url) => {
  const match = String(url ?? '').match(ARTICLE);
  try { return match && decodeURIComponent(match[1]).replaceAll('_', ' '); } catch { return null; }
};

/**
 * Up to three plain-text article introductions for the lesson: its own Wikipedia resources first,
 * then, for each concept, the best search match on the course's subject not already taken. Markdown text, or '' when nothing arrives in time.
 * Never throws: a lesson without references is the lesson as it was.
 */
export async function lessonReferences(lesson, resources = [], { topic = '' } = {}) {
  if (!referencesEnabled()) return '';
  const key = JSON.stringify([topic, lesson?.title, lesson?.concepts, resources]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text;
  // "Sourdough Science — Microbiology of Wild Fermentation": the subtitle's words would let winemaking in.
  const subject = String(topic ?? '').split(/\s+[—–:-]\s+|:\s/)[0].trim();
  const text = await fetchReferences(lesson, resources, subject);
  if (text) {
    cache.delete(key);
    cache.set(key, { text, at: Date.now() });
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  }
  return text;
}

async function fetchReferences(lesson, resources, topic) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const titles = [...new Set(resources.map(articleOf).filter(Boolean))].slice(0, MAX_EXCERPTS);
  const concepts = (Array.isArray(lesson?.concepts) ? lesson.concepts : [])
    .filter((c) => typeof c === 'string' && c.trim()).slice(0, MAX_EXCERPTS);
  if (!concepts.length && lesson?.title) concepts.push(lesson.title);
  const search = (text) => query({ generator: 'search', gsrsearch: text, gsrlimit: '3' }, signal);
  const subject = subjectWords(topic);
  // An article is on the subject when its title or introduction names it.
  const onSubject = (page) => !subject || subject.test(`${page.title} ${page.extract}`);
  // The concept on its own finds the best article ("W. D. Ross"); when none of it is about the course's
  // subject ("wild fermentation" finds winemaking), the course's name steers a second search.
  const searches = concepts.map(async (concept) => {
    const plain = (await search(concept)).filter(onSubject);
    return plain.length || !topic ? plain : (await search(`${concept} ${topic}`)).filter(onSubject);
  });
  const byTitle = titles.length ? query({ titles: titles.join('|') }, signal) : Promise.resolve([]);
  const settled = await Promise.allSettled([byTitle, ...searches]);
  const seen = new Set();
  const excerpts = [];
  const add = (page) => {
    seen.add(page.title);
    const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(' ', '_'))}`;
    excerpts.push(`### ${page.title}\n${url}\n\n${page.extract.trim().slice(0, PER_EXCERPT)}`);
  };
  const [listed, ...found] = settled.map((result) => (result.status === 'fulfilled' ? result.value : []));
  listed.forEach(add);
  for (const pages of found) {
    const page = pages.find((candidate) => !seen.has(candidate.title));
    if (page) add(page);
  }
  return excerpts.slice(0, MAX_EXCERPTS).join('\n\n');
}
