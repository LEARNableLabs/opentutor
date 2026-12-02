# OpenTutor — Antigravity Setup Guide

Run OpenTutor inside Antigravity, Google's agent harness (the `agy` CLI and the
Antigravity IDE), as an agent skill. Antigravity provides the agent, the model and the
filesystem. OpenTutor provides the curricula and the teaching method.

Antigravity reads Agent Skills in the standard `SKILL.md` format, so the tutor skill runs
unchanged (#350).

## Prerequisites

- Antigravity installed, with `agy` on your `PATH`
- A model it can use: sign in with your Google account when `agy` first starts. Run
  `agy models` to see which models your account offers.
- Node 22.9 or later, to run the setup script

## Step 1 — Install the skill into a project

Make a folder for your learning, and run the setup script from inside it:

```bash
mkdir ~/learning && cd ~/learning && git init
node /path/to/opentutor/scripts/setup.js      # choose Antigravity
```

This writes:

| Path | What it is |
|---|---|
| `.agents/skills/tutor/` | The tutor skill and its 300 shipped curricula |
| `.agents/skills/tutor-onboarding/` | The first-run onboarding skill |
| `.tutor/` | Your profile (`USER.md`), progress and session memory |
| `AGENTS.md` | The boot instructions Antigravity reads at the start of every session |

Antigravity finds project skills in `.agents/skills/` and always reads `AGENTS.md` from
the working directory up to the repository root, so nothing else needs configuring.
The `git init` marks the folder as the root.

Only project installs are supported. Antigravity also reads skills from folders in your
home directory, but OpenTutor has not been verified there, and the setup script refuses
a global Antigravity install.

## Step 2 — Start learning

Start `agy` in the folder and ask for a lesson:

```
> Start a lesson on auction theory
```

Or call the skill directly with `/tutor`, then use its commands:

```
> /tutor
> /add quantum computing
> /next
```

On the first run the onboarding skill asks about your goals and level, and writes
`.tutor/USER.md`.

## Check the install

From the learning folder:

```bash
agy --print="List your skills, and what AGENTS.md tells you to do at the start of a session."
```

It should list `tutor` and `tutor-onboarding`, and name `SKILL.md`, `.tutor/USER.md`,
`.tutor/tutor/progress.json` and `.tutor/memory/`.

## Print mode and permissions

In print mode (`agy --print="..."`), Antigravity cannot ask you to approve a tool, so it
quietly refuses any tool that needs approval and still exits 0. A lesson needs to read and
write files in the folder. Pass a permission for this run only, rather than editing your
global settings:

```bash
agy --settings '{"permissions":{"allow":["read_file(/home/you/learning)"]}}' --print="..."
```

The prompt must be attached to the flag (`--print="..."`). `-p --mode plan "..."` takes
`--mode` as the prompt. Interactive sessions ask for approval as usual.

## Session continuity

Each session starts cold. Continuity comes from the files under `.tutor/`, which the
skill reads at the start of a session and writes at the end:

| File | Holds |
|---|---|
| `.tutor/tutor/progress.json` | Active topics, lessons completed, schedule |
| `.tutor/memory/YYYY-MM-DD.md` | What happened in each day's session |
| `.tutor/tutor/domains/<slug>/learning.md` | What was taught, what you got right and wrong, where it stopped |
| `.tutor/tutor/domains/<slug>/practice-feedback.md` | Directives for the next lesson (BLOCK, BUMP, DROP, VARY, REVISIT, GOAL) |

The shipped curricula under `.agents/skills/tutor/domains/` are read-only reference data.
Nothing a student does is written there.

## Limits

- **No scheduled lessons yet.** Antigravity has scheduled automations, but OpenTutor
  doesn't set one up. Start a session when you want a lesson, or use the Telegram bot for
  daily pushes.
- **New topics are built by the agent itself**, following the skill's method. The
  multi-agent Builder/Critic pipeline in `lib/core/` runs on the web app and the bot,
  not inside Antigravity.
- Verified on 2026-11-30 with `agy` in print mode: both skills are found, and the boot
  instructions are followed. A full lesson in the IDE has not been tested yet.
