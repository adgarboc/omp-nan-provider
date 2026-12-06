import assert from "node:assert/strict";
import { test } from "node:test";
import { createNanUsageProvider, mapNanUsage } from "../src/usage.ts";

const NOW = 1_800_000_000_000;

const PAYLOAD = {
  object: "usage.report",
  credits: {
    period_start: "2026-11-02T00:00:00Z",
    period_end: "2026-12-02T00:00:00Z",
    allowance: 7000,
    used: 936.7,
    remaining: 6063.3,
    pack_credits: 0,
    pack_expires_at: null,
    frozen: false,
  },
  totals: {
    total_tokens: 1234,
    api_requests: 5,
    credits: 10,
    by_model: [
      { model: "qwen3.6", total_tokens: 1000, api_requests: 4, cached_tokens: 0, prompt_tokens: 900, completion_tokens: 100, credits: 0 },
      { model: "deepseek-v4-flash", total_tokens: 234, api_requests: 1, cached_tokens: 0, prompt_tokens: 200, completion_tokens: 34, credits: 10 },
      { model: "retired-model", total_tokens: 0, api_requests: 0, credits: 0 },
    ],
  },
  all_time: { total_tokens: 100_000, api_requests: 42, cached_at: "2026-12-01T00:00:00Z" },
};

test("maps credits to the billing-period window", () => {
  const report = mapNanUsage(PAYLOAD, NOW);
  assert.equal(report.provider, "nan");
  assert.equal(report.fetchedAt, NOW);
  const credits = report.limits.find((limit) => limit.id === "credits");
  assert.deepEqual(credits.amount, { used: 936.7, limit: 7000, remaining: 6063.3, unit: "credits" });
  assert.equal(credits.window.id, "billing-period");
  assert.equal(credits.window.resetsAt, Date.parse("2026-12-02T00:00:00Z"));
});

test("maps per-model totals, uses friendly names and skips empty rows", () => {
  const report = mapNanUsage(PAYLOAD, NOW);
  const models = report.limits.filter((limit) => limit.id.startsWith("model:"));
  assert.deepEqual(
    models.map((limit) => limit.id),
    ["model:qwen3.6", "model:deepseek-v4-flash"],
  );
  assert.equal(models[0].label, "Qwen3.6 35B-A3B");
  assert.equal(models[0].amount.unit, "credits");
  assert.equal(models[0].amount.used, 0);
  assert.match(models[0].notes.join(" "), /1,000 tokens/);
  assert.match(models[0].notes.join(" "), /4 requests/);
  assert.equal(models[1].scope.modelId, "deepseek-v4-flash");
});

test("carries the period and all-time totals as metadata", () => {
  const report = mapNanUsage(PAYLOAD, NOW);
  assert.equal(report.metadata.periodStart, "2026-11-02T00:00:00Z");
  assert.equal(report.metadata.periodEnd, "2026-12-02T00:00:00Z");
  assert.equal(report.metadata.allTime.tokens, 100_000);
  assert.equal(report.metadata.allTime.requests, 42);
});

test("reports frozen accounts and pack credits as notes", () => {
  const report = mapNanUsage(
    {
      credits: { allowance: 100, used: 100, remaining: 0, frozen: true, pack_credits: 50, pack_expires_at: "2026-12-31" },
    },
    NOW,
  );
  const credits = report.limits[0];
  assert.match(credits.notes.join(" "), /frozen/);
  assert.match(credits.notes.join(" "), /50 pack credits/);
  assert.match(credits.notes.join(" "), /2026-12-31/);
});

test("accepts a per-model-only payload and rejects unusable ones", () => {
  const onlyModels = mapNanUsage({ totals: { by_model: [{ model: "qwen3.6", total_tokens: 5, credits: 1 }] } }, NOW);
  assert.equal(onlyModels.limits.length, 1);
  assert.equal(onlyModels.limits[0].id, "model:qwen3.6");

  for (const payload of [null, {}, { credits: {} }, { totals: { by_model: [] } }, "nope", 42]) {
    assert.equal(mapNanUsage(payload, NOW), null);
  }
});

function fakeResponse({ ok = true, status = 200, payload = PAYLOAD, headers = {} } = {}) {
  return {
    ok,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    async json() {
      if (payload instanceof Error) throw payload;
      return payload;
    },
  };
}

function params(overrides = {}) {
  return {
    provider: "nan",
    credential: { type: "api_key", apiKey: "sk-test" },
    baseUrl: "http://localhost/v1",
    ...overrides,
  };
}

test("fetchUsage: sends the key to /usage and maps the report", async () => {
  let seen;
  const provider = createNanUsageProvider();
  const report = await provider.fetchUsage(params(), {
    fetch: async (url, init) => {
      seen = { url, auth: init.headers.Authorization };
      return fakeResponse();
    },
  });
  assert.equal(seen.url, "http://localhost/v1/usage");
  assert.equal(seen.auth, "Bearer sk-test");
  assert.equal(report.limits.length, 3);
});

test("fetchUsage: accepts an oauth access token", async () => {
  const provider = createNanUsageProvider();
  let auth;
  await provider.fetchUsage(params({ credential: { type: "oauth", accessToken: "tok" } }), {
    fetch: async (_url, init) => {
      auth = init.headers.Authorization;
      return fakeResponse();
    },
  });
  assert.equal(auth, "Bearer tok");
});

test("fetchUsage: no credential means no request", async () => {
  const provider = createNanUsageProvider();
  let called = false;
  const report = await provider.fetchUsage(params({ credential: { type: "api_key" } }), {
    fetch: async () => {
      called = true;
      return fakeResponse();
    },
  });
  assert.equal(report, null);
  assert.equal(called, false);
});

test("fetchUsage: failures return null and 429 reports the retry window", async () => {
  const provider = createNanUsageProvider();
  let retryAfter = "unset";
  const report = await provider.fetchUsage(params(), {
    fetch: async () => fakeResponse({ ok: false, status: 429, headers: { "retry-after": "30" } }),
    onRateLimit: (value) => (retryAfter = value),
  });
  assert.equal(report, null);
  assert.equal(retryAfter, "30");

  for (const fetchImpl of [
    async () => fakeResponse({ ok: false, status: 401 }),
    async () => fakeResponse({ payload: new Error("bad json") }),
    async () => {
      throw new Error("offline");
    },
  ]) {
    assert.equal(await provider.fetchUsage(params(), { fetch: fetchImpl }), null);
  }
});
