# Repeatable test accounts

How to get fresh learners for manual testing, read auth email privately, and remove exactly what you created (#196).

| You want to test | Use | Auth email |
|---|---|---|
| Lessons, progress, resume, two isolated learners | [Local test learners](#local-test-learners) (access tokens, no Supabase) | none |
| Email signup, login, confirmation links | [Local Supabase and Mailpit](#local-supabase-and-mailpit) | captured on your computer |
| The same on a hosted environment | [Hosted staging](#hosted-staging) | captured by a sandbox inbox |
| A hosted site with a real mailbox | [Plus aliases](#plus-aliases-on-a-real-mailbox) | real delivery, when email is enabled |

Never put passwords, access tokens, keys or email links in committed files, fixtures, logs or issue comments.

## Local test learners

Start a server with isolated state and two passwords. Type your own values; do not reuse real ones.

```bash
export OPENTUTOR_PASSWORD='<a local learner password>'
export OPENTUTOR_ADMIN_PASSWORD='<a different local admin password>'
npm run web:test        # state goes to .test-data/, which git ignores
```

Lessons also need a model backend; see [LLM selection](deployment.md#llm-selection). Calls to a paid backend cost money.

In a second terminal, export the same `OPENTUTOR_ADMIN_PASSWORD`, then:

```bash
npm run test-learner -- create test-ada
npm run test-learner -- create test-ben
```

Each command prints an access token once. The id must start with `test-`. For another port, set `OPENTUTOR_PORT` in both terminals or pass `--url http://localhost:<port>`.

| Command | Effect |
|---|---|
| `create test-ada` | New learner with no learning state. Fails if it exists. |
| `reset test-ada` | Removes the learner and their state, then creates it again. The old token stops working. |
| `remove test-ada` | Removes that one learner, their token and their learning state. |

`reset` and `remove` act on one exact id. Model usage records are kept for up to 90 days, as for any student.

The script refuses any URL that is not `localhost`, `127.x.x.x` or `[::1]`, and does not follow redirects. It checks only the address: it cannot tell what a local port leads to. Do not point it at a tunnel or port forward to a hosted instance, or at a local server that uses a hosted database (such as `vercel dev` with production variables). `npm run web` keeps learner state in local SQLite and files.

### Check isolation and resume

1. Open `http://localhost:3000/login.html?mode=legacy` and enter the first token.
2. Pick a topic, answer part of a lesson, then choose **Log out**.
3. Sign in with the second token. The first learner's topic and lesson must not appear.
4. Sign out, sign in with the first token, and check the lesson resumes where you left it. Complete it, reload, and check the progress is still there.
5. Remove both: `npm run test-learner -- remove test-ada`, then the same for `test-ben`. Their tokens must now be refused.

Token sign-in allows 5 attempts per address in each 15-minute window, successful ones included. The steps above use three. A private window per learner saves attempts.

Set `OPENTUTOR_PASSWORD` as shown. Without it, a signed-out browser on this computer opens the unnamed local workspace, which can hide a sign-out problem.

## Local Supabase and Mailpit

Local Supabase runs its own Auth service and a Mailpit inbox. **Mailpit receives only what the local Auth service sends.** It does not intercept email from a hosted project, and it is not a test of real delivery.

You need Docker (or a compatible runtime) and the [Supabase CLI](https://supabase.com/docs/guides/local-development) 2.108.0 or newer. [`supabase/config.toml`](../supabase/config.toml) is already in the repo, so do not run `supabase init`.

```bash
npx supabase start      # from the repo root; the first run downloads images
npx supabase status     # prints the local URLs and keys
```

| Service | Address |
|---|---|
| API and Auth | `http://127.0.0.1:54321` |
| Studio (see and delete users) | `http://127.0.0.1:54323` |
| Mailpit inbox | `http://127.0.0.1:54324` |

Point the app at it in the shell that runs the server, using the secret (or `service_role`) key from `status`:

```bash
unset SUPABASE_SERVICE_ROLE_KEY OPENTUTOR_PUBLIC_URL
export SUPABASE_URL='http://127.0.0.1:54321'
export SUPABASE_SECRET_KEY='<the local secret or service_role key>'
npm run web:test
```

Unset the other key name so no hosted key stays in play: parts of the code prefer `SUPABASE_SERVICE_ROLE_KEY` and parts `SUPABASE_SECRET_KEY`. `npm run web` does not read `.env`; keep local keys out of that file, which `npm run bot` and `npm run host` do read.

With `npm run web`, Supabase handles **Auth only**. Account records, lessons and progress stay in SQLite and files under `.test-data/`. The `kv` and other Postgres tables are not exercised.

Open the app as `http://localhost:3000`, the address in `config.toml`. If you use another port, change `site_url` and both redirect URLs to match, then restart Supabase.

### Accounts

Sign up at `/login.html?mode=signup` with made-up addresses such as `learner-a@example.test` and `learner-b@example.test` and a password of at least 12 characters. With confirmations off (the default, as in production), signup signs you in and sends no email. Run the isolation and resume steps above with email login in place of tokens. Self-signup accounts get 10 free lessons (`OPENTUTOR_TRIAL_LESSONS`, default 10) and, by default, 10 Ask turns on your model key, subject to the [shared daily trial budget](deployment.md#free-trial-and-students-own-openrouter-keys).

To clean up, sign in as each test account, choose **Delete account** on the learn page and type `DELETE`. This removes that account's learning state and its Auth user. `test-learner` does not manage email accounts. Deleting a user only in Studio leaves the app's state behind. `npx supabase stop --no-backup` discards the whole local Supabase database, but not `.test-data/`.

### Sign-in codes (#354)

Start the server with `OPENTUTOR_EMAIL_CODE_SIGNIN=1` as well. `config.toml` already sends a 6-digit code with `supabase/templates/magic-link.html`, at most one email per address a minute. Open `/login.html?mode=code`, enter a made-up address, choose **Send me a code**, and copy the code from Mailpit. A new address then asks for the age statement; an address you signed up with a password signs in to the same account. To test an expired code, set `otp_expiry = 60`, restart Supabase and wait. Template edits also need `npx supabase stop` and `npx supabase start`.

### Confirmation links

These exercise email flows that belong to #133 and are **not enabled in production**. Set `enable_confirmations = true` under `[auth.email]` in `config.toml`, run `npx supabase stop` and `npx supabase start`, and do not commit that edit.

1. Sign up. The app asks you to check your email.
2. Open Mailpit **in the same browser** and follow the link. Signup uses PKCE: the app keeps a verifier in an HttpOnly cookie for one hour, tied to the host you signed up on. Use `localhost` throughout, not `127.0.0.1`, for the app.
3. **Another browser or private window:** follow the link there. The app cannot exchange the code and should say the link expired or was opened in a different browser.
4. **Reused link:** follow the same link a second time.
5. **Expired link:** set `otp_expiry = 60`, restart Supabase, sign up with a new address and wait before following the link.

For steps 4 and 5, record what you see. The Auth service reports a refused link in the redirect URL, and `public/login.js` reads only the `code` parameter, so expect the login form without an explanation; that is a gap to raise on #133.

**Password reset is not available.** The app hides "Forgot password?" and `/api/account` answers 404 to a reset request, so there is no reset link to capture through the app until #133 enables it.

## Hosted staging

Use a **separate Supabase project** for staging, never the production one. Apply the migrations as in the [deployment guide](deployment.md). In that project's Authentication → Email/SMTP, enter the SMTP settings of a private capture service such as [Mailtrap Email Sandbox](https://docs.mailtrap.io/getting-started/email-sandbox), and add your staging `/login.html` URLs to the exact redirect allowlist. Keep staging credentials in your password manager and the staging environment only. Do not change production SMTP settings.

`test-learner` refuses hosted URLs. Remove hosted test accounts one at a time with the account's own **Delete account** button, or the admin screen for students created there (for an email account, also delete its user under Authentication → Users).

A sandbox inbox shows what would have been sent. #133 still needs an end-to-end check with a real mailbox.

## Plus aliases on a real mailbox

For manual tests on a hosted site, use one mailbox set aside for testing that you control, and give each run its own alias: `<mailbox>+signup-<date>@<domain>`, `<mailbox>+mobile-<date>@<domain>`. Gmail [delivers these to the base address](https://support.google.com/mail/answer/22370); check that your provider does too. Do not write the real address in the repo or in issues.

OpenTutor does not rewrite addresses: it trims surrounding spaces and passes the rest to Supabase Auth, and each Auth user id gets its own learning state. Whether two aliases are two users is therefore the Auth project's decision. Before relying on it, sign up two aliases and check that Authentication → Users lists two entries.

Production currently has **Confirm email off** and no reset flow, so signing up there sends nothing to the mailbox. Each such account is a real production account using the shared trial budget: delete it from the learn page when you finish. Keep a list of the aliases you created, and remove only those. Never delete accounts by matching an email domain.
