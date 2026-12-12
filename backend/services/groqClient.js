import 'dotenv/config';
import OpenAI from 'openai';
import { createGroqService, DEFAULT_GROQ_MODEL, GROQ_TIMEOUT_MS, resolveGroqCredential } from './groq.js';
import { logTiming } from '../utils/timing.js';

const { variable, apiKey } = resolveGroqCredential(process.env);
const model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
const maxTokens = Number(process.env.GROQ_MAX_TOKENS);
const client = apiKey && new OpenAI({
    apiKey,
    baseURL: 'https://api.groq.com/openai/v1',
    maxRetries: 0,
    timeout: GROQ_TIMEOUT_MS,
});

if (process.env.OPENAI_MODEL && process.env.OPENAI_MODEL !== model) {
    logTiming('groq.legacy_model_ignored', { model });
}

if (variable) logTiming(apiKey ? 'groq.key_configured' : 'groq.key_invalid', { variable });

export const groqConfigured = Boolean(client);
export const completeChat = createGroqService(client, {
    model,
    maxTokens: Number.isSafeInteger(maxTokens) && maxTokens > 0 && maxTokens <= 65536 ? maxTokens : undefined,
});
