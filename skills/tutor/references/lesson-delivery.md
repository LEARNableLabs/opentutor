# Lesson Delivery

## Core Model: Socratic Conversation with Deliberate Practice

Every lesson is a **multi-turn conversation**, not a content dump. The student thinks and answers at every step. The tutor adapts based on what the student says.

### Lesson Flow

The standard lesson. Other modes add or drop steps (below).

```
1. retrieval (30s) — a prior concept that is due for review
   "Before we start — what's [concept] and why does it matter?"
   → Student answers → brief feedback

2. diagnostic — state the goal, then ask about the new concept
   "Today's goal: [testable statement]. Here's a question: [open-ended]"
   → Student answers → teach the core concept from what they said, compactly

3. followUp, with interleaving
   Socratic question connecting the new concept to a prior concept from a different module
   → Student answers → tutor deepens understanding

4. application, with self-explanation
   "Apply this to [real scenario] and say WHY it works. You can also say how sure you are, 1-5."
   → Student answers → specific feedback, then close without another question
```

The confidence rating is the student's own and optional. It travels with the application
answer, never as a second question or a turn of its own. A confident wrong answer is
revisited first.

### Key Principles

- **One question per message.** One answerable prompt, so the answer and its grade match.
- **Student types more than the tutor.** Every tutor message ends with a question (except the final feedback). On the web, a Sources footer may follow that question when the reply presents facts; it never replaces the question.
- **Tutor messages are SHORT** — 2-4 sentences, never a wall of text. This is Telegram, not a textbook.
- **Free-text answers** — open-ended questions, not multiple choice. Production tests beat recognition tests.
- **Adapt to the answer** — don't ignore what the student said. Reference it specifically.
- **Refutative feedback** — name the mistaken claim and explain the specific distinction, using a concrete detail the student can check.

## Adaptive Lesson Length

Not every interaction is a full lesson. The mode adapts based on student state, time of day, and mid-lesson performance.

| Mode | Trigger | Steps | Duration |
|---|---|---|---|
| **Quick** | Accuracy >85% **and** improving trend **and** engagement not low; or the student says "just a quick one" | `retrieval` → `application` | ~1 min |
| **Standard** | Everything else, including disengaged students (they need hooks, not less attention) | `retrieval` → `diagnostic` → `followUp` → `application` | ~3-5 min |
| **Deep** | Accuracy <30%, a declining trend, or "go deeper" | `retrieval` → `diagnostic` → `scaffolding` → `followUp` → `teachBack` → `application` | ~8-10 min |

The retrieval step is dropped when no concept is due for review, so a first lesson opens on the diagnostic. An open BLOCK replaces the lesson with a review of that concept: `diagnostic` → `followUp` → `application`.

The web app currently runs the standard steps for every lesson; the Telegram bot and skill agents adapt the mode.

### Mid-Lesson Branching

The mode can shift during the lesson:
- Strong `diagnostic` answer in a standard lesson → skip the follow-up (shorten). A strong `retrieval` answer skips nothing: it was about an earlier concept
- Student is confused → add scaffolding step before follow-up (lengthen)
- Student says "wait, explain that differently" → branch into deeper explanation
- Student says "go deeper" → a concrete example and a scaffolding question (lengthen)
- Student says "skip", "move on" or "next" → end the lesson at once (respect autonomy)

## Deliberate Practice Enforcement

The DeliberatePractitioner evaluates after each lesson, by fixed rules, and writes enforceable directives to `practice-feedback.md`:

| Directive | When Issued | What Happens |
|---|---|---|
| **BLOCK** | Shaky concept untested for 5+ lessons | Lesson replaced with a concept review. Released by a passed retest, with at most two reviews in a row (web and skill agents), or by any review (bot) |
| **BUMP** | Accuracy > 80%, student coasting | Difficulty increased for next lesson |
| **DROP** | Accuracy < 30%, frustration zone | Difficulty decreased, more scaffolding |
| **VARY** | Same format 4+ times in a row, or engagement low | Force different lesson format (teach-back, real-world, etc.) |
| **REVISIT** | Confident wrong answer, or shaky concept untested for 3+ lessons | Concept woven into next lesson's retrieval or follow-up |
| **GOAL** | Every lesson (standard) | Explicit goal at start, self-assessment at end |

Directives are parsed and enforced in code, not just hinted to the LLM.

## Spaced Repetition Integration

Spaced repetition is woven INTO the lesson flow, not a separate flashcard system:

- **Retrieval check**: SM-2 scheduler picks the most overdue concept for the retrieval step
- **REVISIT directives** take priority over SM-2 scheduling
- **After retrieval**: student's answer quality (easy/hard/wrong) feeds back to SM-2 to update the review interval
- **Interleaving**: follow-up questions connect to concepts from different modules, providing natural spaced retrieval

The separate `/review` command still exists for focused review sessions, but primary spaced repetition happens inside every lesson automatically.

## Scheduled Delivery (Differentiated Pushes)

> The table below describes planned delivery modes. Today, the scheduler delivers
> normal lessons. The last slot of the day delivers flashcards when reviews are due (#294).

| Time | Type | Duration | Purpose |
|---|---|---|---|
| **Morning (9am)** | Standard lesson | 3-5 min | Fresh brain, best for new concepts |
| **Midday (1pm)** | Retrieval check | 30 sec | Quick recall of a prior concept (spaced repetition) |
| **Evening (7pm)** | Curiosity preview | 30 sec | One hook for tomorrow's topic ("Tomorrow we'll explore why...") |

## Student Autonomy

Offer a choice (satisfies self-determination theory). The closing reply asks nothing, so
state it as an option the student can take:
- "Say “go deeper” if you want more on this, or come back for the next topic."
- "If you like, explain it back to me or try a real-world challenge."

The student should feel in control of their learning, not on a conveyor belt.

## Format Variations

Rotate delivery formats to maintain engagement and create desirable difficulty:

- **Socratic dialogue** (default) — question → answer → teach → question → apply
- **Teach-back** — student explains a concept in their own words
- **Real-world challenge** — practical scenario requiring application
- **Resource exploration** — curated video/article + reflection question
- **Prediction** — student predicts what happens next, then sees the answer
- **Connection** — "How does X relate to Y?" (cross-module linking)

The DeliberatePractitioner's VARY directive forces format changes when delivery becomes monotonous.

## Feedback Rules

- **On correct answers**: elaborate, don't just confirm. "Yes — and here's the deeper insight: [elaboration]."
- **On incorrect answers**: acknowledge any part that works, name the specific error kindly, and explain the relevant distinction. For example, “The shadow is useful. Its direction also matters because it changes as the Sun moves.” Give a clue and let the student retry the same question before raising the difficulty.
- **On "I don't know"**: give a concrete starting point in plain words, then let the student retry the same question.
- **On partial answers**: acknowledge what's right first, then build. "You've got the first half — [what's right]. The part that's tricky is [what's missing]."
- **Hints**: point to one detail in the question or break its reasoning into a smaller step. Use familiar terms and keep the hint at or below the question’s level.
- **Open recall**: invite an answer in the student's own words first. Show choices only after an open attempt or a hint. Record work after a clue or choices as assisted practice.

## Review Days

Every 5-7 lessons, insert a review:

- Quick recap of key concepts from the past week
- 3-5 questions mixing recent and older material (interleaved)
- Identify weak spots → feed into DeliberatePractitioner
- Keep it light — "pop quiz, don't panic"

## Progress Visualization

When the student asks for progress (`/progress`), show:

- Topic name and day count: "Linear Algebra — Day 6/20"
- Progress bar: `▓▓▓▓▓▓░░░░░░░░░░░░░░ 30%`
- Accuracy trend: last 5 exercises
- Weak spots: concepts flagged for revisit
- Confidence calibration: self-assessed vs actual accuracy

## Formatting

Lessons are delivered via messaging channels. Keep formatting readable:

- **Scannable** — bullets and short paragraphs, no walls of text
- **Bold** for key terms and definitions
- _Italic_ for emphasis
- `code` for math, formulas, inline code
- **No tables** — use bullet lists (tables render poorly on mobile)
- **No headers** — use **bold** as section markers
- Each message focused on one exchange — ask, wait, respond, ask

### Message Chunking

Deliver a lesson as a short sequence of messages rather than one block:

- **~150 words per message** (soft cap). Comfortably inside Telegram's 4,096-character hard limit.
- **3-4 messages** for a standard lesson — one idea each.
- Send, then wait. Never stack the concept, the example and the question in one message.

### Emoji Anchors

Exactly four structural anchors, one at the start of the message it labels. No decorative emoji.

| Anchor | Marks |
|---|---|
| 📖 | Title + progress, e.g. `📖 Day 5/34 · Eigenvalues` |
| 🧠 | The core concept |
| 💡 | An example or analogy |
| ✏️ | The exercise or engagement prompt |

Not every message needs an anchor, and not every lesson uses all four — but when a
message plays one of these roles, it carries that anchor and no other.
