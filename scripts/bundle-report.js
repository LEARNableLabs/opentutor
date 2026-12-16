import { globSync, lstatSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { nodeFileTrace } from '@vercel/nft';

const configPath = process.argv[2] ?? 'vercel.json';
const { functions = {} } = JSON.parse(readFileSync(configPath, 'utf8'));
const entrypoints = globSync('api/**/*.js')
  .filter((file) => !file.split('/').some((part) => part.startsWith('_')))
  .sort();
const rows = {};
const traceWarnings = new Set();
const caches = new Map();

for (const entrypoint of entrypoints) {
  // Vercel uses the first matching function rule and adds explicit includes
  // independently of the tracer's ignore list (#217).
  const [, rule = {}] = Object.entries(functions).find(([pattern]) => matchesGlob(entrypoint, pattern)) ?? [];
  const { excludeFiles, includeFiles } = rule;
  // NFT's cached asset discovery depends on the ignore pattern.
  if (!caches.has(excludeFiles)) caches.set(excludeFiles, {});
  const { fileList, warnings } = await nodeFileTrace([entrypoint], {
    mixedModules: true,
    moduleSyncCatchall: true,
    ignore: excludeFiles,
    cache: caches.get(excludeFiles),
  });
  if (includeFiles) {
    for (const file of globSync(includeFiles)) fileList.add(file);
  }
  for (const warning of warnings) traceWarnings.add(warning.message);

  const sizes = { files: 0, bytes: 0, 'SQLite bytes': 0, 'course bytes': 0, 'other bytes': 0 };
  for (const file of fileList) {
    const stat = lstatSync(file);
    if (stat.isDirectory()) continue;
    sizes.files++;
    sizes.bytes += stat.size;
    if (file.startsWith('node_modules/better-sqlite3/')) sizes['SQLite bytes'] += stat.size;
    else if (file.startsWith('skills/tutor/domains/')) sizes['course bytes'] += stat.size;
    else sizes['other bytes'] += stat.size;
  }
  rows[entrypoint] = sizes;
}

console.log(`Local uncompressed trace for ${configPath}`);
console.table(rows);
for (const warning of traceWarnings) console.warn(warning);
