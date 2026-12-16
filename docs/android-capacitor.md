# Android app: Capacitor evaluation (#195)

Evaluated 30 November 2026 against `main` at `8360971`. External facts were read on that date;
check them again before building or publishing.

## Recommendation

1. **Do not package the web assets in the APK for a first release.** The pages would load from
   `https://localhost` while the API stays on the web host. The server refuses that today, and
   making it accept it means changing the sign-in trust boundary.
2. **Do not publish a Capacitor app that loads the hosted site through `server.url`.** It needs no
   auth changes, but Capacitor documents that setting as not intended for production. It is
   acceptable for a throwaway debug build.
3. **For a first Play release, wrap the hosted web app in a
   [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity) (TWA).**
   The user's browser renders the site, so the existing UI, cookies, lesson logic and deploys carry
   over. The cost is no JavaScript-to-native bridge. Validate sign-in, the OpenRouter round trip,
   Back and the keyboard on a real device before committing.
4. **Choose Capacitor later if a native capability becomes a requirement** (on-device
   notifications, offline lessons, native secure storage). Plan it as a packaged-assets app with its
   own authentication work, not as a wrapper.

## Status against "Done when"

| Item | Status |
|---|---|
| Debug build on an emulator and a physical device | **Not done.** No Android toolchain on the evaluation machine. |
| Tested flows | Server side only, over HTTP ([below](#what-was-tested)). Nothing ran in a WebView. |
| Unresolved constraints, architecture, effort | In this document. |
| Learning reminders decision | [Separate follow-up](#learning-reminders). |

On the evaluation machine `java`, `adb`, `sdkmanager`, `gradle`, `emulator` and `cap` were not on
`PATH`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` and `JAVA_HOME` were unset, and a filesystem search found
no `android.jar`, Android Studio launcher or installed `@capacitor/cli`. So there is no
`android-prototype/` directory: a scaffold that was never built would prove nothing. #195 should stay
open until the [device checklist](#device-checklist) has run.

## What was tested

`scripts/web/server.js` ran with stand-ins for the model and for Supabase Auth, an empty data
directory and the shipped `game-theory` course. Requests were sent with `curl`. This shows what the
server does with each kind of request. It does not show what Android WebView sends or stores, and it
does not exercise real Supabase, Vercel or OpenRouter.

### Same origin (hosted pages inside the app)

| Flow | Result |
|---|---|
| Email sign-in | 200; `ot_access` (1 h) and `ot_refresh` (30 days), `HttpOnly; SameSite=Lax` (`Secure` is added over HTTPS) |
| Topic selection | `POST /api/add-topic` 200, `status: "existing"` |
| Multi-turn lesson | Four answered steps over SSE, ending `done: true` |
| Saved progress | `/api/progress` lists the topic, one history entry, streak 1 |
| Connection dropped mid-answer | `recover` answered `pending`, then `advanced` with `matched: true` |
| Server stopped and restarted | Page unreachable while down; the same lesson resumed at the same step |
| Session refresh | With only the refresh cookie the API answered 401; `refresh` set new cookies (the stand-in rotates tokens) |
| Sign-out | Cookies cleared; replaying the old ones answered 401 |

### Packaged origin (`Origin: https://localhost`)

| Request | Result |
|---|---|
| `OPTIONS /api/account` preflight | 405, no `Access-Control-*` headers |
| `POST /api/account` sign-in | 403 `Please submit this form from OpenTutor.` |
| `GET /api/progress` without a cookie | 401 |
| `POST /api/lesson` with a valid cookie forced on | 403 `Request origin is not allowed.` |

### OpenRouter return

| Request | Result |
|---|---|
| `start` | `callback_url` is `<origin>/learn.html`; the verifier is in the `ot_openrouter` cookie |
| `connect` signed in, without that cookie | 400 `This connection expired. Please start again.` |
| Signed out: `?code=` posted as an email callback | 400 `This link expired or was opened in a different browser.` |

`GET /.well-known/assetlinks.json` answered 404: nothing needed for verified App Links exists yet.

## Packaged assets or hosted content

| | Packaged in the APK | `server.url` (hosted) | TWA |
|---|---|---|---|
| Page origin | `https://localhost` | the web host | the web host |
| Backend changes | CORS, new auth, absolute API URLs | none | `assetlinks.json` |
| Web updates reach users | store release or a live-update service | on deploy | on deploy |
| Cold start offline | UI opens, no data or lessons | error page | browser error unless a service worker caches a page |
| Native plugins | yes | verify bridge injection on a device | no bridge |
| Version skew with the API | yes, old APKs must keep working | no | no |
| Vendor position | the normal Capacitor model | ["not intended for use in production"](https://capacitorjs.com/docs/config) | built for shipping your own site |

TWA behaviour offline, its notification delegation and its installability criteria were **not**
confirmed from documentation here. The repo has no web manifest and no service worker today.

## API origin and auth in a WebView

### Packaged assets: what would have to change

- Every client request is a relative `/api/...` URL (`public/app.js`, `login.js`, `welcome.js`).
  Packaged, they resolve against the app itself. Each needs a configured base URL.
- `sameOrigin()` (`lib/core/accounts.js:64`) guards `api/account.js:57` and every cookie-authenticated
  write (`api/_lib/auth.js:93`). It would need an exception for the app's origin, plus CORS with
  credentials on every route.
- Cookies are `SameSite=Lax` (`lib/core/accounts.js:89`). A request from `https://localhost` to the
  web host is cross-site, so they would need `SameSite=None; Secure` and a WebView that accepts
  third-party cookies. `SameSite=None` weakens the site's CSRF protection for browser users too.
- `https://localhost` is Capacitor's default origin, not one unique to this app. Allowing it with
  credentials would also trust any page a desktop browser loads from `https://localhost`.
- [`CapacitorHttp`](https://capacitorjs.com/docs/apis/http) (off by default) would avoid CORS by
  patching `fetch`, but its documentation says nothing about streamed responses. Lessons stream over
  SSE (`public/app.js`, `streamLesson`), so treat it as unusable for `/api/lesson` until proven.
- The cleaner design is a separate app token: sent as `Authorization`, stored in Android secure
  storage, rotated and revocable, accepted next to cookies without any fallback to more privilege.
  That is its own issue, with its own security review.

### Hosted content or TWA

Cookies are first-party and `sameOrigin()` passes unchanged. Still to prove on a device: cookies
survive the app being killed, and the one-request refresh (`public/app.js`, `refreshSession`) holds
across background and resume.

### Email confirmation and password reset (PKCE)

`emailRedirectTo` is `<origin>/login.html`, and the verifier lives in the `ot_verifier` cookie.
Supabase requires the exchange on
[the browser and device that started the flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow),
with a code valid for 5 minutes. A mail link opened from a WebView app lands in the browser, which
has no verifier. It needs a verified App Link that hands the URL back to the WebView
(`appUrlOpen`). Email confirmation is off and reset is unavailable until #133, so this does not
block sign-in today. An app with accounts and no password reset is a release risk of its own.

### OpenRouter connection

`public/app.js:1920` navigates to `openrouter.ai`; the return is `/learn.html?code=...`.

- **Capacitor, default:** external URLs
  [open in the system browser](https://capacitorjs.com/docs/config). The return then lands in a
  browser without the app's cookies. `learn.html` sends a signed-out visitor to `login.html` with the
  same query, which posts the OpenRouter code to Supabase as an email callback and shows a misleading
  "link expired" message. The server half was reproduced above; the redirect is read from the code
  (`public/app.js:2063`, `public/login.js:116`).
- **Capacitor, `allowNavigation: ['openrouter.ai']`:** stays in the WebView, but the setting is also
  documented as not for production, and Google
  [forbids its OAuth in embedded user agents](https://developers.google.com/identity/protocols/oauth2/policies),
  so if the student signs in to OpenRouter with Google, expect a refusal.
- **Capacitor, the right fix:** open a Custom Tab and return through an App Link on a dedicated path
  (not all of `/learn.html`), then load it in the WebView that holds the cookies. OpenRouter codes
  [expire after 10 minutes](https://openrouter.ai/docs/use-cases/oauth-pkce).
- **TWA:** the redirect should stay in one browser with one cookie jar. Verify on a device.
- **Any shell:** pasting a key (#246) needs no redirect.

### Secrets

The app bundle holds no provider key, Supabase secret or password. Everything privileged stays in
`api/`. A packaged build must copy `public/` only and must not copy `admin.html`, `admin.js` or
`admin.css`. The signing keystore stays out of Git.

## Mobile behaviour

| Area | Today | To verify or add |
|---|---|---|
| First screen | `/` is the public catalog; `learn.html` shows **Next lesson** / **Continue lesson** | Start the app at `/learn.html`; signed out, it goes to `login.html` |
| Android Back | Tab changes push history (`public/app.js:379`) | Banners, onboarding and the lesson do not; check Back on each, and predictive back |
| Safe areas | No `viewport-fit=cover`, no `env(safe-area-inset-*)` in CSS | [Target 36 cannot opt out of edge-to-edge](https://developer.android.com/about/versions/16/behavior-changes-16) |
| Keyboard | `100dvh` chat layout and a short-height media query | The answer box and Send must stay visible |
| Large screens | Responsive CSS | Target 36 ignores orientation and resize limits from 600 dp |
| External links | `target="_blank"`; the YouTube embed loads on tap | Links leave the lesson and return; embed and fullscreen work |
| Dialogs | `prompt`, `confirm`, `alert` for account and record deletion | They appear and return values |
| Background and resume | `visibilitychange` aborts and rechecks the answer (`public/app.js:438`) | Fires on Android; `appStateChange` if it does not |

## Offline and interrupted connections

No offline lessons: each turn needs the model, and the issue excludes offline model execution.

What already works (#194): the unsent answer is kept in `localStorage`, `offline` aborts the request,
`online` and `visibilitychange` ask the server what happened, and the lesson in progress is stored
server-side. Gaps:

- A cold start without a network shows nothing of ours. Add an offline page: Capacitor
  [`server.errorPath`](https://capacitorjs.com/docs/config) (no plugin access on Android), or a
  service worker for a TWA. Neither should cache `/api/` responses.
- `localStorage` drafts are per origin. Switching between hosted and packaged assets loses them.
- Process death, captive portals and slow mobile networks have not been tested.

## Deployment and updates

- **Layout:** a separate `android/` project with its own `package.json`, outside `api/` and
  `public/`, with build outputs and keystores gitignored. The repo pins Node 22.x; it must not change
  for the wrapper. Keep it out of the root `files` list.
- **Capacitor version:** 9.0.0 reached npm on 30 November 2026 and needs
  [Node 24, Android Studio 2026.1.4 and target SDK 37](https://capacitorjs.com/docs/updating/9-0).
  `@capacitor/cli` 8.4.3 accepts Node 22 and targets API 36, which meets today's Play rule. Start a
  spike on 8.4.x and move once 9 and the plugins used have settled.
- **Updates:** hosted and TWA builds change on every push to `main`, so a web change must keep
  working inside the installed app. A release is needed only for the shell, its target SDK or its
  signing. Packaged assets need a release per UI change and an API that serves old versions.
- **Vercel:** `api/` is at the 12-function limit. New endpoints fold into existing functions.
- **Self-hosted servers:** a published app is bound to one verified domain. Pointing it at a user's
  own server is out of scope; Android also blocks cleartext HTTP by default.

## Learning reminders

**Make this a separate follow-up.** It is not part of the first release.

- **Today:** only the Telegram bot schedules anything (`scripts/bot/scheduler.js`). The web has no
  review due dates: `reviewDue` counts shaky concepts (`lib/core/progress-stats.js:91`), with no
  spaced-repetition schedule.
- **Step 1, a daily nudge:** opt-in, off by default, at a time the student picks, switchable off in
  the app, no scores or answers in the text, nothing sent after the student has finished for the day
  if the app can know it.
- **Step 2, review-due reminders:** needs a web due-date record first.
- **Capacitor:**
  [local notifications](https://capacitorjs.com/docs/apis/local-notifications) need no server. Ask
  for the Android 13 notification permission only after opt-in, use inexact alarms (no exact-alarm
  permission), and test reboot, time-zone change and Doze. Server push needs
  [Firebase and `google-services.json`](https://capacitorjs.com/docs/apis/push-notifications).
- **TWA or PWA:** web push, so a service worker, VAPID keys, per-student subscriptions removed on
  sign-out and account deletion, and a sender. The one daily cron in `vercel.json` cannot serve
  per-student times; plan another scheduler.
- **Deep link:** open `/learn.html` through a verified App Link. `?topic=<slug>` only pre-selects a
  shipped catalog topic (`public/app.js:2083`), so a student's generated topic needs new handling.
  Opening a link must not start a paid lesson or answer anything, and a signed-out student must
  return to the topic after signing in.

## Play Store requirements

Publication is outside #195; these shape the estimate.

| Requirement | OpenTutor today |
|---|---|
| New apps and updates [target API 36](https://support.google.com/googleplay/android-developer/answer/11926878) (since 31 August 2026) | Shell setting |
| Personal accounts created after 13 November 2023: [closed test, 12 testers, 14 days](https://support.google.com/googleplay/android-developer/answer/14151465) | Recruit testers early |
| [Account deletion](https://support.google.com/googleplay/android-developer/answer/13327111) in the app and by web link | In-app exists (#160); give `privacy.html` a linkable section and name how invited students ask |
| AI apps need [in-app reporting of offensive content](https://support.google.com/googleplay/android-developer/answer/13985936) | **Missing** |
| [Payments](https://support.google.com/googleplay/android-developer/answer/9858738): no leading users to payment outside Play billing, except under regional programs | **Open risk.** "Add some at openrouter.ai" and the key flows need a policy decision; the policy page does not address bring-your-own-key |
| [Privacy policy and Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469) | `privacy.html` exists; the form must cover email, learning data and AI processors |
| [No webview of a site without permission](https://support.google.com/googleplay/android-developer/answer/9899034); [no limited-functionality apps](https://support.google.com/googleplay/android-developer/answer/9898783) | We own the site; a bare wrapper may still be judged thin |
| [16 KB page size](https://developer.android.com/guide/practices/page-sizes) | Java/Kotlin only complies; recheck any native library |
| [Developer verification](https://developer.android.com/developer-verification) (some countries since 30 September 2026, wider in 2027) | Verify the publisher identity |
| [App Links](https://developer.android.com/training/app-links/verify-android-applinks) / TWA asset links | Add `public/.well-known/assetlinks.json` with the signing certificate fingerprints, including Play's |

Reviewers will also need a working test sign-in and instructions. Listing assets, content rating,
app signing and an AAB build are routine but not free.

## Effort estimate

Judgement, not measurement: one developer who knows this repo, in working days.

| Work | Days |
|---|---|
| **Finish this spike:** toolchain, Capacitor debug build with `server.url`, device checklist | 3–5 |
| **First release as a TWA** | **11–17** |
| – manifest, icons, offline page | 1–2 |
| – shell project, asset links, signing, CI build | 2–3 |
| – safe areas, keyboard, Back, interrupted connections | 3–4 |
| – AI content reporting, payments and key wording | 2–3 |
| – listing, Data safety, account deletion link | 1–2 |
| – device QA and fixes | 2–3 |
| **Capacitor with packaged assets** instead: app tokens, CORS, API base URL, App Link flows, version compatibility, plus the shared work above | 25–40 |
| Daily reminder follow-up: local (Capacitor) / web push (TWA) | 2–4 / 5–8 |

Calendar time adds at least the 14-day closed test (where it applies) and store review.

## Device checklist

Untested. A debug-only Capacitor config for the spike, never for release:

```json
{
  "appId": "dev.example.opentutor",
  "appName": "OpenTutor",
  "webDir": "www",
  "server": { "url": "https://<test-deployment>/learn.html" }
}
```

With JDK, Android Studio and SDK installed, in `android-prototype/` (gitignore `node_modules/` and
the Gradle build outputs; `www/` needs a placeholder `index.html`):

```bash
npm install @capacitor/core@8 @capacitor/android@8 @capacitor/app@8
npm install -D @capacitor/cli@8
npx cap add android
npx cap run android
```

Use a deployment with test accounts and its own data; branch previews here hold no secrets. Run on
one emulator and one physical device, then repeat the sign-in, redirect and Back rows in a TWA build.

1. First run reaches sign-in, then a first-lesson action; a returning student sees continue.
2. Sign in; kill the app; still signed in. Wait past one hour; refresh works. Sign out; Back cannot
   restore the lesson.
3. Pick a topic, complete a multi-turn lesson with streaming visible, reopen and see progress.
4. Connect OpenRouter by redirect (with a Google sign-in) and by pasted key.
5. Keyboard, status and navigation bars, gesture and button Back, rotation, a large screen.
6. External links, YouTube embed and fullscreen, the account deletion prompt.
7. Airplane mode at cold start and mid-answer; background during a reply; process death.
8. Whether `window.Capacitor` and a plugin work on a `server.url` page.
9. Search the APK for keys and secrets.

## Related

The issue asks to track teaching gaps through #56 and #149. Both are closed, and the shell changes no
teaching logic: lessons still run through `lessonTurn` in `lib/core/lesson-turn.js`.
