import assert from "node:assert/strict";
import { test } from "node:test";
import { loginNan } from "../src/login.ts";

function callbacks(key, fetchImpl, progress = []) {
  return {
    onPrompt: async () => key,
    onProgress: (message) => progress.push(message),
    fetch: fetchImpl,
  };
}

function response({ ok = true, status = 200, payload = { data: [{ id: "qwen3.6" }] } } = {}) {
  return {
    ok,
    status,
    async json() {
      if (payload instanceof Error) throw payload;
      return payload;
    },
  };
}

test("login: accepts a valid sk- key and probes /models before storing it", async () => {
  const progress = [];
  let seenUrl;
  const key = await loginNan(
    callbacks(" sk-test ", async (url, init) => {
      seenUrl = { url, auth: init.headers.Authorization };
      return response();
    }, progress),
  );
  assert.equal(key, "sk-test");
  assert.match(seenUrl.url, /\/v1\/models$/);
  assert.equal(seenUrl.auth, "Bearer sk-test");
  assert.equal(progress.length, 1);
});

test("login: rejects platform tokens before any network call", async () => {
  let called = false;
  await assert.rejects(
    loginNan(
      callbacks("nan_pat_abc", async () => {
        called = true;
        return response();
      }),
    ),
    /Platform tokens/,
  );
  assert.equal(called, false);
});

test("login: rejects non sk- keys and empty input", async () => {
  await assert.rejects(loginNan(callbacks("abc", async () => response())), /start with sk-/);
  await assert.rejects(loginNan(callbacks("   ", async () => response())), /required/);
});

test("login: rejects a 401 without persisting the key", async () => {
  await assert.rejects(loginNan(callbacks("sk-test", async () => response({ ok: false, status: 401 }))), /401/);
});

test("login: rejects any other failed probe", async () => {
  await assert.rejects(loginNan(callbacks("sk-test", async () => response({ ok: false, status: 500 }))), /500/);
});

test("login: rejects a malformed or empty roster", async () => {
  await assert.rejects(loginNan(callbacks("sk-test", async () => response({ payload: {} }))), /data array/);
  await assert.rejects(loginNan(callbacks("sk-test", async () => response({ payload: { data: [] } }))), /no model ids/);
});

test("login: surfaces a network failure", async () => {
  await assert.rejects(
    loginNan(
      callbacks("sk-test", async () => {
        throw new Error("ECONNREFUSED");
      }),
    ),
    /ECONNREFUSED/,
  );
});
