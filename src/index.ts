/**
 * omp-nan-provider — NaN Builders (api.nan.builders) model provider for omp.
 *
 * Registers the `nan` provider with omp's declarative provider API:
 *  - static fallback catalog generated from models.dev + the NaN docs
 *    (`src/models.generated.ts`), so the provider works offline;
 *  - live `GET /v1/models` discovery via `fetchDynamicModels`;
 *  - NaN's OpenAI-compatible gateway compat (no `store`, `system` role,
 *    streaming usage, per-model max-token field and reasoning off-mode).
 *
 * Auth: `NAN_API_KEY` (environment variable name, omp style). `/login nan`
 * stored credentials are a later iteration.
 */

import { DEFAULT_MODELS_TIMEOUT_MS, listLiveModelIds, mergeLiveModels } from "./catalog.ts";
import { NAN_MODELS } from "./models.generated.ts";
import type { OmpModel, PiApi } from "./types.ts";

export const PROVIDER_ID = "nan";
export const DEFAULT_BASE_URL = "https://api.nan.builders/v1";
export const API_KEY_ENV = "NAN_API_KEY";

/** `NAN_BASE_URL` exists for tests and self-hosted gateways; NaN's endpoint is the default. */
export function resolveBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.NAN_BASE_URL?.trim();
  return (raw && raw.length > 0 ? raw : DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export default function nanProviderExtension(pi: PiApi): void {
  if (typeof pi?.registerProvider !== "function") {
    console.warn("[omp-nan-provider] host does not expose pi.registerProvider — not registering the nan provider");
    return;
  }

  const baseUrl = resolveBaseUrl();

  pi.registerProvider(PROVIDER_ID, {
    baseUrl,
    apiKey: API_KEY_ENV,
    api: "openai-completions",
    models: NAN_MODELS,
    fetchDynamicModels: async (apiKey: string | undefined): Promise<readonly OmpModel[]> => {
      try {
        const liveIds = await listLiveModelIds({
          baseUrl,
          apiKey,
          timeoutMs: DEFAULT_MODELS_TIMEOUT_MS,
        });
        // A failed or empty live fetch keeps the static catalog as the fallback.
        return liveIds ? mergeLiveModels(liveIds) : [];
      } catch {
        return [];
      }
    },
  });
}
