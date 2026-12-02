import { it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// #131: the public catalog lists only slugs in this manifest, so it must match the tracked curricula.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(fs.readFileSync(new URL('../lib/core/shipped-domains.json', import.meta.url), 'utf8'));
const slugs = Array.isArray(manifest) ? manifest : manifest.slugs || Object.keys(manifest);

it('lists exactly the tracked shipped curricula', () => {
  const tracked = execFileSync('git', ['-C', ROOT, 'ls-files', 'skills/tutor/domains/*/curriculum.json'], { encoding: 'utf8' })
    .split('\n').filter(Boolean).map((file) => file.split('/')[3]);
  expect([...new Set(slugs)].sort()).toEqual([...new Set(tracked)].sort());
});
