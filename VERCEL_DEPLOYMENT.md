# Deploy Echo

Echo serves the React app at `https://echo-ai-chat-bot.vercel.app` and the Express API at `https://echo-5j16.onrender.com`. Deploy the backend first so the new frontend can confirm readiness and read structured errors.

## 1. Deploy the API on Render

Use the existing Echo web service. Set the root directory to `backend`, the build command to `npm ci`, the start command to `npm start`, and the HTTP health check path to `/ping`. Use a supported Node.js LTS release such as Node.js 22. [Render Express deployment](https://render.com/docs/deploy-node-express-app) · [Render health checks](https://render.com/docs/health-checks)

| Render variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `FRONTEND_URL` | `https://echo-ai-chat-bot.vercel.app` |
| `GROQ_API_KEY` | Groq server credential stored in Render |
| `GROQ_MODEL` | `openai/gpt-oss-120b` |
| `GROQ_MAX_TOKENS` | Optional, defaults to `2000` |
| Firebase Admin credentials | Use the same Firebase project as Vercel, `echo-bots`. Set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`, or upload `serviceAccountKey.json` under Render Secret Files and set `FIREBASE_SERVICE_ACCOUNT_PATH=/etc/secrets/serviceAccountKey.json`. |

In the Render Environment screen, select **Edit** and **Add variable**. If the existing `OPENAI_API_KEY` value starts with `gsk_`, reuse that value in `GROQ_API_KEY`. If it starts with `sk-`, create a Groq key and save that in `GROQ_API_KEY`. Keep the Groq and Firebase Admin credentials in Render. When the patched commit is ready, use **Save, rebuild, and deploy** to apply the settings. [Render environment variables and secrets](https://render.com/docs/configure-environment-variables) · [Groq API keys](https://console.groq.com/keys)

The existing `OPENAI_API_KEY` setting can supply a Groq key while you migrate. `GROQ_MODEL` controls the model. Inspect the `server.startup` log for `firebase_configured: true` and `groq_configured: true`. These values confirm the clients initialized. A signed-in chat checks the credentials and provider response. [Firebase Admin setup](https://firebase.google.com/docs/admin/setup)

After Render deploys the commit, check readiness and the production browser origin:

```bash
curl --include --retry 8 --retry-max-time 80 --max-time 65 \
  --header 'Origin: https://echo-ai-chat-bot.vercel.app' \
  --header 'Accept: application/json' \
  https://echo-5j16.onrender.com/ping
```

Expect HTTP 200, `success: true`, `service: "echo"`, the matching `Access-Control-Allow-Origin`, and `X-Request-Id` and `Server-Timing` headers.

## 2. Build and promote the frontend on Vercel

1. Open the Vercel project for `echo-ai-chat-bot.vercel.app`. Verify that it tracks the correct production branch and uses the Vite preset and the `frontend` root directory. `frontend/vercel.json` sets `npm ci --include=dev` so Vercel installs the Vite and Tailwind build tools from the lockfile. Build with `npm run build`. Vite's output directory is `dist`. [Vercel install command](https://vercel.com/docs/project-configuration/vercel-json#installcommand)
2. Set `VITE_API_URL` to `https://echo-5j16.onrender.com` in the Production environment. Apply the same value to Preview if that environment should use this backend. Verify the existing `VITE_FIREBASE_*` values against the Firebase project that Render authenticates.
3. Build the patched commit. Check the Vercel build log if it fails. Once the deployment is ready, confirm the production alias serves that commit. Vercel applies environment changes when it builds a new deployment. [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

When testing from a separate preview origin, configure that exact trusted origin in Render's `FRONTEND_URL`. The production origin is included by the backend. Keep the production `FRONTEND_URL` for canonical share links when you finish preview testing.

## 3. Verify the hosted application

1. In Firebase Authentication for `echo-bots`, enable **Google** and **Email/Password**. Confirm `echo-ai-chat-bot.vercel.app` is listed under **Authorized domains**. [Google sign-in setup](https://firebase.google.com/docs/auth/web/google-signin) · [Email/Password setup](https://firebase.google.com/docs/auth/web/password-auth)
2. Open the production site after a normal idle period with DevTools Network open. Check that the login screen renders while `/ping` warms the API. A sleeping Render instance can return a startup response before it returns JSON. [Render cold starts](https://render.com/docs/free#spinning-down-on-idle)
3. Verify both auth paths with accounts you control. Create an account with **Email/Password**, sign out, and sign back in. Then use **Continue with Google**, select your Google account, and confirm that Echo returns to chat. A Gmail address can be used with either method. Email/Password uses the password created for Echo.
4. Open a new chat, select **Debugger**, and send a prompt. Confirm that Echo waits for `/ping` before making one authenticated `/api/chat` request. Check the response model and `firebase_auth` and `groq` server timings.
5. Send a follow-up that depends on the first exchange. Open the conversation from the sidebar after a reload and confirm that both exchanges and the title are present.
6. Stop a pending reply and confirm that the request cancels and the saved history stays at the last completed exchange. In a preview environment, simulate a failed reply, click **Retry message**, and confirm that the saved history contains a single copy of the exchange.
7. If a request still fails, record the request path, displayed error, deployment ID, HTTP status, and `X-Request-Id`. Match the ID with the Render logs. The browser logs `firebase_session`, `firebase_auth_error`, `firebase_token`, `backend_startup`, and `chat_request`. Render logs `server.startup`, `firebase_auth`, `groq.attempt`, and `http.request`. Share paths and status codes only when an authentication request contains private input.

## Local checks

Run `npm ci` and `npm test` in `backend` and `frontend`, then `npm run build` in `frontend`. For an interactive test, start the API with `npm start` in `backend` and start Vite with `npm run dev` in `frontend`. Set `VITE_API_URL=http://localhost:5001` and supply the corresponding Firebase web and Admin configuration through local environment files. [Backend setup](backend/README.md)
