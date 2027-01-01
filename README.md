<p align="center">
  <img src="assets/logo/opentutor-hero-512.png" alt="OpenTutor" width="96">
</p>

<h1 align="center">OpenTutor</h1>

<p align="center">
  <strong>Make elite education ordinary.</strong><br>
  An agentic personal tutor that asks before it explains — on the web, on Telegram, or inside your AI agent.
</p>

---

OpenTutor turns any subject into short Socratic dialogues paired with adaptive **concept cards** and **spaced repetition**. It ships with **300 ready-made courses** — from game theory and thermodynamics to bread chemistry and Viking navigation — and can build a new course for any topic you name.

**Try it live:** [opentutor-gg.vercel.app](https://opentutor-gg.vercel.app)

## How it teaches

- **Active recall first:** every lesson opens with a concrete scenario or prediction before lecturing.
- **Refutational feedback & concept cards:** answers are graded against common misconceptions, followed by a concise worked mental model and key takeaways.
- **Spaced repetition (SM-2):** weak and older concepts return days later in fresh transfer scenarios, not rote flashcards.
- **Adaptive pacing:** difficulty, scaffolding, and depth adjust automatically to how you answer.

## Quick start

Requires **Node 22.9+** and an AI provider key (OpenRouter, Anthropic, OpenAI, Gemini, local Ollama, or Claude Code).

```bash
git clone https://github.com/LEARNableLabs/opentutor
cd opentutor && npm ci
cp .env.example .env   # set OPENTUTOR_LLM and your provider key
npm run web
```

Open `http://localhost:3000/learn.html`.

- **Telegram:** add `TELEGRAM_BOT_TOKEN` to `.env` and run `npm run bot`.
- **AI agents (Claude Code, Codex, Antigravity, OpenClaw, Hermes):**

  ```bash
  npx skills add LEARNableLabs/opentutor
  ```

## Docs

- [docs/methodology.md](docs/methodology.md) — learning science and pedagogical design
- [docs/architecture.md](docs/architecture.md) — multi-agent curriculum pipeline and lesson engine
- [docs/deployment.md](docs/deployment.md) & [docs/self-deploy.md](docs/self-deploy.md) — web hosting, Telegram, and self-deployment

## License

MIT — see [LICENSE](LICENSE).
