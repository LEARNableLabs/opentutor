# Contributing to OpenTutor

Thanks for helping. The repo guide is [CLAUDE.md](CLAUDE.md) (structure, state, conventions) and
[AGENTS.md](AGENTS.md) (the review rules that are easiest to skip). Read both before a change that
touches more than a typo. This file is the short path through them.

## Set up

You need Node 22.9 or later.

```bash
git clone https://github.com/LEARNableLabs/opentutor
cd opentutor && npm ci
cp .env.example .env     # set OPENTUTOR_LLM and your provider's key
npm run web              # http://localhost:3000/learn.html
```

`npm run web` loads `.env` when it exists; variables already exported in your shell win.
Without a model key, `OPENTUTOR_LLM=cli` uses Claude Code and `ollama` uses a local model.
The tests need no key and make no network calls to a model.

## Issue first, then a pull request

Every non-trivial change gets an issue and a PR: features, refactors and doc overhauls as well as
bugs. The issue says what is wrong and why it matters; the PR says what was done about it.

- Open the issue first when you find the problem first. If the fix comes out of other work, open
  the issue anyway and reference it.
- Put `Closes #N` on its own line, one per issue. `Closes #1, #2` closes only the first.
- Don't branch off an unmerged branch unless the stacking is deliberate; the second PR's diff
  would carry the first one's commits.

## Review

Two reviewers see every pull request:

1. **CodeRabbit** reviews each non-draft PR automatically (`.coderabbit.yaml`). It applies the
   `## Code Review Rules` in [AGENTS.md](AGENTS.md), which are blocking.
2. **Codex** reviews when a comment on the PR says `@codex review`. Its automatic reviews are off,
   so ask on every PR.

Verify each finding against the code, then fix it or answer it in its thread. Merge only after
both have reviewed and neither has an open finding.

## Tests and lint

```bash
npm run lint         # eslint over lib/, scripts/, api/
npm test             # the fast, offline suite
npm run test:heavy   # browser, git, `npm pack` and subprocess-isolation tests
npm run test:all     # both in one run
```

CI runs lint, `npm test` and `npm run test:heavy`. Browser tests skip when no Chromium is
found; set `OPENTUTOR_CHROMIUM` or `CHROME_PATH` (either one works for every browser test) to point at one. A new test that needs a browser,
git, `npm pack` or a child process belongs in `heavyTests` in `vitest.shared.js`.

Before merging, check that the PR's CI is green. After each merge, check the CI
run for that commit on `main`. If it fails, pause further merges until CI is green (#491).

A regression test should fail without your fix. **Passing tests are not enough for a server,
a route or the web UI**: start it (`OPENTUTOR_PORT=<free port> OPENTUTOR_DATA_DIR=<temp dir> node scripts/web/server.js`),
curl it, and include the error paths. A change that passed hundreds of tests once took the whole
server down on a duplicate request (#80). For anything touching a trust boundary, a migration,
money, or state more than one person can reach, reproduce each review finding against a running
server before acting on it.

## Domain content

`skills/tutor/domains/` is shipped, read-only content.

- Domain data is generated, not hand-written. To change what gets generated, edit
  `skills/tutor/templates/domain-template.md`.
- Never write runtime state there. Lesson completion, `learning.md` and the like go through
  `lib/core/progress.js` and the store.
- Pedagogy lives in `skills/tutor/references/`; domain knowledge lives in `domains/`. Don't mix them.
- Keep `SKILL.md` and `workspace/` platform-agnostic; platform-specific overrides go in that
  platform's folder.
- Cite sources by the rules in `references/source-verification.md`. Resource links are checked
  by `scripts/check-resource-links.js` and `scripts/verify-links.js`.
- CodeRabbit skips `skills/tutor/domains/**`, so check content changes yourself with
  `npm test` and `npm run test:heavy`.
