# OpenTutor — NemoClaw Setup Guide

OpenTutor as a skill for NemoClaw. The tutor runs inside NemoClaw's agent runtime and delivers lessons over Telegram, Slack, or other configured channels.

## Prerequisites

- NemoClaw installed and configured (`~/.nemoclaw/`)
- An Anthropic API key

---

## Step 1 — Install skill + workspace

```bash
node scripts/setup.js
```

Select **NemoClaw** when prompted. The script copies the skill and workspace templates into `~/.nemoclaw/` and registers the tutor agent in `~/.nemoclaw/nemoclaw.json`.

Or manually:

```bash
mkdir -p ~/.nemoclaw/skills/tutor ~/.nemoclaw/workspaces/tutor/tutor ~/.nemoclaw/workspaces/tutor/memory \
  && cp -r skills/tutor/. ~/.nemoclaw/skills/tutor/ \
  && cp workspace/AGENTS.md workspace/SOUL.md \
     workspace/IDENTITY.md workspace/templates/USER.md \
     ~/.nemoclaw/workspaces/tutor/ \
  && cp workspace/templates/progress.json ~/.nemoclaw/workspaces/tutor/tutor/progress.json
```

Edit `USER.md` with the student's name and timezone:

```markdown
- **Name:** Your Name
- **What to call them:** Your Name
- **Timezone:** America/New_York
- **Educational level:** undergrad
```

---

## Step 2 — Create a Telegram bot (optional)

1. Open Telegram and start a chat with **[@BotFather](https://t.me/BotFather)**
2. Send `/newbot`, follow the prompts:
   - **Name**: anything (e.g. `My Tutor`)
   - **Username**: must end in `bot` (e.g. `mytutor_bot`)
3. BotFather replies with a token — copy it: `123456789:ABCdef_ghiJKLmnoPQRstu`
4. *(Recommended)* Send `/setprivacy` → select your bot → **Disable** (lets it read group messages)
5. Paste the token into `~/.nemoclaw/nemoclaw.json` under `channels.telegram.botToken` (see Step 3)

---

## Step 3 — Configure the gateway

Add to `~/.nemoclaw/nemoclaw.json`:

```json5
{
  agents: {
    list: [
      {
        id: "tutor",
        name: "OpenTutor",
        skills: ["tutor"],
        workspace: "~/.nemoclaw/workspaces/tutor",
        model: { primary: "anthropic/claude-opus-4-6" },
      },
    ],
  },

  channels: {
    telegram: {
      enabled: true,
      botToken: "PASTE_YOUR_TOKEN_HERE",
    },
  },

  bindings: [
    { agentId: "tutor", match: { channel: "telegram" } },
  ],
}
```

---

## Step 4 — Schedule daily lessons

A cron template is at `platforms/agents/claws/openclaw/cron/jobs.template.json`. Its prompt names OpenClaw's folder, so rewrite that path as you copy it:

```bash
# If you already have jobs.json, merge the job entry manually instead
mkdir -p ~/.nemoclaw/cron \
  && sed 's#~/\.openclaw/#~/.nemoclaw/#g' platforms/agents/claws/openclaw/cron/jobs.template.json > ~/.nemoclaw/cron/jobs.json
```

Then replace `GENERATE_A_UUID` and `CHANNEL_NAME`, and adjust the timezone and schedule.

---

## How lessons run

The method lives in the installed skill, not in this guide: `SKILL.md`, and `references/lesson-loop.md` for what the agent reads, asks, decides and writes in each lesson. The workspace `AGENTS.md` sends the agent there.

- A lesson is a Socratic conversation (retrieval → diagnostic → follow-up → application) whose length adapts to the student.
- A new session resumes from `practice-feedback.md`, `learning.md` and `completions.json`. A lesson opened by a cron run is picked up from the note in `memory/`.
- The student can say `skip` or `move on` to end a lesson, or `go deeper` for an example and a scaffolding question.

Upgrading an existing install: copy `skills/tutor/.` over the installed skill again, then compare your workspace `AGENTS.md` and cron job with the current `workspace/AGENTS.md` and cron template. Neither is overwritten for you by `node scripts/setup.js`.

---

## File layout (running)

| Path | Purpose |
|---|---|
| `~/.nemoclaw/skills/tutor/SKILL.md` | Tutor teaching instructions |
| `~/.nemoclaw/workspaces/tutor/AGENTS.md` | Session boot instructions |
| `~/.nemoclaw/workspaces/tutor/USER.md` | Student profile |
| `~/.nemoclaw/workspaces/tutor/IDENTITY.md` | Tutor identity |
| `~/.nemoclaw/workspaces/tutor/SOUL.md` | Teaching style |
| `~/.nemoclaw/workspaces/tutor/tutor/progress.json` | Active topics, schedule, history |
| `~/.nemoclaw/skills/tutor/domains/<topic>/curriculum.json` | Per-topic lesson plans |
| `~/.nemoclaw/workspaces/tutor/tutor/completions.json` | Which lessons are finished |
| `~/.nemoclaw/workspaces/tutor/tutor/domains/<topic>/learning.md` | Last lesson on a topic, read at resume |
| `~/.nemoclaw/workspaces/tutor/tutor/domains/<topic>/practice-feedback.md` | Directives for the next lesson |
| `~/.nemoclaw/workspaces/tutor/memory/` | Daily session notes, and any lesson in flight |
