<p align="center">
  <img src="assets/logo/opentutor-hero-512.png" alt="OpenTutor" width="180">
</p>

<h1 align="center">OpenTutor</h1>

<p align="center">
  <strong>Make elite education ordinary.</strong><br>
  A personal tutor for whatever you're curious about: on the web, on Telegram, or inside your AI agent.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.9-brightgreen.svg" alt="Node >= 22.9">
</p>

---

https://github.com/user-attachments/assets/721a646c-04e7-4618-a527-b43dde64d088

<sub>Music: "Equatorial Complex" Kevin MacLeod ([incompetech.com](https://incompetech.com)), licensed under [Creative Commons: By Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Excerpted, faded and synchronized with this video.</sub>

OpenTutor teaches one short lesson at a time. It asks before it explains, works on
what you keep getting wrong, and brings ideas back days later in a new form.

It ships with 300 courses, from game theory to bread chemistry, and can build a new
one for any topic you name.

## Try it

**[opentutor-gg.vercel.app](https://opentutor-gg.vercel.app)**: browse every
course and answer an example question, no account needed.

Create an account for 10 free lessons and up to 10 free Ask turns, subject to the
shared daily trial budget. Connect your own provider key to keep going after
the trial. Your provider bills you directly. You can delete your account and data at any time
([privacy](https://opentutor-gg.vercel.app/privacy.html)).

## Run it on your computer

You need Node 22.9 or later and a model to teach with: an API key for an AI provider,
a local model through Ollama, or Claude Code.

```bash
git clone https://github.com/LEARNableLabs/opentutor
cd opentutor && npm ci

cp .env.example .env     # then set OPENTUTOR_LLM and your provider's key in .env
npm run web
```

Open http://localhost:3000/learn.html. Your progress is saved on your computer, in
`workspace/`. Lesson text goes to the AI provider you chose.

- **Settings come from `.env`.** `npm run web` loads it if it exists (#470). Variables
  already exported in your shell win over the file. You can instead
  `export OPENTUTOR_LLM=openrouter OPENROUTER_API_KEY=sk-or-...` and skip the file.
- **Other providers:** use `claude-sdk` with `ANTHROPIC_API_KEY`, `openai` with
  `OPENAI_API_KEY`, `gemini` with `GEMINI_API_KEY`, `ollama` for local models, or
  `cli` for Claude Code with no key. Name `gemini` in `OPENTUTOR_LLM`; its key alone
  does not select it.
- **Ollama's default context window** may be too small for long tutor prompts.
  Set `OLLAMA_NUM_CTX` to a larger token count if your machine has enough memory.

**On Telegram:** put `TELEGRAM_BOT_TOKEN` and the same provider settings in `.env`
(the bot reads it), then run `npm run bot`. See
[Telegram on a separate host](docs/deployment.md#telegram-on-a-separate-host).
To answer by [voice message](docs/deployment.md#voice-messages), also set
`GROQ_API_KEY` or `OPENAI_API_KEY`.

**In your AI agent:** run `npx skills add LEARNableLabs/opentutor`, then follow the
guide for [Claude Code](platforms/agents/claude-code/README.md), [Codex](platforms/agents/codex/README.md),
[Antigravity](platforms/agents/antigravity/README.md),
[Claude Web](platforms/claude-web/README.md), [Hermes](platforms/agents/claws/hermes/README.md),
[OpenClaw](platforms/agents/claws/openclaw/README.md), [NemoClaw](platforms/agents/claws/nemoclaw/README.md) or
[NanoClaw](platforms/agents/claws/nanoclaw/README.md).

## How it teaches

A lesson is a short **Socratic dialogue**, not an explanation followed by a quiz.
Each step is a question, and the tutor waits for your answer before going on:

1. **Retrieval practice:** recall a concept from an earlier lesson, chosen because
   it is weak or due for review. Recalling strengthens memory more than re-reading
   does; this is the *testing effect*.
2. **Diagnostic (pretesting):** an open question on today's concept, asked *before*
   it is taught, so the lesson starts from what you actually think.
3. **Follow-up:** a question that pushes you to apply or extend the idea.
4. **Application with self-explanation:** a realistic case, where you say *why*
   the answer holds.

Feedback is **refutational**. Each lesson plan lists the misconceptions to expect,
and when your answer matches one, the tutor names it and corrects it. In
multiple-choice questions, the wrong options are those misconceptions, so a wrong
pick shows which one you hold.

Between lessons, a rules-based **deliberate-practice** check (no AI) reads the
session record and writes directives the next lesson must follow. `REVISIT`
brings a shaky concept back in a different context. `BLOCK` is **mastery
gating**: a concept still shaky after five lessons stops progress, and the next
lesson reviews it. The gate is bounded, not a guarantee: on the web the block
lifts after a retest you pass, but after two reviews in a row the next lesson
goes ahead anyway and the concept stays open for a later retest. Telegram lifts
it after any review.

What runs where:

| | Web | Telegram | AI agent |
|---|---|---|---|
| Socratic steps, refutational feedback, self-explanation | ✓ | ✓ | ✓ |
| Retrieval on weak concepts, mastery gating (`REVISIT`, `BLOCK`) | ✓ | ✓ | by instruction |
| **Spaced repetition** (SM-2 intervals per concept) | | ✓ | by instruction |
| **Interleaving** (the follow-up links a confusable concept from another module) | | ✓ | by instruction |
| **Adaptive difficulty** (harder or easier diagnostics from your accuracy) | ✓ | ✓ | by instruction |
| **Adaptive lesson length** (1, 3–5 or 8–10 minutes) and mid-lesson "skip" / "go deeper" | | ✓ | by instruction |

"By instruction" means the agent follows the method written in the skill, with no
code enforcing it. On the web, "skip" and "go deeper" are not commands: they are
read as an answer.

The design draws on Ericsson's deliberate practice, Roediger and Karpicke's
testing effect, Bjork's desirable difficulties, Chi's self-explanation effect,
Rohrer and Taylor's interleaving studies, and Bloom's two-sigma tutoring result.
None of it has been measured against a control group yet.
[docs/methodology.md](docs/methodology.md) covers each technique, the research
behind it, and where the implementation falls short.

## Where the courses come from

The 300 shipped courses live in [`skills/tutor/domains/`](skills/tutor/domains/),
5 to 78 lessons each (median 27); the website lists them all. They are AI-generated and have
not all been rebuilt or approved by the current pipeline. Their citations and
resource lists have not been systematically verified and can contain invented
or dead links. A working link alone does not establish that it identifies the
cited work or supports the lesson's claims.

For a new topic, OpenTutor searches public sources (arXiv, Semantic Scholar,
OpenAlex, Wikipedia, course syllabi, YouTube and GitHub), plans a course, and has a
second AI pass review it, with up to three build/review rounds (the initial draft
and at most two revisions). Sources can be
unavailable, and a course can remain unapproved after the third round. On the
website and Telegram, five starter lessons are ready straight away while the
full course is built. On the hosted site, new topics need your own OpenRouter
account.

## Host it for others

- **A website anyone can sign up to** (Vercel and Supabase): follow
  [docs/self-deploy.md](docs/self-deploy.md), and run the four migrations in
  `supabase/migrations/` before deploying. Sign-up opens automatically once Supabase
  is configured. The free trial runs on your key, capped at 300 model calls a day
  (`OPENTUTOR_TRIAL_CALLS_PER_DAY`); see
  [free trial and students' own keys](docs/deployment.md#free-trial-and-students-own-openrouter-keys).
- **A small group on one server:** run `npm run host`. The first run writes a
  learner password and a different admin password to `.env`, readable only by you
  (on Windows, which ignores that, restrict the file yourself), and says where they
  are without printing them; later runs reuse them. The
  learner password opens the shared workspace; the admin one opens `/admin.html`,
  where you add students. Each student gets a one-time access token to enter at
  `/login.html` ("Have an existing access token?"), and their own progress. Signing
  in and every lesson send a password or a token, so serve it over HTTPS: put a web
  server such as Caddy or nginx in front. Without a password, OpenTutor only answers the
  computer it runs on.

## Documentation

| Read this | For |
|---|---|
| [docs/methodology.md](docs/methodology.md) | How it teaches, and the research behind it |
| [docs/architecture.md](docs/architecture.md) | How it works: the agents, the lesson flow, the course files |
| [docs/self-deploy.md](docs/self-deploy.md), [docs/deployment.md](docs/deployment.md) | Hosting on Vercel and Supabase, Telegram, local development |
| [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md) | Working on the code: every change gets an issue and a PR, reviewed by CodeRabbit and Codex |

## License

MIT. See [LICENSE](LICENSE).
