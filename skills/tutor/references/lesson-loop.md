# Lesson Loop

For an agent that runs lessons itself and can read and write files. It follows the hosted
tutor's loop, and writes `learning.md`, `practice-feedback.md` and `completions.json` in
the same formats. How to teach is in [lesson-delivery.md](lesson-delivery.md) and
[teaching-method.md](teaching-method.md); this file says what to read, what to decide and
what to write.

Each session starts cold. The files are the only memory, so do all of this silently and
never ask the student where they left off.

## Files

`<workspace>` is the folder that holds `USER.md` and `tutor/progress.json`.

| File | Holds |
|---|---|
| `<workspace>/tutor/domains/<slug>/learning.md` | The last lesson, plus recent confidence ratings |
| `<workspace>/tutor/domains/<slug>/practice-feedback.md` | Directives for the next lesson, and retest results |
| `<workspace>/tutor/completions.json` | Which lessons are finished, and their grades |
| `<workspace>/tutor/progress.json` | Active topics, schedule, history, review count |

Never write any of them into the skill's own `domains/` folder: it is read-only content.

## Before the lesson

1. **Find the lesson.** Read the topic's `curriculum.json`, then `completions.json`:

   ```json
   { "<course key>": { "<day>": { "date": "YYYY-MM-DD", "engagement": "<grade>" } } }
   ```

   `<day>` is the lesson's `day` or `lesson` number. A lesson number means something only
   in one revision of a course, so the course key is the slug when the curriculum names no
   `revision` (or `"1"`), and `<slug>@<revision>` otherwise. A lesson listed under that key,
   or marked `completed` in the curriculum, is done; the next lesson is the first that is
   not. Other keys for the same slug belong to earlier revisions: keep them, never count
   them, except for lessons the curriculum's `carryover` maps (see
   [curriculum-format.md](curriculum-format.md#revisions)).
2. **Read `practice-feedback.md` first.** Its directives are binding for the revision they
   name: a `Revision: R` line under `Updated:` (none means `"1"`). When that is not the
   course's revision, they count another course's lessons: ignore them, run
   [the practice rules](#the-practice-rules) on the current `learning.md` for the course
   served, keeping the file's retest lines, and follow the directives that gives.
3. **Read `learning.md`** for the student model (see [The student model](#the-student-model)).

A missing file means nothing has happened yet.

### Apply the directives

| Directive | This lesson |
|---|---|
| **BLOCK** | Run a [review lesson](#review-lesson) on the concept instead of the next lesson |
| **REVISIT** | The first one is the retrieval question. Weave the others into the retrieval or follow-up |
| **BUMP** / **DROP** | Pitch the lesson at the difficulty it names |
| **VARY** | Use the format it names |
| **GOAL** | Open with one testable goal |

### Choose the mode

Take the first row that applies.

| Condition | Mode |
|---|---|
| The student asks for a quick one, or to go deeper | what they asked for |
| Accuracy below 0.3, or trend `declining` | deep |
| Accuracy above 0.85, trend `improving`, engagement not `low` or `declining` | quick |
| Anything else, a disengaged student included | standard |

| Mode | Steps | Length |
|---|---|---|
| **Quick** | `retrieval` → `application` | ~1 min |
| **Standard** | `retrieval` → `diagnostic` → `followUp` → `application` | ~3-5 min |
| **Deep** | `retrieval` → `diagnostic` → `scaffolding` → `followUp` → `teachBack` → `application` | ~8-10 min |

### Pick the retrieval concept

The first REVISIT concept; else a BLOCK concept whose reviews are used up; else a concept
from a finished lesson that is due for another look, shaky ones first. Name the concept in
the question, word for word. With no such concept, drop the `retrieval` step and open on
the next one, with the goal.

## During the lesson

One step per message, and **one question per message**. Wait for the answer. Keep any
feedback before the question declarative: no second probe, no "how sure are you?"
question beside it.

| Step | Ask | After the answer |
|---|---|---|
| `retrieval` | Recall of the retrieval concept | One or two sentences, then move on |
| `diagnostic` | State the goal, then an open question on today's concept | Use their answer to teach the core concept (below) |
| `scaffolding` | One smaller question, with a concrete example | Brief, specific feedback |
| `followUp` | Apply or extend it, linked to a concept from a different module | Raise the stakes, or clarify with a simpler example |
| `teachBack` | Explain the concept as if to someone new | Say what is clear and what is missing |
| `application` | A real scenario where they explain why. Add: "You can also say how sure you are, 1-5." | Close the lesson |

- **The core concept** comes after the diagnostic answer, never before it: a paragraph of
  at most 80 words, with 3 to 5 short takeaways if they help. Respond to what they said
  first.
- **The last reply asks nothing.** Give feedback, close the exercise, and preview the next
  lesson as a statement.
- **Examples** use the student's world only where `USER.md` says something about their
  work, goals or interests. Never invent a fact about them.

### Branching

- **"skip", "move on" or "next":** stop at once, without argument, and go to
  [After the lesson](#after-the-lesson). The word is not an answer.
- **"go deeper" or "explain more":** give a concrete example and ask one scaffolding
  question, adding a `scaffolding` step if the lesson has none next. The request is not an
  answer, and the lesson is now deep.
- **A strong `diagnostic` answer** in a standard lesson (full and reasoned): skip
  `followUp`. A strong `retrieval` answer skips nothing: it was about an earlier concept.
- **Incorrect or "I don't know":** give a short, concrete clue tied to the visible question and let the student retry it. Wait for a correct answer before raising the difficulty.
- Give hints at or below the level of the question. Offer suggested answers after an open attempt or a hint. Record answers after a hint or choices as assisted practice and keep that evidence out of recall scores.

### Grade each step

After each answer, privately score the attempt from 0 to 1. Keep a score once per attempt.
Never show it. Record a confidence rating only when the student states one along with an
answer; never estimate it.

### Review lesson

A BLOCK holds the student on one concept: `diagnostic` → `followUp` → `application`, with
no retrieval step and no new material.

| Step | Question |
|---|---|
| goal | Demonstrate solid understanding of <concept> |
| `diagnostic` | Explain "<concept>" in your own words. |
| `followUp` | Can you give a concrete example of <concept>? |
| `application` | How would you use this concept in a real situation? |

A review is not a completion: leave `completions.json` alone. In `learning.md` its title is
`Review: <concept>`, its only concept is that one, and its day is the lesson it holds back.

It **passes** only if every step was graded, none scored below 0.4, and the average is 0.7
or more. Count reviews in `progress.json`, as `"reviews": { "<slug>": { "day": <day>,
"count": <n> } }`, where `<day>` is the held lesson. After two reviews in a row on one held
lesson, whichever concepts they covered, teach that lesson anyway, open it with the retest,
and tell the student you will keep coming back to the concept. A BLOCK left after the final
lesson gets its reviews too, before you call the course complete.

## After the lesson

Do these in order, after every lesson, review and skip. A conversation abandoned halfway
records nothing.

1. **Grade.** Average the step scores: 0.7 or more is `correct`, 0.4 or more `partial`,
   less `incorrect`. With no scores, the grade is the engagement.
2. **Engagement**, from the student's answers; take the first that applies:
   - no answers, or an answer that is only "skip", "next", "move on", "idk" or
     "I don't know": `minimal`
   - any answer contains `?`: `high`
   - "because", "since", "therefore" or "so that", and answers average over 20
     characters: `high`
   - three or more answers averaging over 15 characters, or an average over 30: `engaged`
   - average over 10: `brief`; otherwise `minimal`
3. **Record completion** in `completions.json` under the course key of the revision you
   taught from, with that grade (not for a review), and add the session to `progress.json`.
4. **Rewrite `learning.md`** (below). Read the old one first for its ratings.
5. **Run the practice rules** and rewrite `practice-feedback.md`. When the course's revision
   is not "1", put `Revision: R` on the line after `Updated:`.

### learning.md

Replace the whole file. Keep the headings, labels and punctuation exactly: they are parsed.

<!-- example: learning.md -->
```markdown
# Learning Log: Game Theory
## Position
- **Last lesson:** Day 7 — Rivals side by side
- **Next lesson:** Day 8 — Playing it again
- **Progress:** 7/8 lessons (88%)
## Accuracy Trend
- **Last 5:** ✗ ✓ ✓ ✓ ◐
- **Engagement:** high
- **Step scores:** retrieval=0.5, diagnostic=0.8, followUp=0.8, application=0.3 (confidence 4/5)
- **Exercise format:** socratic
## Session
- **Date:** 2026-03-02
- **Time:** 12:00:00
- **Exchanges:** 8
- **Avg answer length:** 57 chars
- **Avg response time:** 0s
## Notes for Next Session
Last covered: Rivals side by side. Concepts: best response, location games.
Goal was: Predict where two rival shops will open
## Confidence ratings
- 4/5 scored 0.3 on ["best response","location games"]
```

- **Last 5:** one mark for each of the last five finished lessons in curriculum order:
  `✓` for `correct`, `engaged` or `high`, `◐` for `partial`, `✗` for anything else. Write
  these marks nowhere else in the file. With none, write `no data yet`.
- **Step scores:** `step=score` in order, or `no assessments`.
- **Next lesson:** the first unfinished lesson, or `Curriculum complete`.
- **Exercise format:** `socratic`, or `mc` or `mixed` if you used multiple choice.
- **Exchanges:** the student's answers plus your replies to them. The opening question is
  not counted. The average answer length is over the student's answers (0 with none).
  Write `0s` for a response time you cannot measure.
- `Goal was:` is left out without a goal. After `minimal` or `brief` engagement, add
  `Student gave short answers — try more engaging hooks next time.` below it.
- **Confidence ratings:** one line each, `- <1-5>/5 scored <score> on ["concept"]`, oldest
  first. Carry the old lines forward, taking off any concept whose retest just passed, and
  the lesson's concepts when a lesson (not a review) graded `correct`. A line left with no
  concept stays as `on []`. Then add this session's: the retrieval step's rating is about
  the retrieval concept, any other about the lesson's concepts (a review's, about its
  concept). Keep the newest 20. Leave the section out when there are none.
- **Concept scores:** the file's last section, `## Concept scores`. Carry its rows forward
  unchanged, every revision's. Then, unless a row for this lesson and revision is already
  there, add one for the lesson just finished (not a review):
  `- [<day>, [], "<revision>", <lessons finished before it>, <now, ms since 1970>]`. It says
  when the lesson was finished, which orders it if a rebuilt course carries it over. (The
  web server writes this section itself, with the lesson's concept scores in place of `[]`.)

### The student model

Computed from `learning.md` and the finished lessons.

- **Accuracy:** the average of the `Last 5` marks (`✓` 1, `◐` 0.5, `✗` 0), or 0.5 with
  none.
- **Trend:** with four or more marks, the last two against the two before: up by more than
  0.15 is `improving`, down by more than 0.15 `declining`, else `plateaued`. With fewer,
  `insufficient data`.
- **Engagement:** `minimal` and `brief` count as `low`; `engaged` and `high` as logged;
  `unknown` with no log.
- **Difficulty:** start from the next unfinished lesson's `difficulty` (3 without one).
  The first that applies: accuracy above 0.8 and not declining, one up; accuracy below 0.4,
  one down; plateaued and above 0.5, one up; declining, one down. Keep within 1-5. Labels
  1-5: review, accessible, standard, challenging, peak.
- **Shaky and solid concepts:** go through finished lessons in order (lessons the `carryover`
  brought from an earlier revision first, then this revision's); the latest evidence
  wins. `correct`, `delivered`, `high` or `engaged` makes a lesson's concepts solid;
  `incorrect` or `minimal` makes them shaky; `partial` and `brief` change nothing. A
  retest in `## Retested` overrides, for its one concept, every lesson among the first N
  finished: passed is solid, missed is shaky. A retest line ending `in revision R` counts
  lessons of revision R of the course; under any other revision it overrides only scores the
  carryover brought from R, for lessons that stood before position N there (the row's position,
  or its lesson number minus 1 in a row without one), and it is ignored for a
  concept the course no longer teaches. When the retest line ends `on <time>` and the
  lesson's score row records when it was earned, the later of the two wins instead. Carried
  lessons go in the order they were finished, by their rows' times (every lesson finished
  gets a row, `[day, [], …]` when it scored nothing); those whose rows don't say when come
  first, in the order of their lesson numbers in the revision they came from.
  Keep the first 10 of each.
- **Confidently wrong:** concepts whose newest rating is 4 or 5 with a score below 0.4,
  newest first, leaving out any the course no longer teaches or grades (a rebuilt course
  dropped it).

### The practice rules

First update the retest results. A review retests its concept and passes as above. A lesson
that opened on a retrieval question retests that concept, passing on a retrieval score of
0.7 or more; with no score, it shows nothing. Write the result as
`- <concept> — passed after N lessons` (or `missed`), replacing any earlier line for it.
When the course's revision is not "1", end the line with ` in revision R`, the revision the
lesson was taught from; then ` on <time>`, when the session began (ISO, e.g.
`2026-12-15T22:54:47.000Z`). Rewriting the file yourself, you write both; the web server
writes them for its lessons.
N is the number of finished lessons, minus 1 when the retest opened the lesson just
finished. Keep all other lines.

Then recompute the student model from the new `learning.md`, and issue:

| Directive | Issue when | Priority | Target |
|---|---|---|---|
| **BLOCK** | A shaky concept has gone 5 or more lessons untested (one at most: the stalest) | `critical` | the concept |
| **REVISIT** | First the confidently wrong, then shaky concepts untested for 3 or more lessons (three at most, never the blocked one) | `high` | the concept |
| **BUMP** | Accuracy above 0.8 and difficulty below 4 | `high` | `difficulty to <level + 1>` |
| **DROP** | Accuracy below 0.3 | `high` | `difficulty to <level - 1, at least 1>` |
| **VARY** | The last 4 or 5 finished lessons share one `type` (`mini-lesson` if unset) | `medium` | the first unused of `teach-back`, `real-world`, `question`, `resource-drop` |
| **VARY** | Engagement `low` or `declining`, and no VARY yet | `high` | `real-world` |
| **GOAL** | Always | `standard` | `required` |

Lessons untested = finished lessons after the last one that lists the concept (all of them
if none does).

Write each as `- **TYPE** [priority]: target — reason`, ordered `critical`, `high`,
`medium`, `standard`. The brackets, the colon and the ` — ` are parsed. Replace the whole
file:

<!-- example: practice-feedback.md -->
```markdown
# Practice Feedback: Game Theory
Updated: 2026-03-02T12:00:00.000Z

## Observations
- Lesson format has been monotonous

## Directives
- **REVISIT** [high]: best response — Student was sure of an answer on "best response" and got it wrong
- **REVISIT** [high]: location games — Student was sure of an answer on "location games" and got it wrong
- **REVISIT** [high]: Nash equilibrium — Concept "Nash equilibrium" was flagged as shaky 4 lessons ago
- **VARY** [medium]: teach-back — Last 5 lessons all used "mini-lesson" format — no variation
- **GOAL** [standard]: required — Every lesson must open with an explicit goal and close with self-assessment

## Student Snapshot
- Accuracy: 70% (last 5)
- Trend: declining
- Difficulty: 2 (accessible)
- Engagement: high
- Shaky: Nash equilibrium

## Retested
- Nash equilibrium — missed after 6 lessons
```

Observations are plain notes, one for each that holds: more than two shaky concepts, BUMP,
DROP, VARY, low engagement. Leave out `## Observations`, `Shaky` or `## Retested` when
empty.
