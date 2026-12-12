import axios from "axios";

const CHAT_TIMEOUT_MS = 90_000;
const WARMUP_BUDGET_MS = 75_000;
const PING_TIMEOUT_MS = 65_000;
const READY_TTL_MS = 30_000;
const TOKEN_TIMEOUT_MS = 20_000;
const STARTUP_STATUSES = new Set([408, 429, 502, 503, 504]);

class EchoApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function logClientTiming(event, startedAt, fields) {
  console.info({ event, duration_ms: Math.round(performance.now() - startedAt), ...fields });
}

export function apiBaseUrl(value, allowLocal = false) {
  try {
    const url = new URL(value?.trim() || (allowLocal ? "http://localhost:5001" : ""));
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol === "https:" || (allowLocal && local && url.protocol === "http:")) &&
        url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password) {
      return url.origin;
    }
  } catch {
    // A missing or invalid production API URL must not send requests to the frontend.
  }
  return null;
}

export function createEchoApi(baseURL) {
  const client = axios.create({ baseURL, timeout: CHAT_TIMEOUT_MS });
  let warming;
  let readyAt;

  async function request(config) {
    if (!baseURL) {
      throw new EchoApiError("API_NOT_CONFIGURED", "Echo’s server address is missing or invalid. Please try again later.");
    }
    return client.request(config);
  }

  async function probe() {
    const startedAt = performance.now();
    for (let attempt = 1; attempt <= 10; attempt++) {
      const attemptStartedAt = performance.now();
      const remaining = WARMUP_BUDGET_MS - (attemptStartedAt - startedAt);
      if (remaining <= 0) break;

      try {
        const response = await request({
          method: "GET",
          url: "/ping",
          timeout: Math.max(1, Math.round(Math.min(remaining, PING_TIMEOUT_MS))),
          headers: { Accept: "application/json" },
        });
        if (response.data?.success !== true ||
            (response.data.service !== "echo" && response.data.message !== "Pong! Server is awake.")) {
          throw new EchoApiError("API_WRONG_SERVER", "Echo’s server address did not return its health check. Please try again later.");
        }
        readyAt = performance.now();
        logClientTiming("backend_startup", startedAt, {
          outcome: "ready",
          attempts: attempt,
          request_id: response.headers["x-request-id"],
          server_timing: response.headers["server-timing"],
        });
        return;
      } catch (error) {
        const status = error.response?.status;
        logClientTiming("backend_ping", attemptStartedAt, { attempt, status, outcome: error.code || "error" });
        if (error instanceof EchoApiError) throw error;
        if (status && !STARTUP_STATUSES.has(status)) {
          throw new EchoApiError("API_PING_FAILED", "Echo’s server could not complete its health check. Please try again later.");
        }
        const retryAfterMs = Number(error.response?.headers?.["retry-after"]) * 1000;
        const waitMs = Math.max(Math.min(2000 * 2 ** (attempt - 1), 10_000), Number.isFinite(retryAfterMs) ? retryAfterMs : 0);
        if (attempt === 10 || performance.now() - startedAt + waitMs >= WARMUP_BUDGET_MS) break;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
    logClientTiming("backend_startup", startedAt, { outcome: "unavailable" });
    throw new EchoApiError("API_UNAVAILABLE", "Echo’s server is taking longer than expected to start. Please retry in a moment.");
  }

  function warm() {
    if (readyAt !== undefined && performance.now() - readyAt < READY_TTL_MS) return Promise.resolve();
    if (!warming) warming = probe().finally(() => { warming = undefined; });
    return warming;
  }

  async function sendChat(user, data, signal) {
    const requestId = crypto.randomUUID();
    const [token] = await Promise.all([getFirebaseToken(user, requestId), warm()]);
    signal.throwIfAborted();

    const startedAt = performance.now();
    try {
      const response = await request({
        method: "POST",
        url: "/api/chat",
        data,
        signal,
        headers: { Authorization: `Bearer ${token}`, "X-Request-Id": requestId },
      });
      if (response.data?.success !== true || typeof response.data.response !== "string" || !response.data.response.trim()) {
        throw new EchoApiError("CHAT_BAD_RESPONSE", "Echo returned an unreadable reply. Please retry your message.");
      }
      logClientTiming("chat_request", startedAt, {
        request_id: response.headers["x-request-id"] || requestId,
        status: response.status,
        server_timing: response.headers["server-timing"],
        outcome: "ok",
      });
      return response.data.response;
    } catch (error) {
      const status = error.response?.status;
      if (!signal.aborted && (!status || STARTUP_STATUSES.has(status))) readyAt = undefined;
      logClientTiming("chat_request", startedAt, {
        request_id: error.response?.headers?.["x-request-id"] || requestId,
        server_timing: error.response?.headers?.["server-timing"],
        status,
        outcome: error.response?.data?.code || error.code || "error",
      });
      throw error;
    }
  }

  return { request, sendChat, warm };
}

async function getFirebaseToken(user, requestId) {
  const startedAt = performance.now();
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new EchoApiError("AUTH_TIMEOUT", "Sign-in verification is taking longer than expected. Please retry.")), TOKEN_TIMEOUT_MS);
    });
    const token = await Promise.race([user.getIdToken(), deadline]);
    logClientTiming("firebase_token", startedAt, { request_id: requestId, outcome: "ok" });
    return token;
  } catch (error) {
    logClientTiming("firebase_token", startedAt, { request_id: requestId, outcome: error.code || "error" });
    if (error instanceof EchoApiError) throw error;
    if (error.code === "auth/network-request-failed") {
      throw new EchoApiError("AUTH_NETWORK", "Echo could not verify your sign-in. Check your connection and retry.");
    }
    throw new EchoApiError("AUTH_FAILED", "Echo could not verify your session. Please sign in again.");
  } finally {
    clearTimeout(timer);
  }
}

export function chatErrorMessage(error) {
  if (error instanceof EchoApiError) return error.message;
  const { status, data } = error.response || {};
  if (data?.success === false && typeof data.code === "string" && typeof data.message === "string") return data.message;
  if (status === 401 || status === 403) return "Echo could not verify your session. Please sign in again.";
  if (status === 429) return "Echo is receiving too many requests. Wait a moment and retry.";
  if (status === 504 || ["ECONNABORTED", "ETIMEDOUT"].includes(error.code)) {
    return "Echo took too long to respond. Please retry your message.";
  }
  if (!status) return "Echo could not connect. Check your connection and retry your message.";
  return "Echo could not finish this reply. Please retry your message.";
}

const localBrowser = ["localhost", "127.0.0.1", "[::1]"].includes(globalThis.location?.hostname);
export const echoApi = createEchoApi(apiBaseUrl(import.meta.env?.VITE_API_URL, import.meta.env?.DEV || localBrowser));
