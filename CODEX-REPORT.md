# OpenTutor #465

## Reproduction before the fix

I read the local issue snapshot and checked it against GitHub with `gh issue view 465 --json title,body,comments,url`. GitHub returned the same issue body and no comments. The plain `--comments` form hit GitHub's deprecated Projects Classic GraphQL field.

I started `node scripts/web/server.js` on a free localhost port with a temporary `OPENTUTOR_DATA_DIR`. A preload replaced the Ollama adapter with a deterministic tutor. The requests went through the real HTTP and SSE handler and SQLite store. Relevant output before the fix:

```text
OpenTutor Web running at http://localhost:35205
POST start → HTTP 200, step 0, "What is celestial timekeeping?", options present
POST hint  → HTTP 200, "Consider how the hour angle projects onto the dial's plane."
POST "I don't know, plain words please" →
event: token
data: "Calculate the shadow angle."
event: done
data: {"reply":"Calculate the shadow angle.\n\nCalculate the shadow angle.","step":1, ...}
```

The old response prompt also contained `say "interesting"` in its wrong-answer guidance. In the baseline fixtures, both a tapped correct option and a typed answer after a hint were saved as plain retrieval scores. A hinted scheduled review advanced SM-2 from `reps: 0, streak: 0, next_review: 2020-01-02` to `reps: 1, streak: 1, next_review: 2026-12-03`.

## Changes

- `api/lesson.js:228`, `:405`, `:455`, `:508` and `lib/core/assessment.js:173` keep the same web question in place after a miss and gate the streamed reply on the grade. A retry gets a fresh revision, and interrupted submissions recover by their original revision and answer hash. The first clear miss is below 0.4, consistent with lesson grading. Once retrying, the question stays in place until a score of at least 0.7 or the learner chooses to skip. The existing dedicated challenge retry retains its planned slot.
- `api/lesson.js:305`, `:352`, `:1023` and `public/app.js:911` gate suggested answers in the server and reveal them in the browser after a hint or on a retry. Earlier questions cannot authorize taps for a new question. Typed responses after assistance are marked as assisted too.
- `api/lesson.js:484`, `:533`, `lib/core/lesson-completion.js:42`, `:174`, `lib/core/deliberate-practice.js:174` and `lib/core/learner-record.js:78`, `:171` preserve assisted evidence while excluding it from unaided recall, SM-2 credit, calibration and quiz scores. An initial unaided miss remains recorded after a successful assisted retry. A scheduled review with inconclusive assisted evidence stays due.
- `lib/core/prompts.js:564`, `:641`, `skills/tutor/references/lesson-delivery.md:124` and `skills/tutor/references/lesson-loop.md:97` ask the tutor to name the specific error kindly, explain the relevant distinction and give a concrete clue in familiar words. I rebuilt the tracked `claude-web/opentutor.skill` because its release test compares the bundled reference byte for byte.
- `scripts/eval-lessons/personas.js:7`, `scripts/eval-lessons/run.js:27`, `:138` and `scripts/eval-lessons/judge.js:14` add the confused novice, give the judge the retry and requested hint in context, and account for the additional hint in the model-call bound.

## Regression tests

I copied [tests/lesson-retry.test.js](tests/lesson-retry.test.js) into a disposable archive of the original `HEAD` (`e87e25e`) and ran it with the existing shared dependencies. The baseline reported `Tests 7 failed (7)`. Both wrong-answer cases advanced past step 0, the opener returned chips, both assisted retrieval cases lacked `assisted: true`, the hinted scheduled review gained a repetition, and the prompt lacked the specific correction instruction. The same seven cases passed in the working tree. A focused run covering those seven cases, chips, confidence, lesson formats and learning events passed `99/99` tests.

The regression cases also verify that partial retries stay at the same step, stale revisions fail, lost responses recover, and an assisted typed response is excluded from recall along with a chip tap. [tests/lesson-eval.test.js](tests/lesson-eval.test.js#L89) checks that the eval transcript includes the same-question retry and the later hint for the confused novice. Existing integration tests now drive the revised protocol through completion, including the browser draft, BLOCK review, module quiz and confidence paths. The first full run also exposed an unbounded learner-record test loop that resent a stale revision after missing the final question. The test now checks every response and completes a bounded guided retry. Its file passed all 27 tests.

## Live verification after the fix

The same stubbed server and SQLite setup returned:

```text
OpenTutor Web running at http://localhost:34667
POST invalid topic              → HTTP 400 "A valid topicSlug is required"
POST hint before starting       → HTTP 400 "Start a lesson before asking for a hint."
POST start                      → HTTP 200, step 0, no options
POST premature tap              → HTTP 400 "That suggested answer does not match the current question."
POST hint                       → HTTP 200, plain clue and three options
POST simultaneous hint + answer → HTTP 400
POST "I don't know" over SSE    → event: done, step 0, fresh revision, same question and clue
POST same old revision over SSE → event: error, stale: true, HTTP 200
POST recover for the first send → HTTP 200, matched: true, recovery: advanced
POST correct retry over SSE     → event: done, step 1
POST forced adapter failure     → event: error, "The tutor is unavailable right now. Please try again.", HTTP 200
SIGTERM received, shutting down
```

The missed turn emitted no token event for the harder question. The forced adapter failure logged its stub error on the server and sent one generic SSE error. A second live run returned HTTP 200 for both `/learn.html` and `/app.js` and served the hint button and answer-options controls. Reading the isolated SQLite record after shutdown showed step 1 with two assisted diagnostic attempts, scored 0 and 0.8, after the hint and successful retry.

## Verification

- `npm run lint` passed.
- `npm run eval:lessons -- --stub` completed 150 of 150 runs with zero failed cases, including 30 confused novice transcripts with a hint score. It made 1,505 stub invocations against a bound of 2,105 and reported zero input and output tokens. The output is in `eval/runs/2026-12-02T19-29-44-535Z/`.
- `npx vitest run --testTimeout=30000 --maxWorkers=4 --reporter=dot` passed all 2,697 tests in 159 files, including all nine browser tests. It exited 0.

The shared dependency symlink was read-only. Vitest's default config loader tried to create a bundled config under it and got `EROFS`. For the full run I used a temporary Node preload to select the runner config loader, disable cache writes and cap workers. The preload applies to the subprocesses launched by the test-isolation suite too. The package dry run also required a writable temporary npm cache. With that cache, the two package-content and isolation files passed all five tests. The default Snap Chromium also failed to start in the sandbox with `org.freedesktop.DBus.Error.UnixProcessIdUnknown`. I selected the already installed Playwright Chromium via the repo's `OPENTUTOR_CHROMIUM` override. The repository's Vitest config and dependency symlink were left intact.

## Scope and limits

I did not reproduce the fixed-noon-mark claim from the shipped Timekeeping text with deterministic stubs. The issue delegates the factual audit to [#301](https://github.com/LEARNableLabs/opentutor/issues/301), so I left the curriculum and domain teaching notes as they were. The stub eval establishes structure, routing and call bounds. A real evaluator is needed to measure the semantic difficulty and quality of generated clues. The server always holds the question after a detected miss and supplies a generic starting cue if the tutor's structured clue is absent.

All changes are uncommitted. No paid model calls, push or PR.
