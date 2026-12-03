import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { tmpRoot } from './helpers/tmp.js';
import { ROOT, readLessonSet, costBound, formatBound } from '../scripts/eval-lessons/run.js';
import { PERSONAS } from '../scripts/eval-lessons/personas.js';

// #297: pull requests that change how lessons are taught get the eval's difference from the base as
// a comment. These are text checks, with comments stripped, because the repo has no YAML dependency;
// the two shell steps that decide about money and comments are also run, against stand-in tools.
const file = new URL('../.github/workflows/lesson-eval.yml', import.meta.url);
const workflow = () => fs.readFileSync(file, 'utf8').replace(/^\s*#.*\n/gm, '').replace(/\s+#.*$/gm, '');
const job = (name) => workflow().split(/^ {2}(?=[a-z-]+:\n)/m).find((s) => s.startsWith(`${name}:\n`));
const steps = (name) => job(name).split(/^ {6}- /m).slice(1);

/** The shell of a step's `run: |` block. */
function script(step) {
  const lines = step.split(/^\s*run: \|\n/m)[1].split('\n');
  const indent = lines[0].match(/^ */)[0].length;
  const end = lines.findIndex((l) => l.trim() && !l.startsWith(' '.repeat(indent)));
  return lines.slice(0, end < 0 ? lines.length : end).map((l) => l.slice(indent)).join('\n');
}

/** Run a step's shell with `tool` replaced by one that logs its arguments. */
function shell(step, tool, env, body = '') {
  const dir = tmpRoot('ot-eval-sh-');
  const log = path.join(dir, 'calls');
  fs.writeFileSync(path.join(dir, tool), `#!/bin/sh\necho "$*" >> '${log}'\n${body}\n`, { mode: 0o755 });
  const output = path.join(dir, 'output');
  fs.writeFileSync(output, '');
  // As GitHub runs `shell: bash`.
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script(step)], {
    cwd: dir, encoding: 'utf-8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: output, ...env },
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf-8').trim().split('\n') : [];
  return { ...result, calls, output: fs.readFileSync(output, 'utf-8') };
}

describe('lesson eval workflow (#297)', () => {
  it('runs on pull requests that touch the prompts, the lesson turn or the references', () => {
    const on = workflow().match(/^on:\n((?:[ \t]+.*\n|\n)+)/m)[1].trim().split('\n').map((l) => l.trim());
    expect(on).toEqual(['pull_request:', 'paths:', '- lib/core/prompts.js', '- lib/core/lesson-turn.js', "- 'skills/tutor/references/**'"]);
    // pull_request_target would hand the secrets and a write token to a fork's code.
    expect(workflow()).not.toContain('pull_request_target');
  });

  it('gives the write permission only to a job that runs none of the pull request\'s code', () => {
    const text = workflow();
    expect(text).toMatch(/^permissions:\n {2}contents: read\n(?! )/m);
    expect(job('eval')).not.toContain('permissions:');
    expect(job('comment')).toMatch(/^ {4}permissions:\n {6}pull-requests: write\n(?! {6})/m);
    expect(text.match(/permissions:/g)).toHaveLength(2);
    expect(text.match(/: write\b/g)).toHaveLength(1);
    expect(job('comment')).not.toMatch(/actions\/checkout|\b(npm|npx|node)\b|secrets\./);
    expect(steps('eval')[0]).toMatch(/^\s+persist-credentials: false$/m);
    // A fork's token cannot comment; its report is in the run summary.
    expect(job('comment')).toMatch(/^ {4}if: github\.event\.pull_request\.head\.repo\.full_name == github\.repository$/m);
    expect(job('comment')).toMatch(/^ {4}needs: eval$/m);
    expect(job('eval')).toContain('GITHUB_STEP_SUMMARY');
  });

  it('is bounded and cancels the run for an older push', () => {
    for (const name of ['eval', 'comment']) expect(job(name)).toMatch(/^ {4}timeout-minutes: \d+$/m);
    // The eval step stops first, which leaves time to report and keep the transcripts.
    const limit = (text, indent) => Number(text.match(new RegExp(`^ {${indent}}timeout-minutes: (\\d+)$`, 'm'))[1]);
    const evalStep = steps('eval').find((s) => /^\s*id: eval$/m.test(s));
    expect(limit(evalStep, 8)).toBeLessThan(limit(job('eval'), 4));
    expect(workflow()).toMatch(/^concurrency:\n {2}group: lesson-eval-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true$/m);
  });

  it('pins every action to a commit', () => {
    const uses = [...workflow().matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });

  it('hands the one secret to the eval step alone', () => {
    expect(workflow().match(/secrets\.\w+/g)).toEqual(['secrets.LESSON_EVAL_ANTHROPIC_API_KEY']);
    const holder = steps('eval').filter((s) => s.includes('secrets.'));
    expect(holder).toHaveLength(1);
    expect(holder[0]).toMatch(/^\s*id: eval$/m);
  });

  it('compares with the base the merge commit was built on, and keeps the transcripts', () => {
    expect(steps('eval')[0]).toMatch(/^\s+fetch-depth: 2$/m);
    const upload = steps('eval').find((s) => s.includes('actions/upload-artifact@'));
    expect(upload).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
    expect(upload).toMatch(/^\s+path: \$\{\{ runner\.temp \}\}\/lesson-eval$/m);
    // A failed or timed-out eval must not fail the check (a report, not a gate), but is still reported.
    expect(steps('eval').find((s) => /^\s*id: eval$/m.test(s))).toMatch(/^\s+continue-on-error: true$/m);
    expect(steps('eval').find((s) => s.includes('comment.js'))).toMatch(/if: \$\{\{ !cancelled\(\) && steps\.eval\.outcome != 'skipped' \}\}/);
  });

  describe('the eval step', () => {
    const run = (key) => shell(steps('eval').find((s) => /^\s*id: eval$/m.test(s)), 'npm', { ANTHROPIC_API_KEY: key, OUT: '/tmp/out' });

    it('makes no paid call without the secret', () => {
      const result = run(''); // what an unset secret expands to
      expect(result.status, result.stderr).toBe(0);
      expect(result.calls).toEqual(['run eval:lessons -- --base HEAD^1 --out /tmp/out --stub']);
      expect(result.output).toBe('mode=stub\n');
    });

    it('uses real models with the secret, and does not print it', () => {
      const result = run('sk-test-not-a-key');
      expect(result.status, result.stderr).toBe(0);
      expect(result.calls).toEqual(['run eval:lessons -- --base HEAD^1 --out /tmp/out']);
      expect(result.output).toBe('mode=real\n');
      expect(result.stdout + result.stderr).not.toContain('sk-test');
    });
  });

  describe('posting the comment', () => {
    const run = (existing, status = 0) => shell(steps('comment').at(-1), 'gh', { REPO: 'o/r', PR: '7' },
      `case "$*" in *--paginate*) printf '${existing}'; exit ${status};; esac`);

    it('creates one, then updates it on later pushes', () => {
      const first = run('');
      expect(first.status, first.stderr).toBe(0);
      expect(first.calls.at(-1)).toBe('api --method POST repos/o/r/issues/7/comments -F body=@lesson-eval/comment.md');
      const later = run('41\\n');
      expect(later.status, later.stderr).toBe(0);
      expect(later.calls.at(-1)).toBe('api --method PATCH repos/o/r/issues/comments/41 -F body=@lesson-eval/comment.md');
      // Only the workflow's own comment: anyone can type the marker.
      expect(later.calls[0]).toContain('github-actions[bot]');
    });

    it('does not post a second comment when the lookup fails', () => {
      const result = run('', 1);
      expect(result.status).not.toBe(0);
      expect(result.calls.join('\n')).not.toContain('--method');
    });
  });
});

describe('the pull request comment (#297)', () => {
  const comment = (out, mode) => {
    const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/eval-lessons/comment.js'), out], {
      encoding: 'utf-8', env: { ...process.env, MODE: mode, HEAD_SHA: 'abcdef0123456789', RUN_URL: 'https://github.com/o/r/actions/runs/1' },
    });
    expect(result.status, result.stderr).toBe(0);
    const text = fs.readFileSync(path.join(out, 'comment.md'), 'utf-8');
    expect(result.stdout).toBe(text);
    return text;
  };

  it('says a stub run called no model, and gives the diff and the cost bound', () => {
    const out = path.join(tmpRoot('ot-eval-comment-'), 'run');
    const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/eval-lessons/index.js'), '--stub', '--base', 'HEAD', '--lessons', 'game-theory', '--out', out], { encoding: 'utf-8', timeout: 60_000 });
    expect(run.status, run.stderr).toBe(0);
    const text = comment(out, 'stub');
    expect(text.startsWith('<!-- lesson-eval -->\n')).toBe(true);
    expect(text).toContain('**`--stub` mode: no model was called');
    expect(text).toContain('LESSON_EVAL_ANTHROPIC_API_KEY');
    expect(text).toContain('abcdef0');
    expect(text).toMatch(/Cost bound: 2 lessons × 5 personas × at most 6 turns × 2 tree\(s\)[\s\S]*at most \d+ output tokens/);
    expect(text).toContain('| dimension | base | head | diff | n |');
    for (const dimension of ['diagnose', 'misconception', 'production', 'accuracy', 'links', 'length', 'ending', 'hints', 'overall']) {
      expect(text).toContain(`| ${dimension} |`);
    }
    expect(text).toContain('(https://github.com/o/r/actions/runs/1)');
    expect(text).toContain('SKILL.md');
    expect(text).not.toMatch(/\]\(head\//); // a relative link leads nowhere in a comment
    expect(text.length).toBeLessThan(65_536);
  }, 60_000);

  it('counts failed runs without repeating a backend\'s error text', () => {
    const out = tmpRoot('ot-eval-comment-');
    const lesson = { id: 'game-theory-L1-first--strong', persona: 'strong', ended: false, error: '401 upstream says @someone' };
    fs.writeFileSync(path.join(out, 'scores.json'), JSON.stringify({
      notes: [], bound: costBound(readLessonSet().slice(0, 1), ['strong'], 2), usage: { calls: 1, input: 0, output: 0 },
      runs: { head: [lesson], base: [lesson] },
    }));
    const text = comment(out, 'real');
    expect(text).toContain('**2 lesson runs produced no score**');
    expect(text).toContain('- head/game-theory-L1-first--strong');
    expect(text).not.toContain('upstream says');
    expect(text).toContain('Real models');
    expect(text).not.toContain('no model was called');
  });

  it('still reports the bound when the eval wrote no report', () => {
    const out = path.join(tmpRoot('ot-eval-comment-'), 'never-created');
    const text = comment(out, 'real');
    expect(text).toContain('wrote no report');
    expect(text).toContain(formatBound(costBound(readLessonSet(), Object.keys(PERSONAS), 2)));
  });
});
