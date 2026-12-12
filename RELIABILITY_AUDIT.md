# Echo reliability audit

The production frontend is serving a 30,000 ms chat timeout. GitHub `main` at `d7a9e0693272` already specifies 90,000 ms, and its Vercel check reports failure. The live bundle uses `https://echo-5j16.onrender.com` for chat, titles, and sharing. That host returned Echo JSON once ready. [Production bundle](https://echo-ai-chat-bot.vercel.app/assets/index-C_18gDmc.js) · [GitHub source commit](https://github.com/dipti-2211/Echo/commit/d7a9e06932721f260da4958f9d23682df0fc68d9) · [Vercel deployment check](https://vercel.com/dipti-singhs-projects-e7c9c131/echo/2aSaNv7CDpwSuZQudn9w3soG4Mdd)

An initial request to Render `/ping` got HTTP 503 with `Retry-After: 5`. The subsequent `/api/health` check completed in 16.6 seconds, and a ready `/ping` check completed in 318 ms. The live frontend makes no `/ping` request. A chat sent during that startup window can hit the Render edge before Express, Firebase Admin, or Groq handles it. Render documents spin-up delays of about a minute for idle free services. [Render startup behavior](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts)

## What produced the timeout

| Surface | Evidence |
| --- | --- |
| Production Axios chat request | The shipped `POST /api/chat` uses `timeout:3e4`, or 30,000 ms. Axios defaults to `0` in that bundle, and the title and share calls supply no timeout. |
| Current source and history | `Chat.jsx` set 90,000 ms at `d7a9e0693272`. The reviewed historical chat revisions use 30,000 ms or omit a timeout. The repository search found no 3,000 ms Axios config, interceptor, request wrapper, health check, or abort deadline. |
| Three-second timers | The shipped password-reset modal closes after 3,000 ms. Firebase's bundled message-channel code has a 3,000 ms acknowledgment timer that throws `Error("timeout")`. The local reset feedback now stays visible until dismissal. |
| Source of the reported wording | The exact `timeout of 3000ms exceeded` error remains unverified. The affected browser's failed request URL, initiator, and loaded asset filename would identify the source if the message recurs. The tested production bundle and GitHub source establish a stale deployment and a startup gap. The Vercel build log was outside the available project access. |

The original backend started a concurrent Groq completion for each new chat title, used the SDK's default retry behavior, and ignored the selected persona's prompt in the active route. The old deployment guide used `OPENAI_MODEL`, while `server.js` selected `GROQ_MODEL`. The dormant MongoDB chat controller also had its own model selection. The credential-less Firebase middleware previously accepted any bearer value. A failed chat could leave error text in the next model prompt, and concurrent Firestore saves used a read-then-overwrite sequence.

## Changes

- **Startup and deadlines.** Page load starts a shared background `/ping`. The login screen and Firebase initialization proceed independently. Sending during startup waits for Echo's readiness JSON. Startup probes back off within 75 seconds, followed by one chat POST with a 90-second deadline. The client normalizes `VITE_API_URL` and recognizes a misrouted HTML response. The localhost fallback is available for local use.
- **Groq.** `GROQ_MODEL` is canonical and defaults to `openai/gpt-oss-120b`. GPT-OSS requests use low reasoning effort. A 50-second total Groq budget covers the initial call and at most one retry after a short 429 rejection. SDK retries are disabled. Ambiguous failures return an actionable error and can be retried from the chat view. Existing `OPENAI_API_KEY` deployments can migrate with a Groq-prefixed key. [Groq reasoning parameters](https://console.groq.com/docs/reasoning)
- **Retries and storage.** Retry reuses the same turn ID and question. The backend prevents overlapping generation for that user's turn and can replay a completed reply for five minutes within the same process and cache capacity. A restart or another service instance has a separate cache. The browser saves completed question/reply pairs with atomic Firestore appends and can retry queued saves in order without resubmitting to Groq. Chat context contains recent completed exchanges up to a 100 KB text budget. Older Firestore conversations retain their full saved history. [Firestore array updates](https://firebase.google.com/docs/firestore/manage-data/add-data#update_elements_in_an_array)
- **Titles and cancellation.** New chats receive a title derived from their first prompt once the first exchange succeeds. The legacy title endpoint uses the same rule. Stop and conversation navigation abort browser work and discard late replies. Express cancels its Groq call when it observes a disconnect. The existing layout and styling are preserved, with retry controls in the existing message area when needed.
- **Authentication and diagnostics.** Protected routes require a verified Firebase ID token, including Firebase anonymous sign-in tokens for guests. Missing Admin credentials fail closed. Browser timing distinguishes Firebase session restoration, token retrieval, readiness, and the chat request. Express logs startup, Firebase verification, Groq attempts, and request duration. Chat request IDs connect the browser and server logs, and responses expose `Server-Timing`. Logs use timings and status codes in place of credentials and prompt content.

The mounted frontend uses Firestore for private chat history. The legacy MongoDB/JWT chat routes and duplicate `ChatArea` implementation are outside the mounted production chat path. The public share path still relies on its existing in-memory fallback when MongoDB is disconnected, so links created in that mode are tied to the backend process.

## Authentication and Render configuration

- **Email and password.** A single live sign-in with a synthetic address returned Firebase `INVALID_LOGIN_CREDENTIALS`. Echo displayed **Wrong password** and kept that message visible after switching to sign-up. The local fix uses a neutral **New to Echo?** hint for missing accounts and rejected passwords, offers **Create an account** in the same card, and clears the password and stale notice on mode changes. The reset dialog uses the same confirmation for an accepted request and a missing address. [Firebase email enumeration protection](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection)
- **Google.** The live Firebase project configuration lists `echo-ai-chat-bot.vercel.app` as an authorized domain. **Continue with Google** opened the Firebase OAuth popup, the authorization URL was created successfully, and Google's sign-in page returned HTTP 200. That verifies the public handoff. The authenticated callback and return to chat were tested with a local Firebase test double. A Gmail address can be used with a Google account or with an Echo Email/Password account. [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin) · [Firebase password authentication](https://firebase.google.com/docs/auth/web/password-auth)
- **Render credentials.** The screenshot shows an `OPENAI_API_KEY` variable with a masked value. Reuse a Groq `gsk_` credential as `GROQ_API_KEY`. An OpenAI `sk-` key needs to be replaced with a Groq credential for this backend. The patched startup logs identify the selected variable by name and report `firebase_configured` and `groq_configured`. Confirm the Firebase Admin credentials for `echo-bots` in the service's variables, secret files, or linked groups. Firebase login runs in the browser. Render independently verifies the resulting ID token before calling Groq. [Render environment settings](https://render.com/docs/configure-environment-variables) · [Groq OpenAI compatibility](https://console.groq.com/docs/openai)
- **API origin errors.** A direct browser POST with the Render origin received a generic 500 from the shipped API. That origin is outside the API's browser allowlist. The patched path responds with a structured 403 for a disallowed origin, and the local test confirms requests from the Vercel origin still reach Firebase verification.

## Modified files

| Files | Purpose |
| --- | --- |
| `frontend/src/App.jsx`, `frontend/src/utils/echoApi.js` | Background readiness, API configuration, authentication timings, request handling, and view lifecycle. |
| `frontend/src/components/Login.jsx`, `frontend/src/components/ResetPasswordModal.jsx`, `frontend/src/utils/authFeedback.js` | Inline sign-up guidance, Google popup recovery, password reset privacy, and authentication request handling. |
| `frontend/src/components/Chat.jsx` | Safe retry, cancellation, context, deterministic titles, and Firestore writes. |
| `frontend/src/components/ShareButton.jsx`, `frontend/src/components/SharedConversationPage.jsx` | Use the same API origin, readiness check, and deadline for sharing. |
| `backend/server.js`, `backend/services/groq.js`, `backend/services/groqClient.js`, `backend/utils/timing.js` | Readiness, API error codes, provider config and retry policy, turn handling, and timings. |
| `backend/firebaseAdmin.js`, `backend/middleware/verifyToken.js`, `backend/.gitignore` | Load Admin credentials, verify requests, and ignore the local service-account file. |
| `backend/controllers/chatController.js` | Use the same model and provider config in the legacy handler. |
| `backend/package.json`, `backend/test/groq.test.js`, `frontend/package.json`, `frontend/test/echoApi.test.js`, `frontend/test/authFeedback.test.js` | Regression tests and test commands using Node's built-in runner. |
| `README.md`, `backend/README.md`, `PRE_DEPLOYMENT_CHECKLIST.md`, `VERCEL_DEPLOYMENT.md`, `RELIABILITY_AUDIT.md`, `frontend/FORGOT_PASSWORD_GUIDE.md` | Correct the setup, authentication and deployment instructions and record audit findings. |

## Verification

| Check | Result |
| --- | --- |
| Groq regressions | 9 passed with Node's test runner. Covered the key migration, model and reasoning settings, bounded 429 retry, ambiguous failure, deadline, and abort. |
| Frontend API regressions | 5 passed with the repository's Axios 1.13.2 bundle loaded using locally available transitive modules. Covered a 503 delayed past three seconds, shared warm-up, the 90-second deadline, wrong-origin HTML, cancellation before POST, and explicit retry. |
| Authentication feedback regressions | 5 passed. Covered generic Firebase credentials, weak passwords, popup failures, provider errors, and password reset confirmation. |
| Express integration | 11 passed using local Express with in-memory HTTP and Firebase Admin, Groq, and MongoDB test doubles. Covered allowed and rejected origins, the route handlers, missing/invalid/expired credentials, duplicate turns, memory, persona, title, cancellation, timings, and sharing. |
| React DOM journeys | 14 passed with React and jsdom, simulated Firebase and Firestore, and controlled Axios responses. Covered sign-up, sign-in, Google popup recovery, reset, warm-up, reply retry, reloading conversations, saving in order, persona changes, navigation, and Stop. |
| Full production build and authenticated hosted smoke test | Pending. The local registry could not resolve during `npm ci`, and the cache lacked packages required by the lockfiles. `npm run build` could not start Vite. The edited JSX was transpiled and the application flow was exercised in the local React harness. The hosted smoke test should create a test account, sign back in with Email/Password, complete a Google popup with an account you control, then send a chat after each sign-in. |

## Deployment

Deploy `backend` to the existing Render service first with `GROQ_MODEL=openai/gpt-oss-120b` and server-side Firebase Admin and Groq credentials. Then build `frontend` on Vercel with production `VITE_API_URL=https://echo-5j16.onrender.com` and verify the production alias points to the successful deployment. The [deployment guide](VERCEL_DEPLOYMENT.md) includes each environment setting, the CORS readiness check, and the post-deploy smoke test.

### Vercel build failure on `71a6a9bc`

The Vercel build used `npm install` over 29,679 files checked into `frontend/node_modules`. The tracked Tailwind CSS 3.4.19 package had `lib/util/dataTypes.js`, which requires `./math-operators`, and was missing `lib/util/math-operators.js`. I reproduced that exact PostCSS error from a checkout of the deployed commit. The Tailwind tarball verified against `package-lock.json` contains the missing file. Replacing Tailwind in the reproduction advanced the build to another missing package, React Router DOM, which is declared in the same lockfile.

The follow-up removes the generated dependency tree from Git and sets Vercel's `installCommand` to `npm ci --include=dev`. An actual clean build remains the release check. The sandbox could load and validate the lockfile from the frontend directory, and the first uncached dependency blocked the offline install. [npm clean installs](https://docs.npmjs.com/cli/commands/npm-ci/) · [Vercel install configuration](https://vercel.com/docs/project-configuration/vercel-json#installcommand)
