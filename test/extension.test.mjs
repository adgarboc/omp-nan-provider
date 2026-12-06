import assert from "node:assert/strict";
import { test } from "node:test";
import nanProviderExtension, {
  API_KEY_ENV,
  DEFAULT_BASE_URL,
  PROVIDER_ID,
  STATIC_MODELS,
  resolveBaseUrl,
} from "../src/index.ts";
import { NAN_IMAGE_MODELS } from "../src/images.ts";
import { NAN_MODELS } from "../src/models.generated.ts";

function fakePi() {
  const calls = [];
  return {
    calls,
    registerProvider(name, config) {
      calls.push({ name, config });
    },
  };
}

test("resolveBaseUrl: default, override, trailing slash", () => {
  assert.equal(resolveBaseUrl({}), DEFAULT_BASE_URL);
  assert.equal(resolveBaseUrl({ NAN_BASE_URL: "http://127.0.0.1:1234/v1/" }), "http://127.0.0.1:1234/v1");
  assert.equal(resolveBaseUrl({ NAN_BASE_URL: "   " }), DEFAULT_BASE_URL);
});

test("registers the nan provider with omp's declarative config", () => {
  const pi = fakePi();
  nanProviderExtension(pi);
  assert.equal(pi.calls.length, 1);
  const { name, config } = pi.calls[0];
  assert.equal(name, PROVIDER_ID);
  assert.equal(config.baseUrl, DEFAULT_BASE_URL);
  assert.equal(config.apiKey, API_KEY_ENV);
  assert.equal(config.api, "openai-completions");
  assert.equal(config.models.length, NAN_MODELS.length + NAN_IMAGE_MODELS.length);
  assert.equal(typeof config.fetchDynamicModels, "function");
  assert.equal(config.oauth.name, "NaN Builders");
  assert.equal(typeof config.oauth.login, "function");
  assert.equal(config.usage.id, "nan");
  assert.equal(typeof config.usage.fetchUsage, "function");
});

test("image endpoints register on openai-images, never as chat", () => {
  assert.equal(NAN_IMAGE_MODELS.length, 2);
  for (const model of NAN_IMAGE_MODELS) {
    assert.equal(model.api, "openai-images");
    assert.equal(model.reasoning, false);
    assert.equal(model.thinking, undefined);
    assert.equal(model.compat, undefined);
  }
  const registered = STATIC_MODELS.filter((model) => model.api === "openai-images");
  assert.deepEqual(
    registered.map((model) => model.id),
    ["flux-2-klein", "qwen-image-2.1"],
  );
});

test("fetchDynamicModels: merges live ids and keeps image endpoints", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    async json() {
      return { data: [{ id: "qwen3.6" }, { id: "flux-2-klein" }, { id: "brand-new" }, { id: "kokoro" }] };
    },
  });
  try {
    const pi = fakePi();
    nanProviderExtension(pi);
    const models = await pi.calls[0].config.fetchDynamicModels("sk-test");
    assert.deepEqual(
      models.map((model) => model.id),
      ["qwen3.6", "flux-2-klein", "brand-new"],
    );
    assert.equal(models[1].api, "openai-images");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchDynamicModels: a failed live fetch keeps the static catalog as fallback", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  try {
    const pi = fakePi();
    nanProviderExtension(pi);
    const models = await pi.calls[0].config.fetchDynamicModels(undefined);
    assert.deepEqual(models, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a host without registerProvider is a no-op, not a crash", () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    assert.doesNotThrow(() => nanProviderExtension({}));
    assert.equal(warnings.length, 1);
  } finally {
    console.warn = originalWarn;
  }
});
