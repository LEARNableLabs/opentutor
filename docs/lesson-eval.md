# Lesson eval

Measures whether lessons teach well (#297). Each lesson in
`scripts/eval-lessons/lesson-set.json` (30 shipped lessons) is taught through the real
`lessonTurn` to four simulated students, and a judge scores every transcript. It is a
report, not a pass/fail gate.

```bash
npm run eval:lessons -- --dry-run                       # the cost bound only
npm run eval:lessons -- --stub                          # offline, checks the harness
npm run eval:lessons                                    # real models: costs money
npm run eval:lessons -- --base origin/main              # plus the difference from a base ref
npm run eval:lessons -- --lessons game-theory --personas confused
```

Models come from `OPENTUTOR_LLM` or your API key, as for lessons (with neither, the Claude
CLI). The planner and the judge use the strong model; the tutor and the students the cheap
one. A `.env` file is not read: export the variables.

## What is covered

- **Starting points:** a first lesson, a mid-course lesson that opens on a retrieval check
  (a REVISIT directive), and a BLOCK review.
- **Lesson types:** all six reach the planner. The web delivers them all the same way until
  #289, and has no quick or deep mode until #291.
- **Students:** `strong`, `confused` (holds the first misconception the lesson plan names,
  or the lesson set's when the plan names none), `minimal`, `off-track`. A BLOCK review
  plans nothing, so its lesson set misconception is about the blocked concept
  (`priorConcept`), not the lesson it holds back.

## Scores

1 to 5, each with a one-line reason: `diagnose`, `misconception` (confused student only),
`production`, `accuracy`, `links`, `length`, `ending`. The judge reads
`references/teaching-method.md` from the working tree for both sides of a comparison.
`links` is computed in code and only when a lesson has links: the share that are a lesson
resource, Wikipedia or a YouTube search with a believable shape. It does not fetch them.

## Output

`eval/runs/<time>/` (gitignored; `--out` overrides):

- `report.md`: per-dimension means overall and per student, the difference from the base,
  the five worst transcripts, failed runs, and the calls and tokens used.
- `scores.json`: the same numbers, with every transcript and reason.
- `head/<lesson>--<student>.md` (and `base/…`): one readable transcript each.

The command exits 1 if any run produced no score; low scores never fail it. The difference
counts only lesson runs that both sides scored.

## Comparing with a base

`--base <ref>` unpacks that ref's `api/`, `lib/`, `skills/tutor/` and workspace templates
into a temporary directory and runs it with the current harness, students and judge. It
uses the current `node_modules` and doubles the cost. Models are not deterministic, so a
small difference can be noise: read the transcripts.

## Cost

Printed before the first call: lessons × students × at most 6 turns × trees, as a count of
model calls and output tokens. The harness fails a lesson run that would exceed its share.
Retries inside a backend's own SDK are not counted, and input tokens are only reported
afterwards.

## Not done yet

- Running on pull requests (the CI workflow).
- The same students against an agent following `SKILL.md`.
