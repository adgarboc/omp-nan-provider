/**
 * omp-nan-provider — NaN Builders (api.nan.builders) model provider for omp.
 *
 * Registers the `nan` provider with omp's declarative provider API:
 *  - static fallback catalog generated from models.dev + the NaN docs
 *    (`src/models.generated.ts`), plus the `openai-images` media endpoints;
 *  - live `GET /v1/models` discovery via `fetchDynamicModels`;
 *  - NaN's OpenAI-compatible gateway compat (no `store`, `system` role,
 *    streaming usage, per-model max-token field and reasoning off-mode);
 *  - `/login nan` (the stored key outranks `NAN_API_KEY`).
 */

import { DEFAULT_MODELS_TIMEOUT_MS, listLiveModelIds, mergeLiveModels } from "./catalog.ts";
import { API_KEY_ENV, DEFAULT_BASE_URL, PROVIDER_ID, resolveBaseUrl } from "./config.ts";
import { NAN_IMAGE_MODELS } from "./images.ts";
import { loginNan } from "./login.ts";
import { NAN_MODELS } from "./models.generated.ts";
import type { OmpModel, PiApi } from "./types.ts";
import { createNanUsageProvider } from "./usage.ts";

export { API_KEY_ENV, DEFAULT_BASE_URL, PROVIDER_ID, resolveBaseUrl };

/** Chat catalog plus the image runner endpoints; the static, offline roster. */
export const STATIC_MODELS: OmpModel[] = [...NAN_MODELS, ...NAN_IMAGE_MODELS];

export default function nanProviderExtension(pi: PiApi): void {
  if (typeof pi?.registerProvider !== "function") {
    console.warn("[omp-nan-provider] host does not expose pi.registerProvider — not registering the nan provider");
    return;
  }

  const baseUrl = resolveBaseUrl();

  pi.registerProvider(PROVIDER_ID, {
    baseUrl,
    // Fallback only: a stored `/login nan` credential outranks this env name.
    apiKey: API_KEY_ENV,
    api: "openai-completions",
    models: STATIC_MODELS,
    oauth: {
      name: "NaN Builders",
      login: loginNan,
    },
    usage: createNanUsageProvider(),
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
