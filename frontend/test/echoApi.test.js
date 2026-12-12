import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import axios from "axios";
import { apiBaseUrl, chatErrorMessage, createEchoApi } from "../src/utils/echoApi.js";

const user = { getIdToken: async () => "test-token" };
const ping = { success: true, message: "Pong! Server is awake." };
const reply = { success: true, response: "Hello!" };

function mockedApi(t, adapter) {
  const original = axios.defaults.adapter;
  t.after(() => { axios.defaults.adapter = original; });
  t.mock.method(console, "info", () => {});
  axios.defaults.adapter = adapter;
  return createEchoApi("https://api.example.test");
}

test("uses an explicit production origin and permits local development", () => {
  assert.equal(apiBaseUrl(" https://api.example.test/ "), "https://api.example.test");
  assert.equal(apiBaseUrl(undefined), null);
  assert.equal(apiBaseUrl("https://api.example.test/api"), null);
  assert.equal(apiBaseUrl("http://api.example.test", true), null);
  assert.equal(apiBaseUrl(undefined, true), "http://localhost:5001");
});

test("shares a cold-start probe and sends chat once after readiness", { timeout: 10000 }, async (t) => {
  let getCount = 0;
  let postCount = 0;
  const api = mockedApi(t, async (config) => {
    if (config.method === "get") {
      if (++getCount === 1) {
        await delay(3200);
        throw { response: { status: 503, headers: { "retry-after": "0" } } };
      }
      return { data: ping, status: 200, headers: {} };
    }
    postCount++;
    assert.equal(getCount, 2);
    assert.equal(config.timeout, 90_000);
    assert.equal(config.headers.Authorization, "Bearer test-token");
    return { data: reply, status: 200, headers: {} };
  });
  const warming = api.warm();
  assert.equal(api.warm(), warming);
  const chat = api.sendChat(user, { turnId: "stable-turn", message: "Hi" }, new AbortController().signal);
  await delay(50);
  assert.equal(postCount, 0);
  assert.equal(await chat, "Hello!");
  await warming;
  assert.equal(postCount, 1);
});

test("rejects an HTML catch-all instead of posting chat to the frontend", async (t) => {
  let requests = 0;
  const api = mockedApi(t, async () => {
    requests++;
    return { data: "<!doctype html>", status: 200, headers: {} };
  });
  await assert.rejects(api.sendChat(user, {}, new AbortController().signal), { code: "API_WRONG_SERVER" });
  assert.equal(requests, 1);
});

test("does not repeat an ambiguous POST and explicit retry preserves the turn ID", async (t) => {
  const turnIds = [];
  const api = mockedApi(t, async (config) => {
    if (config.method === "get") return { data: ping, status: 200, headers: {} };
    turnIds.push(JSON.parse(config.data).turnId);
    if (turnIds.length === 1) throw { code: "ECONNABORTED" };
    return { data: reply, status: 200, headers: {} };
  });
  const data = { turnId: "stable-turn", message: "Hi" };
  await assert.rejects(api.sendChat(user, data, new AbortController().signal), (error) => {
    assert.match(chatErrorMessage(error), /took too long/);
    return true;
  });
  assert.deepEqual(turnIds, ["stable-turn"]);
  assert.equal(await api.sendChat(user, data, new AbortController().signal), "Hello!");
  assert.deepEqual(turnIds, ["stable-turn", "stable-turn"]);
});

test("stopping during warm-up prevents the chat POST", async (t) => {
  let postCount = 0;
  const api = mockedApi(t, async (config) => {
    if (config.method === "post") postCount++;
    await delay(20);
    return { data: ping, status: 200, headers: {} };
  });
  const controller = new AbortController();
  const chat = api.sendChat(user, {}, controller.signal);
  controller.abort();
  await assert.rejects(chat, { name: "AbortError" });
  assert.equal(postCount, 0);
});
