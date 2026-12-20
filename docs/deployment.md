# OpenTutor Deployment Guide

Vercel hosts the web UI and its API. Telegram runs separately on an always-on host; Claw and Hermes integrations run in their own agent environments using the portable skill.

## Step 1 — Create a Supabase project

Create a project at [Supabase](https://supabase.com). In its SQL Editor, run every file in `supabase/migrations/` in numeric order. The current migrations are:

1. `001_initial_schema.sql` — base tables.
2. `002_scope_rls_to_service_role.sql` — restrict policies to the service role.
3. `003_partition_kv_by_student.sql` — partition runtime KV and memory by student.
4. `004_runtime_state_off_disk.sql` — persist completion, domain files and generated curricula in Postgres.
5. `005_compare_and_set_kv.sql` — let the service role save progress only if the stored value still matches.
6. `006_model_calls.sql` — record model usage metadata in a service-role-only table.
7. `007_learning_events.sql` — record server-side learning activity in a service-role-only table.

Check that table policies grant access to `service_role`, not `public`. Copy the project URL and server-side secret key from Settings → API. Both `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_SECRET_KEY` are accepted. Never expose either key in browser code.

Apply migration 007 before deploying #299 so account deletion can erase learning events. SQLite creates its table when the local server starts. The server records lesson and review outcomes, answer method and timing, topic activity, and web sessions. A lesson left idle for 30 minutes counts as abandoned and its next lesson request records the outcome. Aggregate reporting also counts idle attempts from students who never return. Session days use UTC. The admin page displays totals and return rates without exposing individual learning-event records. Event writes may be lost during a database outage while lessons and sign-in continue.

## Step 2 — Deploy the web app to Vercel

Import your GitHub fork into [Vercel](https://vercel.com), then configure:

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY` | Server-side database credential |
| `OPENTUTOR_PASSWORD` | Shared web password. Required on Vercel unless accounts are configured |
| `OPENTUTOR_ADMIN_PASSWORD` | Separate password for `/admin.html`, if provisioning students |
| `OPENTUTOR_KEY_SECRET` | Independent secret for encrypting newly saved student provider keys |
| `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, or `OPENAI_API_KEY` | At least one LLM credential |
| `CRON_SECRET` | Authorizes the daily keep-alive and review reminders below. Any long random string; Production only |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Optional: browser review reminders (#593). Generate a pair once with `npx web-push generate-vapid-keys` |
| `VAPID_SUBJECT` | Optional: a `mailto:` or `https:` contact for push services, sent with every reminder |

Click Deploy. Open the deployment URL, enter the web password, and select a topic. `/admin.html` uses the separate admin password. Provisioned students sign in using their individual access tokens; see Student sign-in below.

Set every row except `SUPABASE_URL` for **Production only**. The Vercel GitHub integration builds a preview of each pushed branch, and a preview holding the server-side database key runs that branch's code against the production database. Without these secrets a preview serves the public pages and refuses everything else, which is enough to check a branch (#346).

Pushes to `main` deploy to production on their own. `scripts/deploy-vercel.js` deploys without a push, for a local tree or a redeploy.

### Keeping a free Supabase project awake

A free-tier Supabase project pauses after about a week without activity. It can be restored from the dashboard for up to a year after that ([Supabase](https://supabase.com/docs/guides/platform/free-project-pausing)). A paused project's hostname stops resolving: sign-in, progress and lessons for signed-in students fail, while the landing page and catalog still look healthy. `vercel.json` schedules a daily cron at `/api/keepalive` (served by the catalog function), which makes one read and prunes expired model usage records. Supabase calls a few requests a day usually enough, not a guarantee, so this lowers the risk of a pause rather than ruling it out. It answers 503 until `CRON_SECRET` is set, and 401 to any request without `Authorization: Bearer $CRON_SECRET`, which Vercel sends with each cron call. Check it under the project's Settings → Cron Jobs. A paid Supabase plan does not pause. Keep the cron for pruning on days without model traffic.

### Review reminders (#593)

With `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` set, the learn page's Account panel offers **Remind me when ideas are ready to review**. Turning it on asks the browser for notification permission and saves its push subscription, with its time zone, in the student's own store. The unnamed store keeps an index row, `push_sub:<id>`, naming the subscription by a hash of its endpoint, with the day the last reminder went out. A daily cron at `/api/reminders` (14:00 UTC, served by the catalog function, behind the same `CRON_SECRET` as keep-alive) sends each subscriber one notification on a day when a concept is due, counted on the student's own date. Each send is claimed first with a compare-and-set on that row, so overlapping runs send once, and a send the push service refuses releases the claim for the next run; one that gets no answer (a timeout or a dropped connection) keeps it, since it may have been delivered. Each push request times out after 10 seconds, eight students are handled at a time, and the cron starts no one after 40 seconds: the rest wait for the next run, which starts from a different student each day. A subscription its push service reports gone (404 or 410) is marked retired: the Account panel says so, and turning reminders on again replaces it. The job never deletes an index row; it skips a student who is gone or disabled, and sends only when the row names the subscription the student's store holds. Every save and removal ends by pointing the row at what is saved, re-reading the store on each compare-and-set attempt, so overlapping changes settle on what is really saved. Each save also carries a new revision that the row copies, so a compare-and-set from an earlier save fails even when the same subscription was saved again in between, and a late write the row never accepted gets nothing sent to it. Decommissioning an account removes the row inside the same locked step that checks the wipe's claim and clears the student's state (`finish_account_wipe`, migration 012), so a wipe displaced by a retry can't delete the row of an account that was re-enabled and subscribed again. The cron's 40-second budget counts from the start of the request, setup included, and is checked before each claim; a claim made just inside it still has its send's 10-second timeout and about 10 seconds more before the function's 60-second limit. If the function is cut off anyway between a claim and its send, that student gets no reminder that day. A student has one reminder subscription, so turning reminders on in another browser moves them there. Turning them off removes the subscription and leaves the row with only that day, so off and on again can't send a second reminder that day. Signing out turns them off when that browser holds them and drops the browser's subscription, so the next person on a shared browser doesn't get them. The removal names this browser's endpoint, so a subscription another browser saved meanwhile stays, and an opt-in still pending on this browser is stopped or undone, including one that finishes after the sign-out failed. Once logout succeeds, the browser drops the subscription it holds, including one another tab made while this one was signing out, unless someone who has signed in since on another tab saved it; the check waits at most a second. A reminder still on screen is closed too. A failed sign-out cancels an opt-in it caught and re-enables the switch, and a save whose answer is lost unsubscribes the browser. The browser unsubscribes before the server is asked, so a failed request can't leave it subscribed, and sign-out waits at most 5 seconds for the rest. Reminders are for accounts and the single-user install (#625). A legacy access-token (`otst_`) login has no workspace generation to fence its writes, so a save still in flight could land after the student was removed and the id provisioned again, or after the browser turned reminders off. Legacy logins therefore can't turn reminders on: the switch shows off and disabled, with a message to sign in with an account, and the server refuses their save with 403. The daily job skips every legacy student, including a subscription an earlier version saved, and turning off still works so that one can be removed; provisioning a removed legacy id clears any reminder state left from before. Turning them on after the VAPID keys change replaces the browser's old-key subscription, and so does turning them on over a subscription this student hasn't saved (one left by someone whose session ended on that browser without signing out), so a browser never receives two students' reminders. Subscription endpoints are accepted only on the browsers' push services, so the server never posts anywhere else. The standalone server runs the same job hourly and sends from 9:00 in each student's time zone. Keep the key pair once it's in use: a new public key invalidates every existing subscription. Email reminders wait for an email sender (#133).

Do not configure a Telegram token or webhook secret in this Vercel project. The Telegram webhook endpoint and registration script have been removed (#120).

### LLM selection

Set `OPENTUTOR_LLM` to `claude-sdk`, `openrouter`, `openai`, `ollama`, `cli`, or `gemini` to override detection. Without it, keys are checked in this order: Anthropic, OpenRouter, OpenAI. Gemini is never detected: set `OPENTUTOR_LLM=gemini` and `GEMINI_API_KEY`. Use a remote API backend on Vercel; `cli` and a local Ollama server require a suitable local environment.

On OpenRouter, both roles default to `deepseek/deepseek-v4.1-flash-1017`, a dated snapshot (#538; both defaults live in `lib/adapters/openrouter-models.js`). Before #538 both roles ran `deepseek/deepseek-v4.1-flash` (#239), and a lesson is four or five model calls (a plan, then three or four answers: the fourth is the retrieval check, asked only when a concept is due for review) at about $0.0009 each, measured on production, so about $0.0036 to $0.0045 a lesson. Set `OPENROUTER_STRONG_MODEL` / `OPENROUTER_CHEAP_MODEL` to change them everywhere at once (lessons, pipeline, bot, cost report and simulations), for example to `anthropic/claude-sonnet-5` / `anthropic/claude-haiku-4.5`, at roughly an order of magnitude more per lesson. `npm run web` prints the models it runs on. A fixed-judge eval (#542: GPT-5.4 judge, n=12) scored Flash 1017 for both roles 3.70, Claude Sonnet 5 as strong with Flash 1017 as cheap 3.95 (accuracy 3.67 → 4.25, about 2¢ a lesson), Sonnet for both 3.83, and `thinkingmachines/inkling-2-mini` as cheap 2.91, with resource links in only 5 of 12 lessons.

Production (checked 2026-09-30) runs on OpenRouter: `OPENTUTOR_LLM` and `OPENTUTOR_PIPELINE_LLM` are `openrouter`, and both model variables are set to `deepseek/deepseek-v4.1-flash` in Production, Preview and Development. Those explicit values override the #538 defaults: update or remove them in Vercel to move production. Students' own keys use the same models.

`OPENTUTOR_PIPELINE_LLM` can select a separate generation backend. Custom topics use a durable two-phase build: five starter lessons first, then a queued planner, builder and critic. Existing curricula activate immediately without a generation call.

### Durable custom-topic builds

The deployment uses [Vercel Queues](https://vercel.com/docs/queues/quickstart) with the pinned `@vercel/queue` SDK. `vercel.json` registers the private `api/build-topic.js` consumer on `opentutor-curriculum`, with a 300-second function limit. Producer and consumer both use `iad1`; change both the deployment region and `api/_lib/topic-queue.js` together if relocating. Queue authentication uses Vercel's deployment identity, so there is no extra queue secret to configure. Queues is currently a beta Vercel service; verify availability for your team.

`POST /api/add-topic` awaits queue acceptance before preparing starter lessons. It returns `200` with usable lessons, or `202` with a saved build to poll at `GET /api/topic-build?slug=...`. `GET /api/topic-build` lists the authenticated student's builds so the browser can recover after reload. A queue or storage scheduling error returns `503` and leaves the topic out of active progress until lessons exist.

Generated web curricula, domain assets and stage checkpoints are saved together under student-scoped `generated_topic:<slug>` KV rows. Conditional updates fence duplicate deliveries and expired workers; retries resume the last saved stage. Each stage gets three attempts before the UI offers Retry. Five starter lesson identities stay stable when the full curriculum arrives, preserving completed and in-flight lessons. After three critique rounds, a curriculum can finish with outstanding review feedback, which the UI displays.


The admin Students page and `npm run cost` report up to 90 days of model usage.
The command uses the same Supabase environment variables as Vercel, or the
local SQLite database under `OPENTUTOR_DATA_DIR` when run for a local install.
Update the USD token rates in `lib/core/cost-report.js`. The lesson average
divides estimated plan and turn spend by actual completions in the recorded
period. The trial summary pairs estimated spend with the current UTC day's
claimed call slots and configured cap.

## Step 3 — Verify the deployment

- Open Topics and activate an existing curriculum.
- Complete a lesson, refresh, and verify progress persists.
- Add a new custom topic, start a starter lesson, then reload. Verify the full curriculum eventually appears and completed lessons remain completed. Inspect the private build function and queue logs if it stalls.
- An unauthenticated API request should return `401`; a deployment missing its web password returns `503`.
- A topic with no curriculum returns a missing-curriculum message, not a completion message.
- The retired Telegram endpoint must not process updates.

The 300 shipped curricula are read-only content included in the deployment. Runtime state belongs in Supabase. Pushes to `main` trigger Vercel deployments; run newly added database migrations before deploying code that needs them.

### Production smoke and rollback (#296)

**Production smoke** in GitHub Actions runs after Vercel reports a successful Production deployment. It checks the deployed homepage, catalog against the shipped-course manifest, the learner page and its Content Security Policy, and JSON 401 refusals for the profile, progress, and chat routes. The chat request carries an empty body, which cannot run a model or record a chat signal. The browser journey in CI exercises the signed-in learner flow with a deterministic provider.

Vercel protects the deployment-specific URL that GitHub receives. Enable Protection Bypass for Automation in the Vercel project's Deployment Protection settings and add its value as the GitHub Actions repository secret `VERCEL_AUTOMATION_BYPASS_SECRET`. The job sends it in a Vercel request header without authenticating to OpenTutor. Until the secret is set, the job checks the public production alias (`PRODUCTION_URL` repository variable, default `https://opentutor-gg.vercel.app`) instead, and says so in a notice; that alias may lag a deployment by a few seconds. [Vercel automation setup](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

1. If **Production smoke** fails, open the job log in Actions to find the route and failed assertion. Check the matching deployment and repeat the probe against the public production origin with `node scripts/web/deployment-smoke.js https://opentutor-gg.vercel.app`. If only the deployment URL fails with a protection challenge, check the bypass secret and rerun the job.
2. If production is broken, open the project overview in Vercel. Select **Instant Rollback** on the Production Deployment tile, choose the previous known-good deployment, verify the domains and database compatibility, and confirm. Vercel rolls back routing and the build's configuration. Database migrations require a separate recovery decision. [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback)
3. Recheck the public production origin and use the restored revision’s catalog manifest for the count. Once a fixed deployment passes verification, use **Undo Rollback** to promote it and restore automatic production deployment.

Before merging learner-facing changes, require the **browser-journey**, **test**, and **lint** CI checks and resolve CodeRabbit and Codex findings. Production smoke runs after deployment.

### Real-model student personas (#296)

Run **Student personas** from the Actions tab on `main` and choose a synthetic student. Each run evaluates one lesson through the same lesson handler as the web app. It allows up to 24 model requests total, with an input-size cap per request and output token caps of 2,048 for the tutor and 128 for the persona. Transcripts, including partial transcripts on failures, are retained for 14 days.

The job skips when the repository secret `STUDENT_PERSONAS_OPENROUTER_API_KEY` is absent. Use a dedicated OpenRouter key with its own credit limit to bound dollar spend across dispatches. The workflow uses the key solely for the DeepSeek tutor and Claude persona.

### Web voice input

The lesson answer field and the chat field have a microphone button where the browser offers the Web Speech API (`SpeechRecognition` or `webkitSpeechRecognition`). It needs `https` or `localhost`, and is hidden otherwise. The words are written into the field for the student to check and send; nothing is sent automatically. There is nothing to configure, and OpenTutor's server receives only the text the student sends.

Recognition belongs to the browser, and many browsers send the audio to a vendor's service: [MDN names Chrome](https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API) as one that does. Safari uses the engine behind Siri and Dictation. Firefox does not offer the API by default, so it shows no button. Some Chromium-based browsers show the button but cannot reach a speech service; the student is told so and can type. Tell students this before offering the tutor where audio must not leave the device.

## Telegram on a separate host

Use an always-on machine with Node 22.9 or newer:

```bash
npm ci
# Configure TELEGRAM_BOT_TOKEN and an LLM backend on this machine.
TELEGRAM_MODE=polling npm run bot
```

Set `TELEGRAM_CHAT_ID` for scheduled daily lessons. Keep this process running using your host's process manager. See `.env.example` for bot options.

When the bot starts it sets its Telegram description and short description, and sends the owner's private chat an intro card: who the tutor is, the open lesson or the next one, reviews due, and buttons to carry on (#623). A new version always sends it; the same version at most once every six hours, so a restart loop can't flood the chat; the last greeting is kept in `workspace/tutor/intro-greeting.json`, never in `progress.json`. It is skipped while the owner has paused with `/pause`, and never goes to a group or a scoped student. A returning student's `/start` shows the same card, built from saved state with no model call.

### Owner dev mode (#479, #510)

On a Linux host with Bubblewrap, Git and the selected CLI on `PATH`, set `BOT_DEV_MODE=1`,
set `TELEGRAM_CHAT_ID` to the owner's positive private chat ID, and choose `BOT_DEV_ENGINE=claude`
or `BOT_DEV_ENGINE=codex`. Send `[dev]` in the private chat to enter and `[/dev]` to leave. Each run
starts from a private snapshot of the source checkout's local `main`.

`BOT_DEV_ANTHROPIC_API_KEY` (Claude) or `BOT_DEV_OPENAI_API_KEY` (Codex) takes precedence.
With the selected key unset, sign in using `claude auth login` or `codex login` as the OS
user that runs the bot. The bot looks for file-backed credentials in `~/.claude/.credentials.json`
(or the directory named by `CLAUDE_CONFIG_DIR`), legacy auth in `~/.claude.json`, or
`~/.codex/auth.json` (or the directory named by `CODEX_HOME`). Codex ChatGPT login also
requires `openssl` on `PATH` and supports workspaces served by the default ChatGPT route.

The sandbox's private home contains a read-only synthetic login so the CLI can select its
authentication mode. The host broker applies the real credential to requests to the
selected model provider and rejects GitHub publications containing known credentials.
Refresh tokens, OS keyrings, the host home and the bot's repo `.env` stay outside the sandbox.
Refresh an expired login in the host CLI before retrying.

### Voice messages

The bot transcribes Telegram voice messages and treats them as typed text in lessons, chat and onboarding. It shows the student what it heard, then replies to it; a student who was misheard types the correction as their next message. Voice does not run slash commands. Web voice input is separate and needs none of the settings below (see [Web voice input](#web-voice-input)).

Set one key on the bot host:

| Variable | Service | Default model (override) |
|---|---|---|
| `GROQ_API_KEY` | Groq Whisper, used first when both keys are set | `whisper-large-v3-turbo` (`GROQ_TRANSCRIBE_MODEL`) |
| `OPENAI_API_KEY` | OpenAI Whisper, at `OPENAI_BASE_URL` if set | `whisper-1` (`OPENAI_TRANSCRIBE_MODEL`) |

`WHISPER_BACKEND=groq|openai` forces one. Local Whisper is not supported. With no usable key, the bot tells each chat once (until it restarts) that voice isn't available.

- OpenAI has announced that `whisper-1` shuts down on 26 February 2027. Set `OPENAI_TRANSCRIBE_MODEL` to its replacement before then, or use Groq.
- `OPENAI_API_KEY` also selects the lesson backend when `OPENTUTOR_LLM` is unset and no Anthropic or OpenRouter key is present. Set `OPENTUTOR_LLM` if you add it only for voice.
- Recordings go to the chosen service, which may charge for them. Messages are limited to 5 minutes and 5 MB, with the length measured from the audio itself, so only Ogg/Opus recordings (what Telegram apps record) are accepted; there is no daily cap, so set `TELEGRAM_CHAT_ID` to keep other chats from spending your quota.
- The bot does not save audio or log audio or transcript text. The transcript is kept in the session history like a typed message.
- Telegram Premium's voice-to-text is not used: the Bot API does not give bots a transcript.

If this bot was previously registered with the retired webhook, unset `TELEGRAM_MODE` or set it to `polling` in the bot host environment, remove `TELEGRAM_WEBHOOK_URL`, and remove the registration before polling:

```bash
curl -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteWebhook"
```

This preserves pending updates; it does not request `drop_pending_updates`. Remove obsolete Telegram variables from the Vercel project's environment settings after migrating.

## Claw and Hermes

Follow the platform guides in `openclaw/`, `nanoclaw/`, `nemoclaw/`, or `hermes/`. These are portable skill integrations hosted by the corresponding agent environment. No Claw or Hermes runtime is deployed by `vercel.json`.

## Troubleshooting

**Shared password sign-in fails.** Verify `OPENTUTOR_PASSWORD` is set in the intended Vercel environment, then redeploy. Admin access requires its own password.

**Progress does not save:** Check Supabase credentials and confirm every migration ran. Inspect function logs for database errors.

**No topics:** Check that `skills/tutor/domains/` is included in the deployed project.

**Custom topic stalled:** Check the queue trigger, matching regions, Supabase access, and pipeline LLM configuration. A failed build offers Retry; starter lessons remain available. Queue messages are retained for seven days, so re-add a topic to resume it after a longer outage.

**Telegram polling conflicts:** Stop any second bot process, set `TELEGRAM_MODE=polling`, and remove the old webhook registration before starting the standalone bot.

## Local web development

```bash
npm ci
npm run web          # http://localhost:3000
npm run web:test     # isolated runtime state
```

`npm run web` loads `.env` when it exists (#345, #470); a bare `node scripts/web/server.js` does not, so export the variables or add `--env-file-if-exists=.env`. Variables already set in the shell win over the file. `npm run bot` and `npm run host` read `.env` themselves.

`OPENTUTOR_PORT` and `OPENTUTOR_HOST` select the local listener. `OPENTUTOR_DATA_DIR` redirects local runtime state. Without `OPENTUTOR_PASSWORD`, the standalone server answers only direct connections from its own computer: a loopback address and `Host`, with no proxy forwarding headers. Anything else gets a 403 (#221). To serve a group, run `npm run host`: the first run writes a learner password and a different admin password to a private `.env`, later runs reuse them, and it starts the server with them. Put it behind a web server that adds HTTPS, such as Caddy or nginx, and set `OPENTUTOR_PUBLIC_URL` in `.env` to the public address, such as `https://tutor.example.com`. nginx replaces the `Host` header by default, so also add `proxy_set_header Host $host;` (`$http_host` if the public address has a port). Without `OPENTUTOR_PUBLIC_URL`, browser sign-in works only if the proxy keeps `Host` and sends `X-Forwarded-Proto: https`, which Caddy does by default and nginx needs `proxy_set_header X-Forwarded-Proto $scheme;` for (#314).

The standalone web server scans saved SQLite build rows and resumes after restart; it does not require Vercel Queues locally. An interrupted stage waits for its three-minute lease to expire before recovery. Keep the process running for builds to progress.

Set `OPENTUTOR_LLM=cli` to use Claude Code CLI with no API key. Without `OPENTUTOR_LLM`, the CLI is used only when no API key is found; see [LLM selection](#llm-selection).

For repeatable test learners, a local email inbox and cleanup, see [test accounts](test-accounts.md).

## Student sign-in

Set a separate `OPENTUTOR_ADMIN_PASSWORD` and open `/admin.html`. Adding a student shows a one-time access token. Give that token to the student, who enters it through **Switch student** in the web UI or sends it as `Authorization: Bearer <token>`. Never put the token in a URL.

The admin’s **Reset access token** action replaces a forgotten token and immediately revokes the previous one. Existing students provisioned before this feature can use that action to obtain their first token. Removing a student revokes their token and clears their stored state.

Tokens are stored as SHA-256 digests; raw tokens are returned only when created or reset. They do not grant access to admin routes. The existing shared `OPENTUTOR_PASSWORD` selects the unnamed single-user instance. Requests choose their store from the verified credential, never from a caller-supplied student id.

## Public browsing and email accounts

The homepage (`/`) explains the learning flow and lists the shipped topic library through public `GET /api/catalog`. It never queries student progress or generated/private topics. `/learn.html` is the signed-in tutor workspace; `/login.html` offers email signup, login, an emailed sign-in code when switched on (#354, below) and existing-token access. Password reset returns 404 until #133.

Email accounts use Supabase Auth through server-side `/api/account`. The server reuses `SUPABASE_URL` and the server-side Supabase key; neither the key nor session tokens are returned to browser JavaScript. Each request verifies the access token with Supabase before selecting an `acct-<auth UUID>` store. Signup does not create local student state until the email is confirmed. New account registry rows are inserted independently, so simultaneous signups cannot overwrite each other. Removing an account from the admin screen leaves a disabled registry record so old sessions and future sign-ins cannot restore access.

Students who signed up can delete their own account from the learn page, after typing `DELETE` to confirm (#160). Their learning data, including learning events, goes first, and the disabled registry record keeps neither name nor email. Model usage records expire separately after 90 days. Then their Supabase Auth user is deleted, so the address can sign up again as a new account, and they are signed out. If Supabase refuses to delete the Auth user, the data is still gone and the account stays disabled. The server logs `[account] auth user not deleted: <auth id>`, and you remove that user under Authentication → Users. If the data cannot be removed, the Auth user is kept and the log says `[account] delete failed: acct-<id>`. Finish the deletion with `DELETE /api/admin/students?id=acct-<id>`, then remove the Auth user.

Before enabling public signup in production, configure the existing Supabase project:

1. In Authentication → Sign In / Providers, keep the Email provider enabled and turn **Confirm email off**. Accounts are email and password with no email step until #133; the app hides "Forgot password?" until then. To reset a student's password meanwhile, use Supabase's admin API (`auth.admin.updateUserById(id, { password })`).
2. In Authentication → URL Configuration, set Site URL to `https://opentutor-gg.vercel.app`. Add both `https://opentutor-gg.vercel.app/login.html` and `https://opentutor-gg.vercel.app/login.html?mode=reset` to allowed Redirect URLs. Add the equivalent URLs for each production alias you advertise, and your exact preview URL for testing. Local testing uses the corresponding `http://localhost:3000` URLs. List exact URLs only — never a wildcard such as `https://**`: this allowlist is what stops a forged reset request from sending a user's reset link to another site.
3. Configure your email sender under Authentication → Email/SMTP. Supabase's default sender is restricted and is unsuitable for general public signup. Keep Supabase rate limits enabled.
4. The email flows (confirmation, password reset, a real sender and a real-mailbox test) are tracked in #133.

Access and refresh tokens use HttpOnly cookies, with SameSite=Lax; they are Secure on Vercel, over TLS, when a proxy sends `X-Forwarded-Proto: https`, or when `OPENTUTOR_PUBLIC_URL` is https. Cookie-authenticated writes enforce same-origin requests. Password reset additionally requires a short-lived, signed recovery grant bound to the verified email-link flow, user and access token. Session responses and private API responses are not cacheable. Legacy token/shared-password access remains available through the explicit existing-access form; the default flow no longer stores credentials in localStorage or opens browser password prompts.

`OPENTUTOR_PUBLIC_URL` optionally pins the origin used for redirects and origin checks. Set it per environment; a production URL must not be applied to unrelated preview hosts. Outside Vercel, set it behind any proxy, including one in front of `npm run host`, and on any server with accounts enabled. Once set, browser sign-in works only from that address. Without it, confirmation and reset links are built from the request's `Host` header, which the client controls. With no Supabase configuration, public browsing still works and local installations retain the existing local workspace/token options.

### Sign-in with an emailed code (#354)

With `OPENTUTOR_EMAIL_CODE_SIGNIN=1`, `/login.html` adds **Email me a sign-in code instead**. A learner enters an email address, chooses **Send me a code**, and types the 6-digit code from the email. The code step shows the address, explains that the code works once for an hour, offers **Use a different email**, and offers **Send a new code** after a 60-second countdown. It works for new and existing addresses alike: an existing address signs in to the same Supabase user, so the same `acct-` student and all its progress. A new address becomes an account once its code is entered; the page then asks for the age statement (#467) and an optional name before the account is created. Afterwards the learner lands on the topic they chose, with the landing demo exchange, as after password signup. Password sign-in stays available.

The server side is two `/api/account` actions on Supabase Auth, served the same way on Vercel and by `npm run web`. `email-code` calls `signInWithOtp({ email, options: { shouldCreateUser: true } })` and always answers with the same message, including when Supabase rate-limits that address, so the answer never tells whether an address has an account. `email-verify` calls `verifyOtp({ email, token, type: 'email' })` and then signs in exactly as a password login does: HttpOnly session cookies, the same account mapping, the same answer. A wrong, expired or used code gets one message. Before Supabase is asked, each send claims a slot for the client address (5 per 15 minutes) and the email address (3), and each check does the same (20 and 5), in the unnamed store's `kv` under `email-code:`, keyed by hashes. The limits are the same for every address, so a 429 from them says nothing about accounts. Without Supabase Auth (local SQLite installs) or without the flag, the option is not shown and both actions answer 404.

**Limitation: Supabase's built-in email sender is not enough for public users.** It delivers only to addresses on the project's team (others fail with "Email address not authorized"), and it sends at most 2 emails an hour for the whole project. On the Free plan, projects created on or after June 3, 2026 cannot edit email templates while on the built-in sender at all. Public sign-in with a code therefore needs a custom SMTP sender, tracked in #133. Until then, keep the flag off in production, or on only for team testing.

Owner steps, in the Supabase dashboard of the project:

1. **Authentication → Email Templates → Magic link or OTP**: put `{{ .Token }}` in the body, for example `<p>Your OpenTutor sign-in code: <strong>{{ .Token }}</strong></p><p>It works once, for one hour.</p>`. Supabase's default template sends a link, not a code. Remove `{{ .ConfirmationURL }}` unless you want the link to keep working too. If **Confirm email** is ever turned on, new addresses get the **Confirm sign up** template instead, so add `{{ .Token }}` there as well. `supabase/templates/magic-link.html` is the template the local setup uses.
2. **Authentication → Sign In / Providers → Email**: keep the provider and **Allow new users to sign up** enabled. Set **Email OTP expiration** to `3600` seconds (the page says one hour; it also sets how long other email links last), and **Email OTP length** to `6` if your project shows that setting. Supabase allows one code per address every 60 seconds by default, which matches the page's countdown.
3. **Authentication → URL Configuration**: the Site URL and the exact `/login.html` redirect URLs listed above. The code flow needs no new URL; the email's link, if you keep one, returns to `/login.html` and completes only in the same browser.
4. **Authentication → Rate Limits**: keep the email and verification limits on. Raise the email limit only after configuring SMTP (#133).
5. Set `OPENTUTOR_EMAIL_CODE_SIGNIN=1` in a preview or staging environment first, request a code to a real mailbox you control (see docs/test-accounts.md for aliases), sign in, sign out, and sign in again. Only then set it in Production.

Apply migration 009 before enabling parent sharing (#300). Parents sign in on `/parent.html` with their own account. If email confirmation is enabled, add the exact `/parent.html` URL for each supported origin to the Supabase Auth redirect allowlist.

### Free trial and students' own OpenRouter keys

Students who sign themselves up get 3 lessons on ready-made topics, 12 onboarding messages, and 10 Ask turns on the deployment's model key by default. Ask has a separate allowance that lasts for the account (#462). Set `OPENTUTOR_TRIAL_CHAT_TURNS` to a nonnegative whole number to change it. Set it to `0` to disable free chat. Invalid values keep the default. For custom topics or to continue after an allowance runs out, students can connect OpenRouter or save their own provider key from the learner screen. Their model calls then run on their key. The owner and students created in the admin screen always use the deployment's key, without limits (#132).

Signup needs no email confirmation, so the per-account allowance does not bound the total. All trial accounts together share a daily budget of **300 model calls** on the deployment's key (UTC days), including Ask and lessons (#180). At about $0.0009 per call, measured on production, that is about $8 a month at full use, inside a $10 monthly key limit. Set `OPENTUTOR_TRIAL_CALLS_PER_DAY` to a nonnegative whole number to change it, or to `0` to switch the trial off. Invalid values keep the default. Each call claims its slot before the model is called, in `openrouter-trial-day:` rows of the unnamed store, so the budget holds under concurrent requests, and each day's first call deletes earlier days' rows. A daily slot stays spent on provider failure because the call may have been billed. When the budget runs out, trial calls return 402 and Ask disables typing until the student connects a key or comes back after the UTC day resets. Students with their own key, the owner and admin-created students are not counted.

The connection uses OpenRouter's OAuth PKCE flow and needs no setup on OpenRouter's side. `OPENROUTER_BASE_URL` points both the connection and the OpenRouter adapter at a stand-in for testing. Leave it unset in production.

For #468, generate a long random `OPENTUTOR_KEY_SECRET` (for example, with `openssl rand -hex 32`) and deploy it with the code that reads both seal versions. AES-256-GCM seals made with this setting use the new derivation. If the setting is empty, writes still use the original Supabase derivation. Existing seals continue to use the original effective value of `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`, in that order.

Keep that Supabase value during the transition. Existing rows stay in place and switch derivations when a student reconnects OpenRouter or saves their key again. Before rotating the Supabase credential, have remaining students with legacy seals reconnect or plan for them to reconnect after rotation. Keep `OPENTUTOR_KEY_SECRET` stable across deployments and rollbacks to code that supports it. Removing or rotating it makes seals created with it unreadable until those students reconnect.

### Rolling out the content security policy

For the first hosted deploy of #468, send the expanded policy as `Content-Security-Policy-Report-Only` and keep the existing enforcing policy (frame ancestors, video frames, and preview connections). Apply the same header settings in `vercel.json` and `scripts/web/server.js`. Check every page with Chromium and capture `securitypolicyviolation` events while exercising the interactive features. When the hosted check is clear, switch the expanded policy to `Content-Security-Policy` and remove the old policy. KaTeX uses generated style attributes to position mathematics. The policy allows those attributes and restricts stylesheets and scripts to the site.

### The landing-page demo

The example lesson on `/` lets a visitor who is not signed in answer its question and talk it through with the tutor, on the deployment's key and cheap model, before being offered signup (#153). `POST /api/demo` is served by the catalog function through a `vercel.json` rewrite, and by the standalone server directly. It accepts same-origin requests only, answers of 1–300 characters, and caps each reply at 800 characters. Replies are limited per IP address and per UTC day in total, by the model that answers the demo: the deployment adapter's cheap tier, after a tiered configuration picks its backend (#639). When that model id contains `deepseek`, a visitor gets **100 replies and the day 5000**; any other model keeps **6 per visitor and 300 a day**. Set `OPENTUTOR_DEMO_PER_VISITOR` and `OPENTUTOR_DEMO_PER_DAY` to whole numbers to override either default whatever the model (`0` turns the demo off; anything else keeps the default). The defaults live in `api/_lib/demo.js`. At OpenRouter's listed DeepSeek V4.1 Flash rates ($0.051 / $0.567 per million input / output tokens, in `lib/core/reporting/cost-report.js`), the longest possible demo request is about 3,600 input tokens (a 1,300-token system prompt, eight earlier exchanges at the size caps and the answer) and 256 output tokens, so about $0.00033 a reply and about $1.65 for a full day of 5000; the `-1017` snapshot is about a third of that. Typical replies, with shorter threads, cost less. Those calls share the deployment's key with the trial, so size the key's credit limit to cover both. Each reply claims its slots before the model is called, so the caps hold under concurrent requests; past either cap the route answers 429 and the page offers signup instead. Every 200 answer carries the visitor's `limit` and `remaining` replies, and a 429 carries `limit` and `perDay` (plus `remaining: 0` when the visitor's own cap was hit rather than the day's); the page keeps those numbers in `localStorage` and quotes them, instead of assuming a fixed allowance. A topic's thread has no turn limit of its own: the route accepts up to 20 earlier exchanges and sends the model only the last 8, and the page sends no more than 8. The allowance spans the demo's topics: the reply that claims a visitor's last slot is marked `final` and closes with feedback instead of a question, whichever topic it is in (#632). A browser that has used its replies, or whose thread was closed by a final reply or the cap, shows the signup offer instead of the form, after a reload too.

The IP address is never stored: only a truncated HMAC of it, keyed with `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` (else `OPENTUTOR_PASSWORD`) and the day, in `demo:` rows of the unnamed store. Each day's first reply deletes earlier days' rows. The address is the first `X-Forwarded-For` entry, which Vercel sets itself. Behind a proxy that appends to that header instead, or on a standalone server reached directly, a client can choose its own address, and only the daily cap binds.

### Protecting deployment secrets

Mark `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`), `OPENTUTOR_KEY_SECRET`, `OPENROUTER_API_KEY` (or another provider key), `OPENTUTOR_PASSWORD`, and `OPENTUTOR_ADMIN_PASSWORD` as Sensitive, in Production only (see above). Sensitive values can be replaced but cannot be revealed or downloaded; keep originals in your password manager. Vercel now calls these values Secrets and supports them in Development too. Use separate local development credentials; saved Secrets cannot be downloaded for local use. See [Vercel’s current Secret documentation](https://vercel.com/docs/environment-variables/sensitive-environment-variables). Model names and the Supabase URL are configuration values, not secrets.
