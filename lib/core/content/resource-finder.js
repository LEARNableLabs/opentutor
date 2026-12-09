/**
 * Find real things to watch and read for each lesson, so the lessons are interesting (#334).
 *
 * Search the web when the adapter supports it, and check the returned links for known-dead URLs.
 */

import { check } from '../link-check.js';
import { parseFirstJson } from '../json.js';

const SEARCH_OPTIONS = new Map([
  ['claude-cli', { tools: 'WebSearch,WebFetch' }],
  ['claude-sdk', { webSearch: true }],
]);
const MAX_PER_LESSON = 5;
// A search over six lessons took 2 to 4 minutes; the adapter's default 120 s cut four of five batches off.
const SEARCH_TIMEOUT_MS = 600_000;

function prompt(topic, level, lessons, webSearch) {
  const source = webSearch ? 'Use web search.' : 'Web search is unavailable. Suggest resources from your existing knowledge.';
  const urlRule = webSearch ? 'Use only URLs you saw in search results.' : 'Include only URLs you are confident are accurate. Return fewer resources if needed.';
  return `You are finding resources for a ${level} course on "${topic}". ${source} For EACH lesson below, find 2 to 4 resources the student will actually enjoy:
- at least one YouTube video where one exists: a clear, engaging explainer, ideally under 15 minutes, from a channel known for it. A YouTube Short only when it teaches the lesson's point on its own.
- an article, a documentary or interview, an interactive, or a paper where it fits. Prefer open access and primary sources. A paper only if a beginner can get something from it.
- skip course landing pages and paywalled pages. ${urlRule}
For each, say in one sentence why it is interesting: the hook, not a summary.

Lessons:
${lessons.map((l) => `${l.lesson}. ${l.title} (concepts: ${(l.concepts || []).join(', ')})`).join('\n')}

Return only JSON: {"lessons":[{"lesson":1,"resources":[{"url":"https://…","type":"video|short|article|paper|interactive","title":"…","why":"…"}]}]}`;
}

/**
 * Find resources lesson by lesson, `batch` lessons a call, and drop links confirmed dead.
 * Returns [{ lesson, resources: [{ url, type, title, why }] }]. A batch that fails to parse yields nothing
 * for its lessons and is reported, never guessed.
 */
export async function findResources({ adapter, topic, level, lessons, batch = 6, isReal = async (url) => (await check(url)).status !== 'dead', onNote = () => {} }) {
  // Search options must match the backend that executes the strong call (#543).
  const backend = adapter.forTier?.('strong')?.name ?? adapter.name;
  const searchOptions = SEARCH_OPTIONS.get(backend);
  if (!searchOptions && lessons.length) onNote('resources-without-web-search', { adapter: backend });
  const found = [];
  for (let i = 0; i < lessons.length; i += batch) {
    const group = lessons.slice(i, i + batch);
    let data = null;
    try {
      const res = await adapter.generate(prompt(topic, level, group, Boolean(searchOptions)), [{ role: 'user', content: `Find the resources for lessons ${group[0].lesson} to ${group.at(-1).lesson}.` }], { model: 'strong', ...searchOptions, outputMode: 'json', timeout: SEARCH_TIMEOUT_MS });
      data = parseFirstJson(res.text);
      if (!Array.isArray(data?.lessons)) onNote('resource-search-failed', { lessons: group.map((l) => l.lesson), error: 'no lessons in the reply' });
    } catch (err) {
      onNote('resource-search-failed', { lessons: group.map((l) => l.lesson), error: err.message });
    }
    const asked = new Set(group.map((l) => l.lesson));
    const seenLessons = new Set();
    for (const entry of Array.isArray(data?.lessons) ? data.lessons : []) {
      // Only the lessons this call was about, with a list of resources: a stray number must not add to another lesson.
      if (!entry || !asked.has(entry.lesson) || seenLessons.has(entry.lesson) || !Array.isArray(entry.resources)) continue;
      seenLessons.add(entry.lesson);
      const resources = [];
      const checked = new Set();
      for (const r of entry.resources) {
        if (checked.size >= 6) break;
        // URL parsing can silently discard control characters that would break the Markdown destination.
        if (typeof r?.url !== 'string' || !/^https:\/\//.test(r.url) || /[\s\p{Cc}]/u.test(r.url) || checked.has(r.url)) continue;
        try { new URL(r.url); } catch { continue; }
        checked.add(r.url);
        if (await isReal(r.url)) resources.push({ url: r.url, type: r.type, title: r.title, why: r.why });
        else onNote('resource-dropped', { lesson: entry.lesson, url: r.url });
      }
      found.push({ lesson: entry.lesson, resources });
    }
  }
  return found;
}

/** Found URLs first, then existing resources except those already verified dead. */
export function withResources(curriculum, found, { deadUrls = new Set() } = {}) {
  const byLesson = new Map(found.map((f) => [f.lesson, f.resources.map((r) => r.url)]));
  return {
    ...curriculum,
    lessons: curriculum.lessons.map((l) => ({
      ...l,
      resources: [...new Set([...(byLesson.get(l.lesson) || []), ...(l.resources || []).filter((url) => !deadUrls.has(url))])].slice(0, MAX_PER_LESSON),
    })),
  };
}

const ICON = { video: '▶', short: '▶', article: '📄', paper: '📑', interactive: '🕹' };

// Metadata is prose, never another link destination. Strip embedded links/URLs
// and escape markup so the rendered row contains only its checked resource URL.
function resourceText(value) {
  return String(value ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<>\]]+/gi, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\\`*_{}[\]()#+.!|~<>]/g, '\\$&')
    .trim();
}

/** A markdown section for resources.md: what to watch and read, lesson by lesson, and why. */
export function resourcesSection(found, lessons) {
  const title = new Map(lessons.map((l) => [l.lesson, l.title]));
  const lines = found.filter((f) => f.resources.length).flatMap((f) => [
    `### Lesson ${f.lesson}: ${resourceText(title.get(f.lesson))}`,
    // A ")" in a URL would end the link early.
    ...f.resources.map((r) => `- ${ICON[r.type] || '•'} [${resourceText(r.title) || 'Resource'}](${r.url.replaceAll('(', '%28').replaceAll(')', '%29')}) — ${resourceText(r.why)}`),
    '',
  ]);
  return lines.length ? `\n## Lesson by lesson\n\nEvery link was checked.\n\n${lines.join('\n')}` : '';
}
