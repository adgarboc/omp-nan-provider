import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_MODELS_TIMEOUT_MS,
  NON_CHAT_MODEL_IDS,
  UNKNOWN_MODEL_LIMITS,
  listLiveModelIds,
  mergeLiveModels,
  staticModelIds,
} from "../src/catalog.ts";
import { NAN_MODELS } from "../src/models.generated.ts";

function fakeResponse({ ok = true, status = 200, payload } = {}) {
  return {
    ok,
    status,
    async json() {
      if (payload instanceof Error) throw payload;
      return payload;
    },
  };
}

test("live ids: reads data[].id and de-duplicates, preserving order", async () => {
  const ids = await listLiveModelIds({
    baseUrl: "http://localhost/v1",
    apiKey: "sk-test",
    fetchImpl: async () =>
      fakeResponse({
        payload: { data: [{ id: "qwen3.6" }, { id: " qwen3.6 " }, { id: "gemma4" }, { nope: true }] },
      }),
  });
  assert.deepEqual(ids, ["qwen3.6", "gemma4"]);
});

test("live ids: sends a bearer token and the /models path", async () => {
  let seen;
  await listLiveModelIds({
    baseUrl: "http://localhost/v1/",
    apiKey: "sk-test",
    fetchImpl: async (url, init) => {
      seen = { url, headers: init.headers };
      return fakeResponse({ payload: { data: [{ id: "x" }] } });
    },
  });
  assert.equal(seen.url, "http://localhost/v1/models");
  assert.equal(seen.headers.Authorization, "Bearer sk-test");
});

test("live ids: any failure falls back to undefined", async () => {
  const cases = [
    async () => fakeResponse({ ok: false, status: 401 }),
    async () => fakeResponse({ payload: {} }),
    async () => fakeResponse({ payload: { data: [] } }),
    async () => fakeResponse({ payload: { data: "nope" } }),
    async () => fakeResponse({ payload: new Error("bad json") }),
    async () => {
      throw new Error("network down");
    },
  ];
  for (const fetchImpl of cases) {
    const ids = await listLiveModelIds({ baseUrl: "http://localhost/v1", fetchImpl });
    assert.equal(ids, undefined);
  }
});

test("merge: known ids keep generated capabilities", () => {
  const merged = mergeLiveModels(["qwen3.6"]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, "qwen3.6");
  assert.equal(merged[0].contextWindow, 262_144);
  assert.deepEqual(merged[0].thinking.efforts, ["minimal", "low", "medium", "high", "xhigh", "max"]);
});

test("merge: non-chat ids never surface, image endpoints keep their runner", () => {
  const merged = mergeLiveModels(["flux-2-klein", "brand-new", "qwen3-embedding"]);
  assert.deepEqual(
    merged.map((model) => model.id),
    ["flux-2-klein", "brand-new"],
  );
  assert.equal(merged[0].api, "openai-images");
  assert.equal(merged[1].contextWindow, UNKNOWN_MODEL_LIMITS.contextWindow);
  assert.equal(merged[1].maxTokens, UNKNOWN_MODEL_LIMITS.maxTokens);
  assert.equal(merged[1].reasoning, false);
});

test("static catalog: 14 chat models, no non-chat ids, zero cost, sane limits", () => {
  assert.equal(NAN_MODELS.length, 14);
  const ids = staticModelIds();
  assert.equal(new Set(ids).size, ids.length);
  for (const model of NAN_MODELS) {
    assert.equal(NON_CHAT_MODEL_IDS[model.id], undefined, `${model.id} must not be a non-chat id`);
    assert.ok(model.contextWindow > 0, `${model.id} contextWindow`);
    assert.ok(model.maxTokens > 0, `${model.id} maxTokens`);
    assert.ok(model.input.includes("text"), `${model.id} input`);
    assert.deepEqual(model.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    assert.equal(model.compat.supportsStore, false);
    assert.equal(model.compat.supportsDeveloperRole, false);
  }
});

test("static catalog: documented overrides survive regeneration", () => {
  const byId = new Map(NAN_MODELS.map((model) => [model.id, model]));
  assert.equal(byId.get("deepseek-v4-flash").maxTokens, 32_768);
  assert.equal(byId.get("deepseek-v4-pro").maxTokens, 393_216);
  assert.equal(byId.get("qwen3.8-max").compat.maxTokensField, "max_completion_tokens");
  assert.equal(byId.get("glm5.3").compat.reasoningDisableMode, "lowest-effort");
  assert.deepEqual(byId.get("mimo-v2.6-flash").thinking.effortMap, { minimal: "low", xhigh: "max" });
});

test("static catalog: local-backend heuristics are pinned off", () => {
  for (const model of NAN_MODELS) {
    assert.equal(model.compat.qwenPreserveThinking, false);
    assert.equal(model.compat.replayReasoningContent, false);
  }
});

test("timeout default is the reference plugin's 3s budget", () => {
  assert.equal(DEFAULT_MODELS_TIMEOUT_MS, 3_000);
});
