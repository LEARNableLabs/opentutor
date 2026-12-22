# OpenTutor — Repo Guide

OpenTutor is a universal agent skill that turns any compatible AI agent into a personalized daily tutor. It uses a multi-agent pipeline (Tutor, Researcher, CurriculumBuilder, Critic, Teacher) with scoped contexts — each agent only sees files relevant to its role. 300 pre-built topic domains ship ready to use.

Requires **Node >= 22.9** (`npm run web` loads `.env` with `--env-file-if-exists`) (`better-sqlite3` and `@supabase/supabase-js` both require it; CI runs 22).

## Structure

```
opentutor/
├── lib/                              # Platform-agnostic core
│   ├── core/
│   │   ├── state.js                  # TutorState — file-based state
│   │   ├── store.js                  # TutorStore — SQLite-backed state (local dev)
│   │   ├── supabase-store.js         # SupabaseStore — Postgres-backed state (see issue #94)
│   │   ├── progress.js               # Lesson completion: overlay on read, never written to content
│   │   ├── progress-stats.js         # Streak and each topic's numbers: GET /api/progress on web and Vercel, the bot's streak (#292)
│   │   ├── db.js                     # SQLite schema and migrations
│   │   ├── pipeline.js               # CurriculumPipeline — Builder/Critic loop (max 3 iterations)
│   │   ├── research.js               # 8-source research; the pipeline falls back to it when a caller passes none
│   │   ├── prompts.js                # Agent prompt builders (no platform assumptions)
│   │   ├── lesson-turn.js            # Shared Socratic lesson turn and active lesson view (#521)
│   │   ├── student-model.js          # Accuracy trends, difficulty adjustment, engagement signals
│   │   ├── learner-record.js         # What lessons across all topics showed about one student; GET/POST/DELETE /api/user?learner=1 (#211)
│   │   ├── calibration.js            # Confidence against score (#210), for the student model and the learner record
│   │   ├── deliberate-practice.js    # DeliberatePractitioner — evaluates teaching, writes directives
│   │   ├── students.js               # Provisioning registry (#80) — kept in kv, the one store all backends share
│   │   ├── llm-access.js             # Which key pays: 3-lesson trial, then the student's provider key (#132, #240)
│   │   ├── concept-graph.js          # Parses concept-map.md into a prerequisite graph; free-text prerequisites go to `external`, not edges (#615)
│   │   └── index.js
│   ├── adapters/
│   │   ├── base.js                   # BaseLLMAdapter interface
│   │   ├── claude-sdk.js             # Anthropic API
│   │   ├── claude-cli.js             # Claude Code CLI (claude -p): OPENTUTOR_LLM=cli-claude
│   │   ├── agy.js                    # Antigravity CLI (agy -p, Gemini): OPENTUTOR_LLM=cli-gemini (#532, #540)
│   │   ├── openai.js                 # OpenAI-compatible HTTP (native fetch, no SDK dependency)
│   │   ├── openrouter.js             # OpenRouter (200+ models) — extends OpenAIAdapter
│   │   ├── venice.js                 # Venice chat completions — extends OpenAIAdapter
│   │   ├── tiered.js                 # Routes model tiers to separate backends (#543)
│   │   ├── ollama.js                 # Local models
│   │   ├── gemini.js                 # Google Gemini, text only (native fetch, no SDK, #54)
│   │   ├── whisper.js                # Speech-to-text for the bot's voice messages: Groq or OpenAI (#25)
│   │   └── index.js                  # createAdapter(), createAdapterFromEnv(), createPipelineAdapterFromEnv()
│   ├── media/                        # Show me: sanitized SVG (#533) and optional fal image/video generation (#54)
├── api/                              # Vercel serverless routes
│   ├── _lib/init.js                  # Shared store / adapter / skill-file resolution
│   ├── _lib/admin-auth.js            # OPENTUTOR_ADMIN_PASSWORD — a second secret, never the student's
│   ├── admin/students.js             # Provision / list / inspect / decommission students (#80)
│   ├── _lib/openrouter.js            # Student key settings and OpenRouter OAuth; served by account.js via the /api/openrouter rewrite
│   ├── _lib/demo.js                  # The landing page's demo on the deployment's key (#153): per-IP and daily caps by model (DeepSeek 100/5000, else 6/300; #639), claimed before the call; served by catalog.js via the /api/demo rewrite
│   ├── lesson.js                     # Vercel JSON and SSE handler for the shared lesson turn
│   └── chat.js, onboard.js, topics.js, progress.js, user.js, add-topic.js
├── public/                           # Vanilla JS frontend (served by platforms/web/server.js)
│   ├── index.html, app.js, style.css, favicon.png
│   ├── voice-input.js                # Dictation into the lesson and chat fields with the browser's speech recognition; never sends (#25)
│   ├── admin.html, admin.js, admin.css   # Students view (#80), behind the admin password
├── scripts/
│   ├── setup.js                      # Interactive setup CLI (no flags — prompts for everything)
│   ├── test-learner.js               # Create, reset or remove a test- learner on a local server only (#196, docs/test-accounts.md)
│   ├── generate-teacher-md.js        # Backfills teacher.md across domains
│   ├── backfill-topic-levels.js      # Rates each shipped topic beginner/intermediate/advanced (#251); one cheap model call per topic
│   ├── check-resource-links.js       # Removes lesson resources whose shape can't be real (invented YouTube ids, placeholders) from the shipped curricula (#293)
│   ├── verify-links.js               # Checks the shipped domains' links and removes confirmed-dead ones; .github/workflows/link-audit.yml runs it weekly and opens a PR (#293)
│   ├── eval-lessons/                 # Lesson-quality eval: 30 lessons × 4 simulated students through lessonTurn, scored by a judge; .github/workflows/lesson-eval.yml comments the diff on teaching PRs (#297, docs/lesson-eval.md)
│   ├── bot/                          # Telegram bot adapter
│   │   ├── index.js                  # Entry point (npm run bot)
│   │   ├── claude.js                 # LLM wrapper — the same backend factories as the web (#98)
│   │   ├── router.js                 # Message routing + group member tracking
│   │   ├── voice.js                  # Voice message → transcript, handled as typed text; never logged (#25)
│   │   ├── opus-duration.js          # A recording's real length from its Ogg/Opus packets, checked before transcription (#25)
│   │   ├── commands.js               # Slash commands + session resume from learning.md
│   │   ├── lesson.js                 # Socratic multi-turn delivery, adaptive length, practice enforcement
│   │   ├── curriculum.js             # Phase A quick-start + Phase B pipeline delegation to lib/core
│   │   ├── research.js               # 8-source research
│   │   ├── context.js                # Telegram-specific prompt builders
│   │   ├── callbacks.js              # Button handler (exercises via DM in groups)
│   │   ├── state.js                  # Bot state + group/student state
│   │   ├── scheduler.js              # node-cron daily pushes (needs TELEGRAM_CHAT_ID)
│   │   ├── spaced-repetition.js      # SM-2 scheduling
│   │   ├── session.js, message.js, chat.js, quiz.js, flashcard.js,
│   │   ├── onboarding.js, config.js, helpers.js, logger.js, typing.js
│   │   └── channels/{base,telegram}.js
│   └── web/server.js                 # HTTP server + REST API (npm run web); serves public/
├── skills/tutor/
│   ├── SKILL.md                      # Meta-skill: pedagogy, routing
│   ├── references/                   # HOW to teach (universal)
│   │   ├── teaching-method.md        # Deliberate practice, levels, difficulty
│   │   ├── lesson-delivery.md        # Delivery modes, formatting
│   │   ├── lesson-loop.md            # What a file-based agent reads, decides and writes per lesson (#57)
│   │   ├── curriculum-format.md      # JSON schemas
│   │   ├── source-verification.md    # Citation rules
│   │   └── onboarding.md             # Onboarding flow
│   ├── templates/domain-template.md  # Domain generation template
│   └── domains/                      # 300 pre-built topic domains (5–78 lessons, median 27)
│       └── <topic-slug>/             # Shipped: the five files below
│           ├── curriculum.json       # Lesson sequence (content only — no completion state)
│           ├── concept-map.md        # Concept dependencies
│           ├── teaching-notes.md     # Domain-specific pedagogy
│           ├── resources.md          # Curated books, videos, tools
│           ├── research.md           # Academic sources from APIs
│           └── teacher.md            # Domain-specific teaching config
│                                     # plan.md / critique.md are written at build time,
│                                     # learning.md / practice-feedback.md at runtime.
│                                     # None of the four ship with the 300 domains.
├── skills/tutor-onboarding/SKILL.md  # First-run onboarding skill
├── workspace/                        # Workspace templates + runtime state
│   ├── AGENTS.md, IDENTITY.md, SOUL.md, USER.md
│   ├── tutor/progress.json           # Active topics, schedule, history
│   ├── tutor/completions.json        # Lesson completion (gitignored, created at runtime)
│   ├── memory/YYYY-MM-DD.md          # Daily session logs
│   └── groups/, students/, sessions/ # Created at runtime; not in the repo
├── tests/                            # vitest unit and integration tests
│   └── integration/                  # Constraints unit tests cannot reach: a read-only
│                                     # filesystem, a Postgres double, the platform guides
├── docs/                             # Deployment, curriculum generation, reviews
├── supabase/migrations/              # Postgres schema
├── supabase/config.toml              # Local Supabase for auth testing, mail captured by Mailpit (#196)
├── assets/, eval/, factory.md
├── platforms/agents/claude-code/, codex/, antigravity/, platforms/claude-web/, hermes/, openclaw/, nanoclaw/, nemoclaw/   # Platform guides
├── vercel.json, eslint.config.js, vitest.config.js (+ .fast, .heavy, .shared)
└── package.json
```

## Multi-agent pipeline

Five agents with scoped contexts communicating via files on disk:

| Agent | Sees | Writes |
|---|---|---|
| **Tutor** (orchestrator) | Everything | Delegates to other agents |
| **Researcher** | Topic + level only | research.md |
| **CurriculumBuilder** | research.md, critique.md | plan.md, curriculum.json, domain files, teacher.md |
| **Critic** | plan.md, curriculum, domain files | critique.md |
| **Teacher** | curriculum, teacher.md, concept-map, resources, research, learning.md, USER.md | learning.md |
| **DeliberatePractitioner** | learning.md, curriculum, practice-feedback.md | practice-feedback.md (BLOCK/BUMP/DROP/VARY/REVISIT/GOAL directives) |

Pipeline: Researcher → CurriculumBuilder (plan → build) → Critic → loop until APPROVED or 3 iterations. Builder and domain files agent run in parallel. Critic uses cheap model.

## Orchestrator modes

`CurriculumPipeline` runs one of two ways (#122):

- **`deterministic`** (default) — research → plan → build → critique, up to 3 iterations.
  Predictable and bounded. This is what CI exercises and what runs unless asked otherwise.
- **`agentic`** — `new CurriculumPipeline({ …, mode: 'agentic' })`. An orchestrator call
  chooses the next action from a closed set (`research`, `plan`, `build`, `build_module`,
  `critique`, `finish`) from the artifacts that exist and the last critique. A local
  critique can trigger another build; `build_module` currently rebuilds the full curriculum too.

The bounds are enforced in code, never asked for in the prompt: a step cap, no repeating an
action while nothing it reads has changed, always return a curriculum, and a fall back to
the deterministic loop after two unparseable decisions.

## Lesson delivery

Socratic multi-turn conversation with adaptive length. Three modes selected from the student model (`selectMode` in `platforms/messaging/lesson.js`):

| Mode | Duration | Steps | Trigger |
|---|---|---|---|
| **Quick** | ~1 min | retrieval → application | Accuracy >85% **and** trend improving **and** engagement not low |
| **Standard** | ~3-5 min | retrieval → diagnostic → follow-up → application | Everything else, including disengaged students |
| **Deep** | ~8-10 min | retrieval → diagnostic → scaffolding → follow-up → teach-back → application | Accuracy <30%, declining trend, "go deeper", or a BLOCK directive |

The retrieval step is dropped when no concept is due for review, so a first lesson opens on the diagnostic.

Mid-lesson branching: steps expand (student says "go deeper") or contract (student nails the diagnostic) dynamically. Student can type "skip" or "move on" at any time (autonomy).

DeliberatePractitioner runs after each lesson (deterministic, no LLM call) and writes enforceable directives to `practice-feedback.md`. A student's 1-5 confidence rating (the web's optional control on the application step; on Telegram a number typed with an answer) is logged beside the step score in `learning.md`, which carries the last 20 forward; a concept rated 4-5 and scored under 0.4 gets the first REVISIT (#210). The bot's Teacher reads these before the next lesson and follows them; the web planner gets the REVISIT and BLOCK concepts (#146). On both, an open BLOCK starts a review lesson on the blocked concept instead of the next lesson (`reviewLesson` in `lib/core/deliberate-practice.js`); a review is not a completion. The bot releases the BLOCK after any review; the web releases it only on a passed retest (every step graded, none incorrect, correct on average), and after two reviews in a row the next lesson goes ahead. A BLOCK open after the last lesson still gets its reviews before "All lessons completed" (#149).

`completeLesson` also adds each lesson's numbers to the student's learner record (#211): scores by kind of question and lesson mode, engagement, length and confidence ratings, the last 100 lessons, no conversation text and no model call. It accumulates there because `learning.md` holds only the latest lesson. The web planner reads it through `buildStudentModel`; the student sees, corrects and deletes it under Topics. `USER.md` is untouched. Bot lessons are not recorded yet, and nothing extracts life context from conversations.

The scheduler delivers normal lessons. The final slot of the day delivers flashcards when reviews are due (#294).

On the web, a student can opt in to review reminders by browser notification (#593): with VAPID keys set, `lib/core/review-reminders.js` keeps the push subscription in the student's store and a `push_sub:<id>` index row in the unnamed store, and a daily cron (`/api/reminders`, rewritten to the catalog function) sends one notification on days a concept is due. The standalone server runs it hourly from 9:00 local time. Endpoints are limited to the browsers' push services. Only accounts and the single-user install get reminders: a legacy `otst_` login can't opt in and the job skips legacy students, since their writes have no workspace generation to fence them (#625).

## Lesson state

`skills/tutor/domains/` is **read-only content**. Which lessons a student has finished is
runtime state, overlaid onto the curriculum at read time by `lib/core/progress.js`.

**Where each piece of state lives depends on the backend**, and getting this wrong is what
#117 was — three writes went to a filesystem that is read-only on Vercel, the errors were
swallowed, and the hosted tutor forgot every lesson it taught:

| State | TutorState / TutorStore | SupabaseStore |
|---|---|---|
| Profile, progress, lesson-in-flight | `workspace/`, SQLite `kv` | Postgres `kv` |
| Lesson completion | `workspace/tutor/completions.json` | `lessons_completed` |
| `learning.md`, `practice-feedback.md` | `workspace/tutor/domains/<slug>/` | `domain_files` |
| Learner record (`learner_record`, #211) | `workspace/tutor/kv.json`, SQLite `kv` | Postgres `kv` |
| Generated web curricula, assets, build checkpoints | SQLite `kv`, scoped `generated_topic:<slug>` | Postgres `kv`, same scoped key |
| Legacy/bot generated curricula | `skills/tutor/domains/<slug>/` | `curricula` |
| The 300 shipped curricula | on disk | on disk — read-only is no obstacle |
| Session memory | files / SQLite `memory` | Postgres `memory` |

Runtime profiles, progress, completions, learning logs and memory are partitioned by student (#80). Shipped content is shared; web-generated curricula are student-scoped in both SQLite and Supabase; legacy file-generated curricula remain shared. A store is scoped at construction —
`new TutorStore(root, { userId })` — rather than threading an id through all 31 methods;
omitting it is the original single-user install, unchanged.

So `lesson.status` and `lesson.engagement` still exist on the object every reader sees, but they are derived — never stored in the tracked file. Anything writing a curriculum back to disk goes through `withoutRuntimeFields()`. Curricula that still carry completion in content are migrated on first read.

A lesson number means something only within one **revision** of a course (#336). A curriculum's optional `revision` field defaults to `"1"`. Completions are kept per course key: the slug for revision `"1"`, `<slug>@<revision>` otherwise, in `completions.json` and in `lessons_completed.slug` alike, so no schema change was needed and existing rows keep their meaning. A rebuild that reorders or replaces lessons bumps the revision: students start clean, old completions stay, and only lessons in the curriculum's `carryover` map carry across. `learning.md`'s concept-score rows are filed by revision the same way, and a retest in `practice-feedback.md` names its revision, since its lesson count means nothing under another one. An in-flight lesson records `courseRevision` and is dropped, not resumed, once its course moves on; an open BLOCK's review counter names its revision too, so a rebuilt course's lesson gets its own reviews. See `curriculum-format.md#revisions`.

## LLM backends

Set `OPENTUTOR_LLM` to `claude-sdk`, `cli-claude`, `cli-gemini`, `openai`, `openrouter`, `ollama`, `gemini`, or `venice`. `cli-claude` runs `claude -p` (also `cli`, `claude-cli`) and `cli-gemini` runs Antigravity's `agy -p` (also `agy`), each on the local CLI login (#540). With neither `OPENTUTOR_LLM` nor `CLAUDE_BACKEND` set, the factory checks `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, then `OPENAI_API_KEY`.

The no-key fallback (#532) runs `agy models` at most once per process with a short timeout. If it lists a model ID containing `neon` (case-insensitive), Antigravity uses that ID for both tiers. Setting either `OPENTUTOR_AGY_STRONG_MODEL` or `OPENTUTOR_AGY_CHEAP_MODEL` selects Agy without discovery and supplies the default for the other tier. Agy needs to be installed on `PATH` and signed in. A named `cli-gemini` / `agy` with both overrides unset uses a listed Neon ID too, and otherwise omits `--model` so agy picks its own default (#540).

If Agy is unavailable or discovery finds no Neon ID, the automatic fallback uses Claude Code with `sonnet` for each tier unless `OPENTUTOR_CLI_STRONG_MODEL` or `OPENTUTOR_CLI_CHEAP_MODEL` sets that tier. Explicit `OPENTUTOR_LLM=cli-claude` (or `cli`) defers unset tiers to Claude Code.

`gemini` (#54) is only used when named: it needs `GEMINI_API_KEY`, runs `gemini-3.5-flash-lite` (cheap) and `gemini-3.8-flash` (strong) unless `GEMINI_CHEAP_MODEL` / `GEMINI_STRONG_MODEL` say otherwise, and handles text only (no image input, image generation or web search).

`venice` (#543) also requires explicit selection and uses `VENICE_API_KEY`. It defaults to Claude Sonnet 5 (`claude-sonnet-5`) for strong calls and Mistral Small 3.2 24B Instruct (`mistral-small-3-2-24b-instruct`) for cheap calls. Set `VENICE_STRONG_MODEL` or `VENICE_CHEAP_MODEL` to change them. [Venice Chat Completions documentation](https://docs.venice.ai/api-reference/endpoint/chat/completions)

Set `OPENTUTOR_STRONG_LLM` or `OPENTUTOR_CHEAP_LLM` to choose deployment backends by tier (#543). For example, use `cli-claude:sonnet` for strong and `openrouter:deepseek/deepseek-v4.1-flash-1017` for cheap. The format is `<backend>:<model>`. The first colon separates the backend from the model, so a model ID can include a tag such as `llama3.1:70b`. A backend name by itself uses its usual tier model. An unset tier uses normal `OPENTUTOR_LLM` resolution, including key inference and the no-key fallback. In a split configuration, visual calls use the strong model, curriculum critique uses the cheap backend's image encoding when available, and resource search uses the strong backend's search options.

The pipeline can use a separate backend with `OPENTUTOR_PIPELINE_LLM=claude-sdk` (#207). `OPENTUTOR_PIPELINE_STRONG_LLM` and `OPENTUTOR_PIPELINE_CHEAP_LLM` override their respective tiers. Each unset pipeline tier uses the pipeline backend if configured, including the legacy `CLAUDE_PIPELINE_BACKEND`, or inherits the corresponding lesson tier. Web and bot startup logs show the resolved backend and model for each tier.

The web server, the Vercel routes, the curriculum pipeline and the Telegram bot all honour this. `CLAUDE_BACKEND` (`sdk` | `cli`) is an older name: model calls read it only when `OPENTUTOR_LLM` is unset, but the bot's startup check (`platforms/messaging/config.js`) reads it on its own and exits without `ANTHROPIC_API_KEY` when it is `sdk` (#98).

Self-signup accounts (`acct-…`) are the exception: `lib/core/llm-access.js` decides each of their model calls. They get 10 free lessons (`OPENTUTOR_TRIAL_LESSONS`, default 10) and a separate Ask allowance (`OPENTUTOR_TRIAL_CHAT_TURNS`, default 10, #462) on the deployment's key and can connect OpenRouter or save their own OpenRouter, Anthropic or OpenAI key (#132, #240). Every trial call also claims one of the day's shared trial calls (`OPENTUTOR_TRIAL_CALLS_PER_DAY`, default 300, #180). Anything a student triggers asks `adapterFor()`, never `getAdapter()` directly. The direct model pairs in `.env.example` need a short `npm run eval:lessons` run (#297) before rollout.

### Lesson media

`OPENTUTOR_VISUAL_PROVIDER` controls **Show me**. It defaults to `svg` and uses the adapter's visual tier (#533). The `fal-image` and `fal-video` options require the server-only `FAL_KEY`. An unknown provider or a missing key selects SVG. Both fal options use the lesson adapter's cheap tier to turn the current concept and step into a classroom-safe media prompt and text description. A trial request spends one Ask turn and one shared daily trial call through `adapterFor()`, as for SVG. fal generation is billed to the deployment's fal account.

`lib/media/fal.js` uses FLUX schnell for images. It downloads HTTPS images from `fal.media` or its subdomains, accepts PNG, JPEG and WebP up to 2 MiB, and sends a data URI to the browser. Videos default to a five-second, silent FLUX 3 Max clip. `FAL_VIDEO_MODEL` can select another fal text-to-video endpoint that accepts `prompt` and returns `video.url`. The server polls the fal queue within the lesson request deadline. A timed-out video may still finish on fal.

Video playback loads directly from `fal.media` or its subdomains. The standalone server adds those origins to `media-src` only when `fal-video` is active. Vercel serves static CSP headers from `vercel.json`, so its `media-src` includes those origins on every deployment. Image CSP stays the same on both.

## Deployment boundaries

Vercel hosts the web UI and web API only. The Vercel GitHub integration is connected: a push to `main` deploys to production, and each pushed branch gets a preview, which holds no secrets (#346). A daily cron at `/api/keepalive` makes one Supabase read to lower the risk of a free-tier inactivity pause; Supabase doesn't guarantee that it prevents one. Run Telegram separately with `npm run bot` on an always-on host. Claw and Hermes integrations run in their own agent environments using the portable skill; this repo does not deploy those runtimes to Vercel.

## Student authentication

Admin provisioning returns a one-time student bearer token; PATCH `/api/admin/students?id=...` rotates it. Token digests live in unnamed-store KV and are checked on each request. `authenticateRequest` resolves identity and `getState(userId)` returns a scoped store. SQLite views share one connection, and Supabase views share one client; closing a view never closes the root connection. The shared password still selects the unnamed instance.

## Running

```bash
npm run bot          # Telegram bot
npm run bot:test     # Bot with isolated test data (.test-data/)
npm run web          # Web UI at http://localhost:3000, for this computer only unless OPENTUTOR_PASSWORD is set (#221)
npm run host         # The same, for a group: generates the passwords into a private .env, then starts
npm run web:test     # Web with isolated test data
npm run test-learner -- create test-ada   # A fresh test learner on a local server (#196)
npm test             # fast offline vitest suite (#470)
npm run test:heavy   # browser, git, npm pack and subprocess tests; CI runs both
npm run test:all     # everything in one run
npm run lint         # eslint over lib/, scripts/, api/
npm run eval:lessons # Lesson-quality eval; paid model calls unless --stub or --dry-run (#297)
```

Telegram owner dev mode uses the selected engine's dedicated key first, then its file-backed CLI login in the isolated run (#479, #510). See [deployment.md](docs/deployment.md#owner-dev-mode-479-510).

## Research pipeline

8 sources queried in parallel: arxiv, Semantic Scholar, OpenAlex, Wikipedia summary, MIT OCW / Coursera / edX syllabi, YouTube (Invidious), GitHub repos, Wikipedia internal links (concept graph). URL verification runs before Critic review.

## Group learning

Bot supports Telegram groups. Per-student progress in `workspace/students/`, group config in `workspace/groups/` (both created at runtime). Exercise feedback sent via DM (private), anonymized stats posted to group. Members auto-tracked from messages.

## Test mode

Set `OPENTUTOR_DATA_DIR=.test-data` to redirect runtime state to an isolated directory. Note that the bot also resolves its **domains** from `<dir>/domains` when this is set (`platforms/messaging/config.js`), so `npm run bot:test` starts with no topics unless you seed that directory.

## Claude Code settings (#302)

Cloud sessions install dependencies through `.claude/hooks/session-start.sh` (a clean `npm ci` each cloud session, about 3-4 s; never in local checkouts). The hook is registered by `.claude/cloud-setup.sh`, which copies `.claude/settings.cloud.json` to the clone's `settings.json`, or to `settings.local.json` when `settings.json` exists. It never modifies an existing file. Run it from the cloud environment's Setup script: `bash /home/user/opentutor/.claude/cloud-setup.sh || true`.
`.claude/settings.json` itself is not tracked, and must not be: `.claude/` is gitignored, so a tracked one would silently overwrite contributors' private settings on their next pull. Files under `.claude/` are force-added (`git add -f`).

## Durable web generation (#121)

`topic-service.js` persists a build and awaits queue acceptance before shared `quick-start.js` creates five starter lessons. `topic-builds.js` performs one quick/plan/build/critique stage per delivery, staging model writes in memory and atomically publishing content with an id/revision compare-and-set. The 300-second lease outlasts each bounded stage (270 seconds of model calls); stale workers cannot overwrite a recovered or recreated job. Generated content is read before shipped content, with student completions overlaid on stable starter lesson ids: a completed or in-flight starter lesson keeps its number when the full build replaces the others (#613).

Vercel uses the private `api/build-topic.js` queue consumer in `iad1`. The standalone server scans the same build records through `local-build-worker.js`. `GET /api/topic-build` lists scoped builds for browser recovery; adding a failed topic again resumes the saved stage. Three stage failures require an explicit retry. Three critique rounds can publish with `approved: false`, surfaced in the UI. The Telegram bot reuses quick-start generation but retains its own existing Phase B lifecycle.

## Conventions

- Keep `SKILL.md` and `workspace/` files platform-agnostic. Platform-specific overrides go in the platform subfolder.
- Domain data is generated, not hand-authored. Edit `templates/domain-template.md` to change what gets generated.
- Pedagogy lives in `references/`, domain knowledge lives in `domains/`. Don't mix them.
- `lib/core/` is the single source of truth for pipeline, state, and prompts. Bot and web both import from it.
- Never write runtime state into `skills/tutor/domains/` — it is tracked content. Use `lib/core/progress.js`.
- All adapters implement the `BaseLLMAdapter.generate()` interface.
- The local web server, Vercel route, Telegram bot, and lesson eval share `lessonTurn` in `lib/core/lesson-turn.js`. Don't fork it.

## Working in this repo

**Every non-trivial change gets an issue and a PR.** Not just bugs — features,
refactors, doc overhauls, anything someone might later need to understand the
reasoning for. The issue says what is wrong and why it matters; the PR says what
was done about it. A commit straight to `main` leaves neither.

- Write the issue first when the problem is discovered first. If the fix comes
  out of doing something else, open the issue anyway and reference it.
- `Closes #N` on its own line, one per issue. A comma-separated list
  (`Closes #1, #2`) only closes the first.
- Don't branch a new PR off an unmerged branch unless the stacking is
  deliberate — the second PR's diff will contain the first one's commits.

**Two reviewers see every pull request.** CodeRabbit reviews each non-draft PR
automatically. It is configured in `.coderabbit.yaml`, which leaves out
`skills/tutor/domains/**` and `package-lock.json`, and it applies the `## Code
Review Rules` section of `AGENTS.md` as review criteria. Codex (the ChatGPT
Codex GitHub app) reviews a PR when a comment says `@codex review`; its
automatic reviews are off, so request one on every PR. Ask it to be adversarial,
naming file:line and the triggering input. It reacts 👍 when it finds nothing.
Verify each finding against the code, then fix it or answer it in its thread.
Merge only after both have reviewed and neither has an open finding (#139).

It is worth it: the review of the per-student tenancy change (#80)
found four real defects, including a migration that silently lost a student's
profile, and a trust boundary that validated an id without canonicalising it.

For anything touching a trust boundary, a migration, money, or state more
than one person can reach, also reproduce each finding against a running
server before acting on it.

**Verify against something running, not only the suite.** The same #80 change
passed 378 tests with a bug that took the whole web server down on any duplicate
request — the route tests' fake `res` recorded a status instead of enforcing
that headers are written once. Start the server, curl the endpoints, include the
error paths.

## Public web accounts (#129)

`public/index.html` and `api/catalog.js` expose only shipped curricula without a sign-in requirement. `public/learn.html` contains the tutor UI. `api/account.js` handles managed Supabase signup/login, PKCE email callbacks, refresh, logout and recovery. `lib/core/accounts.js` owns cookie/flow protection and maps verified Auth UUIDs to reserved `acct-` student ids. Auth clients are per-request and separate from SupabaseStore's service client.

Accounts live in individual unnamed-store `account_student:<id>` KV rows, inserted only if absent; legacy admin-provisioned students retain their registry format. Account decommissioning writes a disabled tombstone before clearing state. Never fall back from an invalid account cookie to a legacy credential or unnamed store, and never publish runtime/generated topics through the public catalog. Production signup needs allowed callback URLs; see docs/deployment.md. Supabase's Confirm email is off for now — email confirmation, password reset and a working SMTP sender are #133 work. Sign-in with an emailed code (`email-code` and `email-verify` actions, #354) ships behind `OPENTUTOR_EMAIL_CODE_SIGNIN=1`: it reuses `finish()` for the session, answers every address alike, and needs `{{ .Token }}` in Supabase's template and custom SMTP for public users.

An `acct-` student deletes their own account from the learn page with `POST /api/account { action: 'delete', confirm: 'DELETE' }` (#160). The order is fixed: `decommissionStudent` (tombstone, then wipe), then the Supabase Auth user, then the cookies. A failed wipe answers 500 and keeps the Auth user. A failed Auth deletion still answers 200 with `authDeleted: false` and logs `[account] auth user not deleted:` with the Auth id for the operator. Owner, legacy and `otst_` callers get 403, because the operator removes those students.
