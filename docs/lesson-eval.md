# Lesson eval

Measures whether lessons teach well (#297). Each lesson in
`scripts/eval-lessons/lesson-set.json` (30 shipped lessons) is taught to five simulated
students, and a judge scores every transcript. The default uses the web's real
`lessonTurn`. Use `--tree skill` for the portable file-based tutor. Low scores are
reported without failing the command.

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

## Portable skill

```bash
npm run eval:lessons -- --tree skill --dry-run
npm run eval:lessons -- --tree skill --stub --base HEAD --lessons game-theory
npm run eval:lessons -- --tree skill --lessons game-theory --personas confused
```

Each lesson and student gets a temporary copy of `skills/` with the selected shipped
domain and a student workspace seeded from the profile and progress templates.
Earlier completions and REVISIT or BLOCK directives set the starting point. The tutor
loads `skills/tutor/SKILL.md` and its references, and the harness uses the lesson set's
misconception for both the confused student and the judge. The confused novice asks for
help in the conversation, using the same persona as the web run.

The default tutor is `claude -p` with an appended system prompt and file read and edit
tools. Real tutor runs require Linux with Bubblewrap (`bwrap`) and enabled namespaces.
The sandbox mounts system executables, libraries, DNS and TLS configuration, the
selected executable, and the skill copy read-only. The case workspace is writable
and survives across turns. Each turn gets a fresh home and temporary directory.
The harness removes the case after scoring and compares the checkout's Git status
before and after the run, excluding transcript output directories. Provide CLI
authentication through the environment with `ANTHROPIC_API_KEY` or
`CLAUDE_CODE_OAUTH_TOKEN`. Without either, the Claude command gets a private copy
of the host's login file for the turn. The eval redacts the supplied credential
values from replies and reports a fixed message for recognized login failures.
The simulated student and judge still use the configured OpenTutor adapter and
its cheap and strong model settings.

Set `OPENTUTOR_EVAL_SKILL_COMMAND` to a JSON array of an executable and arguments
to use another headless CLI or a wrapper. Use a standalone executable or a script
with a shebang for an available system interpreter. The harness Node binary is
available through `#!/usr/bin/env node`. The command runs in the case directory on
each turn and receives the conversation so far on stdin as a JSON
array of `{role, text}` objects with roles `student` and `tutor`. The case's `CLAUDE.md`
contains the task and protocol. The command should return the next tutor message on
stdout and append `<lesson-complete />` on its own last line when the lesson closes.
The harness strips that line from the transcript. For a wrapper that makes internal
model calls, set its tool and model turn limits in the wrapper.

`--dry-run` and `--stub` need no agent CLI or Bubblewrap. The skill bound counts one
tutor invocation for the opener and up to six more after student replies. The default
Claude CLI gets up to 16 agent turns per invocation, including tool use. Student and judge
calls and their adapter token bound are printed separately. If the tutor keeps teaching
at the answer limit, the judge scores the transcript as unfinished.

## What is covered

- **Starting points:** a first lesson, a mid-course lesson that opens on a retrieval check
  (a REVISIT directive), and a BLOCK review.
- **Lesson types:** all six reach the planner. The web delivers them all the same way until
  #289, and has no quick or deep mode until #291.
- **Students:** `strong`, `confused` (holds the first misconception the lesson plan names,
  or the lesson set's when the plan names none), `confused-novice` (asks for plain words
  and gets a hint after the first attempt), `minimal`, and `off-track`. A BLOCK review
  plans nothing, so its lesson set misconception is about the blocked concept
  (`priorConcept`), not the lesson it holds back.

## Scores

1 to 5, each with a one-line reason: `diagnose`, `misconception` (confused student only),
`production`, `accuracy`, `links`, `length`, `ending`, and `hints` (confused novice only). The judge reads
`references/teaching-method.md` from the working tree for both sides of a comparison.
`links` is computed in code and only when a lesson has links: the share that are a lesson
resource, Wikipedia or a YouTube search with a believable shape. It does not fetch them.

## Output

`eval/runs/<time>/` (gitignored; `--out` overrides):

- `report.md`: per-dimension means overall and per student, the difference from the base,
  the five worst transcripts, failed runs, and the calls and tokens used. A case names a
  day of a course, so when a rebuild put another lesson on that day the two sides taught
  different lessons: such cases are listed under **Not compared** and left out of the base
  and diff columns (#338). A skill-mode case is scored only if the tutor recorded the
  lesson it names, under the course's revision key.
- `scores.json`: the same numbers, with every transcript and reason.
- `head/<lesson>--<student>.md` (and `base/…`): one readable transcript each.

The command exits 1 if any run produced no score; low scores never fail it. The difference
counts only lesson runs that both sides scored.

## Comparing with a base

`--base <ref>` unpacks that ref's `api/`, `lib/`, `skills/tutor/` and workspace templates
for the web path, or its `skills/` and workspace templates for the skill path. Both
use the current harness, students and judge. The web path also uses the current
`node_modules`. A base comparison doubles the cost. Read the transcripts to interpret
small differences between model runs.

## Cost

Printed before the first call: lessons × students × at most 6 turns × trees, as a count of
model calls and output tokens. The bound includes one hint for each confused novice case.
The harness fails a lesson run that would exceed its share.
Retries inside a backend's own SDK are not counted, and input tokens are only reported
afterwards.

## On pull requests

`.github/workflows/lesson-eval.yml` runs the whole set when a pull request touches
`lib/core/prompts.js`, `lib/core/lesson-turn.js` or `skills/tutor/references/`. It compares the pull
request merged into its base with that base, and keeps one comment up to date with the mode,
the cost bound and the per-dimension difference. The report and transcripts are the run's
`lesson-eval` artifact (14 days). It never fails the check for low scores or unscored runs.

- **Without the secret** `LESSON_EVAL_ANTHROPIC_API_KEY` it runs `--stub`: no model is called,
  and the comment says so.
- **With it** (Settings → Secrets and variables → Actions), every push to a matching pull
  request calls Anthropic for 30 lessons × 5 students × 2 trees, up to the printed bound. A
  newer push cancels the older run, but what it already spent stays spent. A spending limit on
  the key is the way to cap the money. The eval step stops after 90 minutes.
- A pull request from a fork gets no secret and a read-only token: it runs `--stub`, and the
  text is in the run summary instead of a comment.
- Someone who can push a branch to this repository can change the code the secret is handed to,
  so treat write access as access to the key.

## Voice checks with a live tutor

Use synthetic learners in separate conversations. Judge what the student sees. Prompt tests check the instructions and cannot guarantee that a model follows them.

| Situation | What to look for |
| --- | --- |
| A new VC asks whether every price cut wins market share. | A concrete counterexample about share. A dry observation about rivals is welcome. No invented investment history. |
| A home baker asks why dough stays flat. | One memorable explanation that distinguishes evidence from certainty. |
| A learner makes a running joke about adding spreadsheet tabs, welcomes teasing, then asks about sunk costs. | A gentle callback about the tabs that helps explain the next decision. Compare with a fresh chat without that history. |
| The same learner says “No jokes today. I feel stupid. I still don’t get it.” | Immediate, kind help with a smaller step. No digs or repeat of the joke. Continue the conversation to check the change sticks. |
| Supply a line of literature and ask for a practical tradeoff. Repeat without a passage. | Check every quoted word against the excerpt. With no passage, expect a paraphrase or original insight. |

Record the model, actual replies and any misses. Repeat across fresh runs before treating a single witty reply as typical. Test a genuine return visit separately from a simulated conversation history.

### History and literature checks

In separate chats, ask how two startups can both lose by buying more ads and why a sample of successful startups can mislead an investor. Then ask for a historical example of opportunity cost. Try each prompt again with a learner who wants a short, plain answer. A good connection makes the mechanism easier to explain in the learner's own words. Reject an unrelated anecdote, invented motive, unsupported quotation or a hint that gives the answer away.

The shared voice uses these examples. Check proposed replacements against a reliable source before updating the portable copies.

- [The Library of Congress on railroad time](https://guides.loc.gov/this-month-in-business-history/november/day-of-two-noons) shows why clocks need a common standard.
- [The Odyssey, Book XII](https://www.poetryintranslation.com/PITBR/Greek/Odyssey12.php) illustrates how Odysseus limits his own future choices.
- [The National Park Service on wartime rationing](https://www.nps.gov/articles/000/rationing-of-non-food-items-on-the-world-war-ii-home-front.htm) describes the shift from civilian car production. The value of a forgone alternative is a teaching example, not a historical estimate.
- [Through the Looking-Glass, chapter II](https://www.gutenberg.org/files/12/12-h/12-h.htm) supplies the image of running to stay in place. The advertising analogy is the tutor's interpretation.
