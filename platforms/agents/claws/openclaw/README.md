# OpenTutor — Setup Guide

A personalized daily tutor delivered via Telegram and/or Slack, powered by OpenClaw. OpenTutor onboards you, builds a custom curriculum, and delivers bite-sized lessons on a schedule. It uses deliberate practice principles: targets your weak spots, stays in your stretch zone, and adapts based on how you respond.

## What's in the box

OpenTutor is a full agent setup, not just a skill plugin. From the root of this repo:

```
skills/tutor/                     # the skill
  SKILL.md                        # teaching methodology and skill instructions
  references/                     # how to teach: method, delivery, formats, onboarding
  templates/                      # how a new topic's files are generated
  domains/<topic-slug>/           # 293 ready-made topics; new ones are built here too
    curriculum.json               # the lesson sequence
workspace/                        # workspace files
  AGENTS.md                       # agent config (session flow, memory, guardrails)
  IDENTITY.md                     # name, role, vibe
  templates/USER.md               # student profile (blank template)
  templates/progress.json         # initial learning state
openclaw/
  SOUL.md                         # tutor personality for OpenClaw
  cron/jobs.template.json         # scheduled lesson delivery template
```

At runtime the agent keeps its state in the workspace: `tutor/progress.json` (active topics, schedule, history), `tutor/completions.json` (finished lessons), each topic's `learning.md` and `practice-feedback.md` under `tutor/domains/<topic-slug>/`, and `memory/` (daily session notes).

## Prerequisites

- OpenClaw gateway installed and running (`openclaw gateway`)
- An Anthropic API key configured
- For Telegram: a bot token from [@BotFather](https://t.me/BotFather)
- For Slack: a Slack app configured with the gateway

---

## Step 1 — Install skill + workspace

A single command copies everything into place — the skill, workspace files, and an empty directory for memory:

```bash
mkdir -p ~/.openclaw/skills/tutor ~/.openclaw/workspaces/tutor/tutor ~/.openclaw/workspaces/tutor/memory \
  && cp -r skills/tutor/. ~/.openclaw/skills/tutor/ \
  && cp workspace/AGENTS.md workspace/IDENTITY.md workspace/templates/USER.md ~/.openclaw/workspaces/tutor/ \
  && cp openclaw/SOUL.md ~/.openclaw/workspaces/tutor/SOUL.md \
  && cp workspace/templates/progress.json ~/.openclaw/workspaces/tutor/tutor/progress.json
```

> **YAML gotcha:** The `description` field in `SKILL.md` frontmatter must be quoted if it contains `: ` (colon-space), otherwise the YAML parser silently drops the skill. The file in this repo is already fixed.

Enable live skill reloading so future edits are picked up without a gateway restart:

```json5
// ~/.openclaw/openclaw.json
{
  skills: {
    load: { watch: true },
  },
}
```

Edit `USER.md` with the student's name and timezone:

```bash
# Edit ~/.openclaw/workspaces/tutor/USER.md
```

```markdown
- **Name:** Your Name
- **What to call them:** Your Name
- **Timezone:** America/New_York
```

---

## Step 2 — Create a Telegram bot (optional)

1. Open Telegram and start a chat with **[@BotFather](https://t.me/BotFather)**
2. Send `/newbot` and follow the prompts:
   - **Name**: anything (e.g. `My Tutor`)
   - **Username**: must end in `bot` (e.g. `mytutor_bot`)
3. BotFather replies with a token — copy it now: `123456789:ABCdef_ghiJKLmnoPQRstu`
4. *(Recommended)* Send `/setprivacy` → select your bot → choose **Disable** so the bot can read all group messages
5. Paste the token into `~/.openclaw/openclaw.json` under `channels.telegram.botToken` (see Step 3)

---

## Step 3 — Configure the gateway

Add the following to `~/.openclaw/openclaw.json`. Merge carefully with existing keys — do not duplicate `agents`, `channels`, etc.

```json5
{
  agents: {
    // keep your existing defaults block...
    list: [
      {
        id: "tutor",
        name: "OpenTutor",
        skills: ["tutor"],
        workspace: "~/.openclaw/workspaces/tutor",
        model: { primary: "anthropic/claude-opus-4-6" },
      },
    ],
  },

  channels: {
    // keep your existing channels...
    telegram: {
      enabled: true,
      botToken: "PASTE_YOUR_TOKEN_HERE",
      dmPolicy: "pairing",
      groupPolicy: "open",
    },
  },

  bindings: [
    { agentId: "tutor", match: { channel: "telegram" } },
    // add a slack binding too if you want the same agent on slack:
    // { "agentId": "tutor", "match": { "channel": "slack" } }
  ],
}
```

---

## Step 4 — Restart the gateway

The gateway must restart to pick up new channel config and the managed skill:

```bash
openclaw gateway stop
launchctl bootstrap gui/$UID ~/Library/LaunchAgents/ai.openclaw.gateway.plist
```

Or restart via the **OpenClaw macOS menubar app** (stop then start).

Verify both channels are up:

```bash
openclaw channels status
# Telegram default: enabled, configured, running, mode:polling, token:config
```

Verify the skill loaded:

```bash
openclaw skills list | grep tutor
# ✓ ready  tutor  ...  openclaw-managed
```

---

## Step 5 — Pair your Telegram account

1. Open Telegram, DM your bot (any message)
2. Run:

```bash
openclaw pairing list telegram
openclaw pairing approve telegram <CODE>
```

Pairing codes expire after 1 hour.

To skip pairing and lock the bot to your ID only, find your Telegram numeric user ID (visible in `openclaw logs --follow` as `from.id` when you DM the bot), then update the config:

```json5
"telegram": {
  "dmPolicy": "allowlist",
  "allowFrom": [YOUR_NUMERIC_ID]
}
```

---

## Step 6 — Scheduled lesson delivery (cron)

A cron template is provided at `openclaw/cron/jobs.template.json`. To set up scheduled lessons:

1. Generate a UUID: `uuidgen | tr '[:upper:]' '[:lower:]'`
2. Copy the template into your cron config:

```bash
# If you don't have existing cron jobs:
cp openclaw/cron/jobs.template.json ~/.openclaw/cron/jobs.json

# If you already have jobs.json, merge the job entry manually
```

3. Edit `~/.openclaw/cron/jobs.json`:
   - Replace `GENERATE_A_UUID` with the UUID you generated
   - Replace `CHANNEL_NAME` with `telegram` or `slack`
   - Keep `agentId` as the tutor agent's `id` from Step 3 (`tutor`). The job runs in that agent's workspace, where `tutor/progress.json` lives; OpenClaw refuses to run a cron job with no resolvable agent
   - Adjust the cron expression (`0 9,13,19 * * *` = 9am, 1pm, 7pm daily)
   - Adjust the timezone

Duplicate the job entry if you want delivery on multiple channels (each needs a unique ID).

The gateway watches `jobs.json` for changes — no restart needed after editing.

---

## File layout (running)

| Path                                                        | Purpose                                          |
| ----------------------------------------------------------- | ------------------------------------------------ |
| `~/.openclaw/skills/tutor/SKILL.md`                         | Skill instructions (teaching methodology)        |
| `~/.openclaw/workspaces/tutor/AGENTS.md`                    | Agent config — session flow, memory, guardrails  |
| `~/.openclaw/workspaces/tutor/SOUL.md`                      | Tutor personality                                |
| `~/.openclaw/workspaces/tutor/IDENTITY.md`                  | Name, role, vibe                                 |
| `~/.openclaw/workspaces/tutor/USER.md`                      | Student profile (updated by the tutor over time) |
| `~/.openclaw/workspaces/tutor/tutor/progress.json`          | Active topics, schedule, lesson history          |
| `~/.openclaw/skills/tutor/domains/<topic>/curriculum.json`  | Per-topic lesson plan (ready-made or built)      |
| `~/.openclaw/workspaces/tutor/tutor/completions.json`       | Which lessons are finished                       |
| `~/.openclaw/workspaces/tutor/tutor/domains/<topic>/learning.md` | Last lesson on a topic, read at resume      |
| `~/.openclaw/workspaces/tutor/tutor/domains/<topic>/practice-feedback.md` | Directives for the next lesson     |
| `~/.openclaw/workspaces/tutor/memory/YYYY-MM-DD.md`         | Daily session notes, and any lesson in flight    |
| `~/.openclaw/workspaces/tutor/MEMORY.md`                    | Curated long-term memory (created over time)     |
| `~/.openclaw/agents/tutor/sessions/`                        | Conversation history per channel session         |
| `~/.openclaw/cron/jobs.json`                                | Scheduled delivery jobs                          |

Progress, curricula, and memory are **shared across channels** — a lesson completed on Slack is marked done for Telegram too.

---

## How lessons run

The method lives in the installed skill, not in this guide: `SKILL.md`, and `references/lesson-loop.md` for what the agent reads, asks, decides and writes in each lesson. The workspace `AGENTS.md` sends the agent there.

- A lesson is a Socratic conversation (retrieval → diagnostic → follow-up → application) whose length adapts to the student.
- A new session resumes from `practice-feedback.md`, `learning.md` and `completions.json`. A lesson opened by a cron run is picked up from the note in `memory/`.
- The student can say `skip` or `go deeper` at any point.

Upgrading an existing install: copy `skills/tutor/.` over the installed skill again, then compare your workspace `AGENTS.md` and `~/.openclaw/cron/jobs.json` with the current `workspace/AGENTS.md` and cron template. Neither is overwritten for you by `node scripts/setup.js`.

---

## In-chat commands

The bot responds to natural language. Key phrases from the skill:

| Say                | Effect                                    |
| ------------------ | ----------------------------------------- |
| `next lesson`      | Deliver the next lesson now               |
| `quiz me`          | Ad-hoc review of recent material          |
| `skip` / `move on` | End the current lesson, record it, move on |
| `go deeper`        | Add an example and a scaffolding question |
| `I'm stuck on X`   | Deep dive into that concept               |
| `show my progress` | Summary of where you are                  |
| `add topic: X`     | Start a new curriculum                    |
| `pause` / `resume` | Toggle scheduled delivery                 |
| `/model sonnet`    | Switch to Sonnet for lighter sessions     |
| `/reset`           | Start a fresh session (loads skill fresh) |

---

## Troubleshooting

**Skill not loading (`After skill filter: (none)`):**

- Check `~/.openclaw/skills/tutor/SKILL.md` exists
- Validate YAML frontmatter: `description` must be quoted if it contains `: `
- Run: `openclaw skills list | grep tutor`
- If missing, restart the gateway

**Bot introduces itself as a generic AI (not a tutor):**

- The workspace files are missing or still have the generic defaults — copy the templates from `workspace/`
- The session has a stale skill snapshot — delete `~/.openclaw/agents/tutor/sessions/sessions.json` and all `.jsonl` files in that directory, then send a new message
- After any workspace file change, clear sessions to force a fresh system prompt

**Cron job timing out:**

- The cron payload should short-circuit when `active_topics` is empty — check the payload matches the template
- Reduce `thinking` to `"low"` or shorten the prompt
- Check `~/.openclaw/cron/jobs.json` → `state.lastError` for details

**Telegram not showing in `openclaw channels status`:**

- Config changes to `channels.telegram` always require a full gateway restart (not a hot reload)
