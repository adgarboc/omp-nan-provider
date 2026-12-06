#!/usr/bin/env node
/**
 * Generates `src/models.generated.ts` for the omp NaN provider.
 *
 * Sources of truth:
 *  - WHICH chat models exist: https://nan.builders/docs/models (the NaN docs),
 *    mirrored from the reference plugin `@gtrabanco/pi-nan-provider`.
 *  - Numeric limits and modalities: https://models.dev/api.json, provider "nan".
 *  - Per-model corrections (docs > models.dev) carry a `note` below.
 *
 * Nothing is invented: a models.dev entry without limit.context/limit.output is
 * skipped with a warning; the documented manual-only ids are declared below.
 */

import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const MODELS_DEV_API = "https://models.dev/api.json";
const PROVIDER_ID = "nan";
const TIMEOUT_MS = 15_000;
const OUT = fileURLToPath(new URL("../src/models.generated.ts", import.meta.url));

/** Endpoint ids that are not chat models (embedding, rerank, TTS, STT, image, video). */
const NON_CHAT_MODEL_IDS = {
  "qwen3-embedding": "embedding endpoint",
  rerank: "rerank endpoint",
  kokoro: "text-to-speech endpoint",
  whisper: "speech-to-text endpoint",
  "flux-2-klein": "image generation endpoint",
  "qwen-image-2.1": "image generation model",
  "minimax-h3": "video generation model",
};

/** omp's user-facing effort ladder. "none" is not an effort: it is the off path. */
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"];

/** Shared LiteLLM/gateway compat, confirmed against api.nan.builders by the reference plugin. */
const NAN_COMPAT = {
  supportsStore: false, // NaN's published schema does not list store
  supportsDeveloperRole: false, // gateway expects `system`, not `developer`
  supportsReasoningEffort: true,
  supportsUsageInStreaming: true, // measured live 2026-09-16, issue #7 of the reference
  maxTokensField: "max_tokens",
  // omp enables these two heuristics automatically for loopback/private base
  // URLs. They are local llama.cpp/vLLM features, not part of NaN's published
  // schema, so pin them off to keep the wire payload deterministic.
  qwenPreserveThinking: false,
  replayReasoningContent: false,
};

/**
 * Per-model corrections. `ladder: null` means "no documented effort dial"
 * (omit `thinking` entirely). `disableMode` is how `thinking: off` reaches the
 * gateway: `none-effort` sends reasoning_effort "none"; `lowest-effort` sends
 * the lowest supported value (GLM always reasons).
 */
const MODEL_OVERRIDES = {
  "deepseek-v4-flash": {
    contextWindow: 1_048_576, // NaN's 1M convention (docs), models.dev says 1,000,000
    maxTokens: 32_768, // docs ceiling; models.dev's 384,000 is rejected above ~256k
    disableMode: "none-effort",
  },
  "deepseek-v4-pro": {
    contextWindow: 1_048_576,
    maxTokens: 393_216, // docs "Max answer 393K"; models.dev says 384,000
    ladder: null, // docs: the none aliases are NOT mapped on this model
  },
  gemma4: { disableMode: "none-effort" },
  "glm5.3": {
    contextWindow: 1_048_576, // docs 1M convention; models.dev says 1,000,000
    disableMode: "lowest-effort", // GLM always reasons; off maps to minimal
  },
  "glm5.3-flash": {
    contextWindow: 1_048_576,
    disableMode: "lowest-effort",
  },
  hy4: { ladder: null, disableMode: "none-effort" }, // only "none" is documented
  "hy4-flash": { ladder: null, disableMode: "none-effort" },
  "kimi-k3.1-pro": { ladder: null }, // docs: no reasoning_effort contract
  "mimo-v2.6-flash": {
    // docs: minimal is applied as low and xhigh as max
    effortMap: { minimal: "low", xhigh: "max" },
    disableMode: "none-effort",
  },
  "qwen3.6": { disableMode: "none-effort" },
  "qwen3.8-flash": { disableMode: "none-effort" },
  "qwen3.8-max": {
    contextWindow: 1_000_000, // docs "1M" and models.dev agree on 1,000,000
    maxTokens: 131_072,
    ladder: null, // only "none" is documented
    maxTokensField: "max_completion_tokens", // max_tokens would bound only the visible answer
  },
  "qwen4-35b-a3b": { ladder: null, disableMode: "none-effort" },
  "qwen4-max": {
    contextWindow: 1_000_000,
    maxTokens: 131_072,
    disableMode: "none-effort",
  },
};

/** Models the NaN docs list that models.dev does not (checked 2026-12-06). */
const MANUAL_ONLY = {
  "qwen4-35b-a3b": {
    name: "Qwen4 35B A3B",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 262_144,
    maxTokens: 65_536,
    note: "Qwen 4 small MoE (35B total, 3B active); absent from models.dev provider nan, documented in https://nan.builders/docs/models#qwen4-35b-a3b",
  },
  "qwen4-max": {
    name: "Qwen4 Max",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 1_000_000,
    maxTokens: 131_072,
    note: "Qwen 4 flagship; absent from models.dev provider nan, documented in https://nan.builders/docs/models",
  },
  "hy4-flash": {
    name: "Hy4 Flash",
    reasoning: true,
    input: ["text", "image"],
    contextWindow: 1_048_576,
    maxTokens: 65_536,
    note: "Tencent Hunyuan 4 fast; absent from models.dev provider nan, documented in https://nan.builders/docs/models",
  },
};

const REQUIRED_MODEL_IDS = ["qwen3.6", "gemma4", "deepseek-v4-flash", "mimo-v2.6-flash"];

function fail(message) {
  console.error(`generate-models: ${message}`);
  process.exit(1);
}

async function fetchModelsDev() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(MODELS_DEV_API, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) fail(`models.dev returned ${response.status} ${response.statusText}`);
    return await response.json();
  } catch (error) {
    fail(`failed to fetch ${MODELS_DEV_API}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(timer);
  }
}

function normalizeInput(modalities, id) {
  const input = (modalities ?? ["text"]).filter((value) => value === "text" || value === "image");
  if (!input.includes("text")) input.unshift("text");
  if (input.length === 0) fail(`model ${id}: no omp-representable input modality`);
  return input;
}

function thinkingFor(override) {
  if (override.ladder === null) return undefined;
  const thinking = { mode: "effort", efforts: [...EFFORTS] };
  if (override.effortMap) thinking.effortMap = { ...override.effortMap };
  return thinking;
}

function compatFor(override) {
  const compat = { ...NAN_COMPAT };
  if (override.maxTokensField) compat.maxTokensField = override.maxTokensField;
  if (override.disableMode) compat.reasoningDisableMode = override.disableMode;
  return compat;
}

function buildEntry(id, source, override = {}) {
  const entry = {
    id,
    name: source.name ?? id,
    reasoning: source.reasoning === true,
    input: normalizeInput(source.input, id),
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: override.contextWindow ?? source.contextWindow,
    maxTokens: override.maxTokens ?? source.maxTokens,
    compat: compatFor(override),
  };
  const thinking = thinkingFor(override);
  if (thinking) entry.thinking = thinking;
  return entry;
}

async function main() {
  console.log(`Fetching ${MODELS_DEV_API} (provider "${PROVIDER_ID}")...`);
  const catalog = await fetchModelsDev();
  const provider = catalog?.[PROVIDER_ID];
  if (!provider?.models) fail(`models.dev has no provider "${PROVIDER_ID}"`);

  const entries = [];
  const notes = [];
  const skipped = [];

  for (const [id, raw] of Object.entries(provider.models)) {
    if (NON_CHAT_MODEL_IDS[id]) {
      skipped.push(`non-chat: ${id} (${NON_CHAT_MODEL_IDS[id]})`);
      continue;
    }
    const contextWindow = raw.limit?.context;
    const maxTokens = raw.limit?.output;
    if (typeof contextWindow !== "number" || contextWindow <= 0 || typeof maxTokens !== "number" || maxTokens <= 0) {
      skipped.push(`needs manual verification: ${id} (models.dev has no limit.context/limit.output)`);
      continue;
    }
    const override = MODEL_OVERRIDES[id] ?? {};
    entries.push(
      buildEntry(id, {
        name: raw.name,
        reasoning: raw.reasoning === true,
        input: raw.modalities?.input,
        contextWindow,
        maxTokens,
      }, override),
    );
    if (override.contextWindow || override.maxTokens || override.ladder === null) {
      notes.push(`${id}: docs override applied (${JSON.stringify(override)})`);
    }
  }

  const present = new Set(entries.map((entry) => entry.id));
  for (const [id, manual] of Object.entries(MANUAL_ONLY)) {
    if (present.has(id)) {
      notes.push(`${id}: manual entry skipped, models.dev now lists it`);
      continue;
    }
    const override = MODEL_OVERRIDES[id] ?? {};
    entries.push(
      buildEntry(id, {
        name: manual.name,
        reasoning: manual.reasoning,
        input: manual.input,
        contextWindow: manual.contextWindow,
        maxTokens: manual.maxTokens,
      }, override),
    );
    notes.push(`${id}: manual-only — ${manual.note}`);
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));

  const missing = REQUIRED_MODEL_IDS.filter((id) => !entries.some((entry) => entry.id === id));
  if (missing.length > 0) fail(`required models missing from the catalog: ${missing.join(", ")}`);

  const fetchedAt = new Date().toISOString();
  const header = `// AUTO-GENERATED by scripts/generate-models.mjs — do not edit by hand.
// Regenerate with: npm run generate
//
// Source: ${MODELS_DEV_API} (provider "${PROVIDER_ID}"), fetched ${fetchedAt}.
// Model existence and documented overrides come from https://nan.builders/docs/models,
// mirrored from the reference plugin https://github.com/gtrabanco/pi-nan-provider (MIT).
// Cost is 0 on every model: NaN bills a credit pool, not per-token USD.
`;
  const body = `import type { OmpModel } from "./types.ts";

export const NAN_MODELS_META = ${JSON.stringify(
    {
      source: MODELS_DEV_API,
      provider: PROVIDER_ID,
      fetchedAt,
      modelCount: entries.length,
      models: entries.map((entry) => entry.id),
      notes,
      skipped,
    },
    null,
    2,
  )};

export const NAN_MODELS: OmpModel[] = ${JSON.stringify(entries, null, 2)};
`;

  await writeFile(OUT, `${header}\n${body}`, "utf8");
  console.log(`Wrote ${OUT} (${entries.length} models: ${entries.map((entry) => entry.id).join(", ")})`);
  for (const note of notes) console.log(`  note: ${note}`);
  for (const skip of skipped) console.log(`  skip: ${skip}`);
}

await main();
