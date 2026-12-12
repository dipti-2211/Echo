import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createGroqService, resolveGroqCredential } from '../services/groq.js';

const messages = [{ role: 'user', content: 'Hello, Echo' }];
const completion = { choices: [{ message: { content: 'Hello!' } }] };
const clientWith = (create) => ({ chat: { completions: { create } } });

test('prefers the Groq key and accepts an existing Groq key under the legacy variable', () => {
    assert.deepEqual(resolveGroqCredential({ GROQ_API_KEY: ' gsk_fixture-preferred ', OPENAI_API_KEY: 'gsk_fixture-legacy' }), {
        variable: 'GROQ_API_KEY', apiKey: 'gsk_fixture-preferred',
    });
    assert.deepEqual(resolveGroqCredential({ OPENAI_API_KEY: 'gsk_fixture-legacy' }), {
        variable: 'OPENAI_API_KEY', apiKey: 'gsk_fixture-legacy',
    });
});

test('never selects an OpenAI credential for the Groq endpoint', () => {
    assert.deepEqual(resolveGroqCredential({ OPENAI_API_KEY: 'sk-fixture' }), {
        variable: 'OPENAI_API_KEY', apiKey: undefined,
    });
    assert.deepEqual(resolveGroqCredential({ GROQ_API_KEY: 'sk-fixture', OPENAI_API_KEY: 'gsk_fixture-legacy' }), {
        variable: 'GROQ_API_KEY', apiKey: undefined,
    });
});

test('keeps GPT-OSS 120B, low reasoning, and a finite SDK timeout', async () => {
    const complete = createGroqService(clientWith((body, options) => {
        assert.equal(body.model, 'openai/gpt-oss-120b');
        assert.equal(body.reasoning_effort, 'low');
        assert.equal(body.include_reasoning, false);
        assert.deepEqual(body.messages, messages);
        assert.equal(body.temperature, 0);
        assert.equal(options.maxRetries, 0);
        assert.ok(options.timeout > 0 && options.timeout <= 50000);
        return completion;
    }));
    assert.equal((await complete({ messages, temperature: 0 })).content, 'Hello!');
});

test('omits GPT-OSS reasoning flags for a different model', async () => {
    const complete = createGroqService(clientWith((body) => {
        assert.equal(body.model, 'llama-3.3-70b-versatile');
        assert.ok(!Object.hasOwn(body, 'reasoning_effort'));
        assert.ok(!Object.hasOwn(body, 'include_reasoning'));
        return completion;
    }), { model: 'llama-3.3-70b-versatile' });
    await complete({ messages });
});

test('retries a rate-limit rejection once within the budget', async () => {
    let calls = 0;
    const complete = createGroqService(clientWith(() => {
        if (++calls === 1) throw { status: 429, headers: { 'retry-after': '0' } };
        return completion;
    }));
    assert.equal((await complete({ messages })).content, 'Hello!');
    assert.equal(calls, 2);
});

test('bounds repeated rate limits and respects longer Retry-After values', async () => {
    for (const [retryAfter, expectedCalls] of [['0', 2], ['6', 1]]) {
        let calls = 0;
        const complete = createGroqService(clientWith(() => {
            calls++;
            throw { status: 429, headers: { 'retry-after': retryAfter } };
        }));
        await assert.rejects(complete({ messages }), { status: 429, code: 'AI_RATE_LIMITED' });
        assert.equal(calls, expectedCalls);
    }
});

test('does not repeat ambiguous Groq failures or empty responses', async () => {
    for (const failure of [new Error('connection reset'), { status: 503 }, { status: 504 }, null]) {
        let calls = 0;
        const complete = createGroqService(clientWith(() => {
            calls++;
            if (failure) throw failure;
            return { choices: [] };
        }));
        await assert.rejects(complete({ messages }));
        assert.equal(calls, 1);
    }
});

test('times out a slow provider without submitting another completion', async () => {
    let calls = 0;
    const complete = createGroqService(clientWith(async (_, { signal }) => {
        calls++;
        await delay(1000, undefined, { signal });
        return completion;
    }), { timeoutMs: 20 });
    await assert.rejects(complete({ messages }), { status: 504, code: 'AI_TIMEOUT' });
    assert.equal(calls, 1);
});

test('cancels an in-flight provider call when the caller aborts', async () => {
    const controller = new AbortController();
    let upstreamSignal;
    const complete = createGroqService(clientWith(async (_, { signal }) => {
        upstreamSignal = signal;
        await delay(1000, undefined, { signal });
        return completion;
    }));
    const promise = complete({ messages, signal: controller.signal });
    controller.abort();
    await assert.rejects(promise, { name: 'AbortError' });
    assert.equal(upstreamSignal.aborted, true);
});
