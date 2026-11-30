#!/usr/bin/env node
/**
 * Report unavailable YouTube videos in shipped lessons per domain (#286).
 * Usage: node scripts/audit-videos.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createVideoCheck, parseVideoResource } from '../lib/core/lesson-video.js';

export async function auditVideos(domainsDir, { fetch, report = console.log } = {}) {
  const checkVideo = createVideoCheck(fetch);
  for (const slug of fs.readdirSync(domainsDir).sort()) {
    const file = path.join(domainsDir, slug, 'curriculum.json');
    if (!fs.existsSync(file)) continue;
    const { lessons } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const resources = new Set((lessons || []).flatMap(({ resources }) => Array.isArray(resources) ? resources : []));
    const issues = [];
    for (const url of resources) {
      const video = parseVideoResource(url, { includeShorts: true });
      if (!video) continue;
      const available = await checkVideo(video.id);
      if (available !== true) issues.push(`  ${available === false ? 'dead' : 'unchecked'}: ${url}`);
    }
    if (issues.length) report(`${slug}:\n${issues.join('\n')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await auditVideos(fileURLToPath(new URL('../skills/tutor/domains/', import.meta.url)));
}
