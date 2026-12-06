import type { OmpModel } from "./types.ts";

/**
 * NaN media endpoints, registered on omp's `openai-images` runner (kind image),
 * never as chat. `flux-2-klein` does text-to-image and image-to-image;
 * `qwen-image-2.1` is text-to-image.
 *
 * `contextWindow`/`maxTokens` are required by omp's ProviderModelConfig for
 * every model but are not used by the images runner; the values are the
 * conservative placeholders the reference omp plugin uses, not capability
 * claims.
 */
export const NAN_IMAGE_MODELS: OmpModel[] = [
  {
    id: "flux-2-klein",
    name: "FLUX.2 Klein",
    api: "openai-images",
    reasoning: false,
    input: ["text", "image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8_192,
    maxTokens: 4_096,
  },
  {
    id: "qwen-image-2.1",
    name: "Qwen Image 2.1",
    api: "openai-images",
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8_192,
    maxTokens: 4_096,
  },
];

export const NAN_IMAGE_MODEL_IDS: ReadonlySet<string> = new Set(NAN_IMAGE_MODELS.map((model) => model.id));
