import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readCurriculumContent } from '../progress.js';
import { courseDiscovery, readCourseConceptMap } from '../course-discovery.js';

// #131: The manifest comes from tracked curricula, since bot builds can live
// beside shipped content and old builds need not carry any marker.
const require = createRequire(import.meta.url);
const shippedSlugs = new Set(require('../shipped-domains.json'));

// The public catalog and course suggestions (#213) both read shipped content only.
export function* shippedCurricula(root = process.cwd()) {
  const dir = path.join(root, 'skills/tutor/domains');
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !shippedSlugs.has(entry.name)) continue;
    const curriculum = readCurriculumContent(dir, entry.name);
    if (Array.isArray(curriculum?.lessons) && curriculum.lessons.length) yield [entry.name, curriculum];
  }
}

export function publicCatalog(root = process.cwd()) {
  const dir = path.join(root, 'skills/tutor/domains');
  return Array.from(shippedCurricula(root), ([slug, c]) => ({
    slug,
    topic: c.topic || slug.replace(/-/g, ' '),
    total: c.lessons.length,
    // How hard the topic is and what to know first (#251), not who it was written for.
    level: c.level ?? null,
    prerequisites: Array.isArray(c.prerequisites) ? c.prerequisites : [],
    ...courseDiscovery(slug, c, readCourseConceptMap(dir, slug)),
    preview: c.lessons.slice(0, 3).map((l) => l.title),
  })).sort((a, b) => a.topic.localeCompare(b.topic));
}
