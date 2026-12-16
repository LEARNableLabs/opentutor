import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

it('deploys no Telegram webhook while retaining the standalone bot', () => {
  expect(fs.existsSync('api/telegram.js')).toBe(false);
  expect(fs.existsSync('scripts/register-webhook.js')).toBe(false);
  expect(fs.existsSync('platforms/messaging/index.js')).toBe(true);
  expect(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts.bot).toBe('node platforms/messaging/index.js');
});

// Every api/**/*.js file with no underscore-prefixed path segment becomes one
// Vercel Serverless Function. The Hobby plan allows at most 12 per deployment.
function countFunctionFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((count, entry) => {
    if (entry.name.startsWith('_')) return count;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return count + countFunctionFiles(full);
    return entry.name.endsWith('.js') ? count + 1 : count;
  }, 0);
}

it('stays within the Hobby plan\'s 12-function limit', () => {
  expect(countFunctionFiles('api')).toBeLessThanOrEqual(12);
});

it.each([
  ['/api/demo', '/api/catalog?via=demo'],
  ['/api/parent', '/api/account?via=parent'],
])('serves %s from an existing function, with the rewrite ahead of the generic one', (source, destination) => {
  const { rewrites } = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  const specific = rewrites.findIndex((r) => r.source === source);
  expect(rewrites[specific]?.destination).toBe(destination);
  expect(specific).toBeLessThan(rewrites.findIndex((r) => r.source === '/api/:path*'));
});

// #217: the first matching Vercel rule must exclude the native SQLite package
// without losing files read by a Supabase-backed route.
const functionRules = JSON.parse(fs.readFileSync('vercel.json', 'utf8')).functions;
const deployedFunctions = fs.globSync('api/**/*.js').filter((file) => !file.split('/').some((part) => part.startsWith('_')));
const settingsFor = (file) => Object.entries(functionRules).find(([pattern]) => path.matchesGlob(file, pattern))?.[1];
const curriculumRoutes = new Set([
  'api/account.js', 'api/add-topic.js', 'api/admin/students.js', 'api/catalog.js', 'api/chat.js',
  'api/lesson.js', 'api/onboard.js', 'api/progress.js', 'api/topics.js', 'api/user.js',
]);

it.each(deployedFunctions)('%s excludes SQLite and keeps only the shipped domain files it reads (#217)', (file) => {
  const { excludeFiles, includeFiles } = settingsFor(file);
  expect.soft(excludeFiles).toBe('{node_modules/better-sqlite3/**,skills/tutor/domains/**}');

  const required = curriculumRoutes.has(file) ? fs.globSync('skills/tutor/domains/*/curriculum.json') : [];
  if (file === 'api/lesson.js') {
    required.push(...fs.globSync('skills/tutor/domains/*/{teacher,teaching-notes,concept-map,resources}.md'));
  }
  if (['api/catalog.js', 'api/topics.js'].includes(file)) {
    required.push(...fs.globSync('skills/tutor/domains/*/concept-map.md'));
  }
  const included = includeFiles ? fs.globSync(includeFiles) : [];
  expect(included.filter((name) => name.startsWith('skills/tutor/domains/')).sort()).toEqual(required.sort());
});
