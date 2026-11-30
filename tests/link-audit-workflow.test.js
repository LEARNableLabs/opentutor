import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

// #293 step 2: the scheduled audit proposes removals in a pull request. These are text checks, with
// comments stripped, because the repo has no YAML dependency.
const file = new URL('../.github/workflows/link-audit.yml', import.meta.url);
const workflow = () => fs.readFileSync(file, 'utf8').replace(/^\s*#.*\n/gm, '').replace(/\s+#.*$/gm, '');
const block = (text, key) => text.match(new RegExp(`^${key}:\\n((?:[ \\t]+.*\\n|\\n)+)`, 'm'))?.[1].trim().split('\n').map((l) => l.trim());

describe('link audit workflow', () => {
  it('runs weekly and on demand', () => {
    expect(workflow()).toMatch(/schedule:\n\s+- cron: '\d{1,2} \d{1,2} \* \* [0-6]'/);
    expect(workflow()).toMatch(/^\s+workflow_dispatch:/m);
  });

  it('checks with a saved cache, then applies, with the audit script alone', () => {
    const text = workflow();
    const check = text.indexOf('run: node scripts/verify-links.js check\n');
    const apply = text.indexOf('run: node scripts/verify-links.js apply\n');
    expect(check).toBeGreaterThan(-1);
    expect(apply).toBeGreaterThan(check);
    expect(text.match(/LINK_CACHE: \$\{\{ runner\.temp \}\}\/link-cache\.json/g)).toHaveLength(2);
    expect(text).toContain('uses: actions/cache/restore@');
    // Saved even when the check runs out of time, so a rerun resumes.
    expect(text).toMatch(/if: always\(\)\n\s+uses: actions\/cache\/save@/);
    // Nothing else in the job writes to the domains.
    expect(text.match(/\b(sed|perl|rm|mv|cp|tee|npm|npx)\b/g)).toBeNull();
  });

  it('never pushes to main: changes go to a separate branch and a pull request', () => {
    const text = workflow();
    expect(text).not.toMatch(/git\s+(push|commit|merge)|gh\s+(pr\s+merge|api)|auto-?merge/i);
    expect(text).toMatch(/uses: peter-evans\/create-pull-request@[0-9a-f]{40}\n/);
    expect(text).toMatch(/^\s+base: main$/m);
    expect(text).toMatch(/^\s+branch: automated\/link-audit$/m);
    expect(text).toMatch(/^\s+add-paths: skills\/tutor\/domains$/m);
    expect(text).toMatch(/^\s+body-path: \$\{\{ runner\.temp \}\}\/link-report\.md$/m);
    expect(text).toMatch(/LINK_REPORT: \$\{\{ runner\.temp \}\}\/link-report\.md/);
  });

  // With no removals left (a dead link recovered), the action deletes its branch, which closes the
  // stale pull request. A condition on the step would leave that proposal open to merge.
  it('reconciles the pull request even when nothing is left to remove', () => {
    const step = workflow().split(/^ {6}- /m).find((s) => s.includes('uses: peter-evans/create-pull-request@'));
    expect(step).not.toMatch(/^\s*if:/m);
    expect(step).toMatch(/^\s+delete-branch: true$/m);
  });

  it('holds only the permissions it needs, is bounded, and cancels an older run', () => {
    const text = workflow();
    expect(block(text, 'permissions')).toEqual(['contents: write', 'pull-requests: write']);
    expect(text.match(/permissions:/g)).toHaveLength(1);
    expect(text).not.toContain('secrets.');
    expect(text).toMatch(/^ {4}timeout-minutes: \d+$/m);
    expect(block(text, 'concurrency')).toContain('cancel-in-progress: true');
  });

  it('pins every action to a commit', () => {
    const uses = [...workflow().matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });
});
