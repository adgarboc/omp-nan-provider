import type { OmpModel } from "./types.ts";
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
  const url = `${baseUrl.replace(/\/+$/, "")}/models`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { headers, signal: controller.signal });
    if (!response.ok) return undefined;
    const payload = await response.json();
    const rows = payload?.data;
    if (!Array.isArray(rows)) return undefined;
    const ids = rows
      .map((row) => (typeof row?.id === "string" ? row.id.trim() : ""))
      .filter((id) => id.length > 0);
    return ids.length > 0 ? [...new Set(ids)] : undefined;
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
 * capabilities, unknown ids get conservative placeholders, non-chat ids are
 * dropped. Capabilities are never invented.
 */
export function mergeLiveModels(
  liveIds: readonly string[],
  staticModels: readonly OmpModel[] = NAN_MODELS,
): OmpModel[] {
  const byId = new Map(staticModels.map((model) => [model.id, model]));
  const models: OmpModel[] = [];
  for (const id of liveIds) {
    if (NON_CHAT_MODEL_IDS[id]) continue;
    const known = byId.get(id);
    models.push(known ? { ...known } : placeholderModel(id));
  }
  return models;
}

/** Static chat model ids, for diagnostics and tests. */
export function staticModelIds(staticModels: readonly OmpModel[] = NAN_MODELS): string[] {
  return staticModels.map((model) => model.id);
}
