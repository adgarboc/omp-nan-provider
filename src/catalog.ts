import type { OmpModel } from "./types.ts";
import { NAN_IMAGE_MODELS } from "./images.ts";
import { NAN_MODELS } from "./models.generated.ts";

/** Live endpoint ids that are not chat models (embedding, rerank, TTS, STT, image, video). */
export const NON_CHAT_MODEL_IDS: Readonly<Record<string, string>> = {
  "qwen3-embedding": "embedding endpoint",
  rerank: "rerank endpoint",
  kokoro: "text-to-speech endpoint",
  whisper: "speech-to-text endpoint",
  "flux-2-klein": "image generation endpoint",
  "qwen-image-2.1": "image generation model",
  "minimax-h3": "video generation model",
};

/** Conservative limits for a live id models.dev/docs do not document yet. */
export const UNKNOWN_MODEL_LIMITS = { contextWindow: 128_000, maxTokens: 4_096 } as const;

/** Live /models fetch timeout. Matches the reference plugin's ~3s budget. */
export const DEFAULT_MODELS_TIMEOUT_MS = 3_000;

/** `{baseUrl}/models` with any trailing slash removed. */
export function modelsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/models`;
}

/**
 * Parse a NaN `/v1/models` payload into de-duplicated ids, preserving order.
 * Throws on a payload that is not a usable model list; the live-discovery
 * caller catches, the login probe lets the error reject the key.
 */
export function parseLiveModelIds(payload: unknown): string[] {
  const rows = (payload as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) throw new Error("NaN /models response has no data array");
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const id = (row as { id?: unknown } | null)?.id;
    if (typeof id !== "string") continue;
    const trimmed = id.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    ids.push(trimmed);
  }
  if (ids.length === 0) throw new Error("NaN /models returned no model ids");
  return ids;
}

export interface ListLiveModelsOptions {
  baseUrl: string;
  apiKey?: string;
  timeoutMs?: number;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

/**
 * Fetch live model ids from `{baseUrl}/models`.
 *
 * Returns `undefined` on any failure — non-OK status, timeout, malformed or
 * empty body — so callers keep the static catalog instead of failing startup.
 */
export async function listLiveModelIds(options: ListLiveModelsOptions): Promise<string[] | undefined> {
  const { baseUrl, apiKey, timeoutMs = DEFAULT_MODELS_TIMEOUT_MS, fetchImpl = fetch } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(modelsUrl(baseUrl), { headers, signal: controller.signal });
    if (!response.ok) return undefined;
    return parseLiveModelIds(await response.json());
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function placeholderModel(id: string): OmpModel {
  return {
    id,
    name: id,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: UNKNOWN_MODEL_LIMITS.contextWindow,
    maxTokens: UNKNOWN_MODEL_LIMITS.maxTokens,
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsUsageInStreaming: true,
    },
  };
}

/**
 * Merge live ids over the static catalog: known ids keep their generated
 * capabilities, image endpoints keep their `openai-images` runner, unknown ids
 * get conservative placeholders, other non-chat ids are dropped. Capabilities
 * are never invented.
 */
export function mergeLiveModels(
  liveIds: readonly string[],
  staticModels: readonly OmpModel[] = NAN_MODELS,
): OmpModel[] {
  const byId = new Map([...staticModels, ...NAN_IMAGE_MODELS].map((model) => [model.id, model]));
  const models: OmpModel[] = [];
  for (const id of liveIds) {
    const known = byId.get(id);
    if (known) {
      models.push({ ...known });
      continue;
    }
    if (NON_CHAT_MODEL_IDS[id]) continue;
    models.push(placeholderModel(id));
  }
  return models;
}

/** Static chat model ids, for diagnostics and tests. */
export function staticModelIds(staticModels: readonly OmpModel[] = NAN_MODELS): string[] {
  return staticModels.map((model) => model.id);
}
