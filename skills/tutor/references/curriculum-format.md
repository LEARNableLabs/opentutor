# Curriculum & Progress Format

## Curriculum Files

Curricula live in `domains/<topic-slug>/curriculum.json` — one file per topic, generated when the student picks a new subject (see `templates/domain-template.md`).

```json
{
  "topic": "Differential Geometry",
  "slug": "differential-geometry",
  "created": "2026-03-01",
  "student_level": "intermediate",
  "level": "advanced",
  "prerequisites": ["multivariable calculus", "linear algebra"],
  "exit_criteria": ["parametrize curves and compute Frenet frames", "..."],
  "lessons": [
    {
      "lesson": 1,
      "module": "Curves in Space",
      "title": "What is a curve?",
      "concepts": ["parametric curves", "smoothness"],
      "difficulty": 2,
      "type": "mini-lesson",
      "resources": ["https://..."],
      "status": "completed",
      "delivered": "2026-03-02"
    },
    {
      "lesson": 2,
      "module": "Curves in Space",
      "title": "Why does curvature measure how hard a road turns?",
      "concepts": ["curvature", "osculating circle"],
      "difficulty": 3,
      "type": "real-world",
      "resources": ["https://..."],
      "status": "pending"
    }
  ]
}
```

### Field Reference

| Field | Type | Description |
|-------|------|-------------|
| `lesson` | int | Sequential lesson number (1-indexed, unique across the curriculum) |
| `module` | string | Module name this lesson belongs to |
| `title` | string | Engaging question or provocation — never a topic label |
| `concepts` | string[] | 2-4 key concepts introduced or practiced |
| `difficulty` | int (1-5) | Cognitive load: 1=review/light, 2=accessible, 3=standard, 4=challenging, 5=peak difficulty |
| `type` | string | Delivery format: `mini-lesson`, `question`, `resource-drop`, `teach-back`, `real-world`, `review` |
| `resources` | string[] | URLs to external resources |
| `status` | string | `pending`, `completed`, or `skipped` |
| `delivered` | string? | ISO date when delivered (set at runtime) |

### Revisions

A student's progress is saved by lesson number, so a number has to keep meaning the same
lesson. When a rebuild reorders, inserts or replaces lessons, give the curriculum a new
`revision` (a short string: `"2"`, `"3"`, ...). A curriculum without one is revision `"1"`.
Link fixes, wording and typo fixes keep the revision.

```json
{
  "revision": "2",
  "carryover": { "from": "1", "lessons": { "3": 5, "4": 6 } },
  "lessons": [ ... ]
}
```

- Students start the new revision clean. Their completions under the earlier revision are
  kept, and count again if the course is rolled back to it. The per-lesson concept scores in
  `learning.md` follow the same rule: a row names its revision (`[day, scores, "2"]`; revision
  `"1"` rows have no third item), and only the current revision's rows feed the student model.
  A row may end with the lesson's position, how many lessons were finished before it
  (`[day, scores, "2", 4]`), and when the lesson was finished, in milliseconds
  (`[day, scores, "2", 4, 1797382983012]`; the position is `null` when unknown). Every
  finished lesson gets a row, with no scores (`[day, [], …]`) when it graded none, so it
  says when it was finished; such a row never replaces one with scores.
  A retest in `practice-feedback.md` names its revision too (`… after 3 lessons in revision 2`);
  one from an earlier revision ranks before every lesson earned in the new one, so their grades
  win, and counts only for a concept the new course still teaches. A score the `carryover`
  brings keeps its place among its own revision's retests (its position there, or its lesson
  number in an older row without one), and its
  lesson counts as finished before every lesson of the new revision, wherever the new course
  places it. Positions count lessons of one revision; times hold across all of them. A retest
  line can end with when its session began (`… in revision 2 on 2026-12-15T22:54:47.000Z`):
  when a retest and a score both say when, the later one wins, from any revision, and carried
  lessons go in the order their rows say they were finished, from any revision; those whose
  rows don't say come first, in their lesson numbers' order there.
  The file's directives name their revision as well (`Revision: 2`); at the next lesson start
  under another revision they are worked out again for the course served.
- `carryover` is optional. It maps an earlier revision's lesson number to the new number of
  the same, unchanged lesson; only lessons listed there keep their completion and their
  concept scores. List a lesson only if it teaches the same thing.
- `carryover` names the revision a lesson was completed in. It is not followed through the
  revisions in between, so to keep a lesson across two rebuilds, list each source:
  `"carryover": [{ "from": "2", "lessons": { "4": 4 } }, { "from": "1", "lessons": { "3": 4 } }]`.
  The first source with a completion for a lesson wins.
- A lesson a student had in progress from the earlier revision is not resumed; they continue
  from the new revision's first unfinished lesson.

### Sizing Guidelines

Let the material dictate the curriculum size — don't force every topic into the same shape.

- **Lesson count** — as many as needed, typically 15-35. A narrow topic (origami mathematics) might need 22; a broad one (category theory) might need 35. Don't pad to fill a target or cut to meet one.
- **Modules** — group by coherent subtopic. 3-7 is typical but not a rule.
- **Level** — how hard the topic is, which is not the same as `student_level` (who it is written for). `beginner`: no background beyond general schooling. `intermediate`: some background, such as high-school maths, basic programming or an intro course. `advanced`: university-level background in a related field.
- **Prerequisites** — list what's genuinely needed. Could be 3, could be 10.
- **Exit criteria** — list what the student can actually do after finishing. Match the ambition to the material, not to a count.

### Creating a Curriculum

When the user picks a new topic:

1. Research the topic — use web search/fetch to find good syllabi, MIT OCW, textbooks
2. Break it into bite-sized daily lessons — let the material dictate the count
3. Assign difficulty (1-5) and delivery type per lesson
4. Map prerequisites — warn if background might be missing
5. Save to `domains/<topic-slug>/curriculum.json`
6. Find good external resources (videos, articles, interactive tools) and link them in lessons

### Adapting

- If the student breezes through → combine lessons or go deeper
- If they struggle → split into smaller pieces, add review days
- Every 5-7 lessons → schedule a **review day** (spaced repetition)
- Update the curriculum file as you adapt

## Progress Tracking

Progress lives in `tutor/progress.json`:

```json
{
  "active_topics": ["differential-geometry"],
  "schedule": {
    "time": "08:00",
    "timezone": "America/New_York",
    "days": ["mon", "tue", "wed", "thu", "fri"]
  },
  "history": [
    {
      "date": "2026-03-02",
      "topic": "differential-geometry",
      "lesson": 1,
      "engagement": "answered correctly",
      "notes": "already knew parametric curves"
    }
  ]
}
```

Track:

- Which lesson they're on per topic
- How they responded (struggled, breezed through, asked good questions)
- What to review next
