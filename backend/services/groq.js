import { setTimeout as delay } from 'node:timers/promises';

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
export const GROQ_TIMEOUT_MS = 50000;
const MAX_RETRY_DELAY_MS = 2000;
const REASONING_MODELS = new Set(['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);

export function resolveGroqCredential(env) {
    for (const variable of ['GROQ_API_KEY', 'OPENAI_API_KEY']) {
        const key = env[variable]?.trim();
        if (key) return { variable, apiKey: key.startsWith('gsk_') && key.length > 4 ? key : undefined };
    }
    return {};
}

export class GroqError extends Error {
    constructor(status, code, message, retryAfter) {
        super(message);
        this.status = status;
        this.code = code;
        this.retryAfter = retryAfter;
    }
}

function retryDelay(error) {
    const headers = error.headers;
    const retryAfter = headers?.get?.('retry-after') ?? headers?.['retry-after'];
    if (retryAfter == null || retryAfter === '') return 750;
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(retryAfter);
    return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 750;
}

function toGroqError(error, deadline) {
    if (error instanceof GroqError) return error;
    if (deadline.aborted || error.constructor?.name === 'APIConnectionTimeoutError' || error.status === 504) {
        return new GroqError(504, 'AI_TIMEOUT', 'Echo took too long to respond. Please retry your message.');
    }
    if (error.status === 429) {
        return new GroqError(429, 'AI_RATE_LIMITED', 'Echo is receiving too many requests. Wait a moment and retry.', Math.ceil(retryDelay(error) / 1000));
    }
    if (error.code === 'context_length_exceeded' || error.status === 413) {
        return new GroqError(400, 'AI_CONTEXT_TOO_LONG', 'This conversation is too long for the model. Try a shorter message or start a new chat.');
    }
    if ([400, 401, 403, 404].includes(error.status)) {
        return new GroqError(503, 'AI_CONFIGURATION_ERROR', 'Echo’s AI service is unavailable. Please try again later.');
    }
    return new GroqError(503, 'AI_UNAVAILABLE', 'Echo’s AI service is temporarily unavailable. Please retry your message.');
}

export function createGroqService(client, { model = DEFAULT_GROQ_MODEL, timeoutMs = GROQ_TIMEOUT_MS, maxTokens = 2000 } = {}) {
    return async function completeChat({ messages, temperature, signal, onAttempt = () => {} }) {
        if (!client) {
            throw new GroqError(503, 'AI_NOT_CONFIGURED', 'Echo’s AI service is unavailable. Please try again later.');
        }

        const deadline = AbortSignal.timeout(timeoutMs);
        const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
        const startedAt = performance.now();
        const body = { model, messages, temperature, max_completion_tokens: maxTokens };
        if (REASONING_MODELS.has(model)) {
            body.reasoning_effort = 'low';
            body.include_reasoning = false;
        }

        try {
            for (let attempt = 1; ; attempt++) {
                requestSignal.throwIfAborted();
                const attemptStartedAt = performance.now();
                try {
                    const completion = await client.chat.completions.create(body, {
                        maxRetries: 0,
                        timeout: Math.max(1, Math.ceil(timeoutMs - (performance.now() - startedAt))),
                        signal: requestSignal,
                    });
                    requestSignal.throwIfAborted();
                    const content = completion.choices?.[0]?.message?.content;
                    if (typeof content !== 'string' || !content.trim()) {
                        throw new GroqError(502, 'AI_EMPTY_RESPONSE', 'Echo returned an empty reply. Please retry your message.');
                    }
                    onAttempt({ attempt, duration_ms: Math.round(performance.now() - attemptStartedAt), status: 200 });
                    return { content, model: completion.model || model, tokens: completion.usage?.total_tokens };
                } catch (error) {
                    onAttempt({ attempt, duration_ms: Math.round(performance.now() - attemptStartedAt), status: error.status, outcome: requestSignal.aborted ? 'aborted' : 'error' });
                    // A rate-limit rejection precedes generation. A timeout or transport failure is ambiguous.
                    if (attempt !== 1 || error.status !== 429 || requestSignal.aborted) throw error;
                    const waitMs = retryDelay(error);
                    const remainingMs = timeoutMs - (performance.now() - startedAt);
                    if (waitMs > MAX_RETRY_DELAY_MS || waitMs + 1000 >= remainingMs) throw error;
                    await delay(waitMs, undefined, { signal: requestSignal });
                }
            }
        } catch (error) {
            if (signal?.aborted) throw error;
            throw toGroqError(error, deadline);
        }
    };
}
