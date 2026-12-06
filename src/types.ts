/** Minimal shapes for the omp extension surface this plugin uses. */

export type Effort = "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export type Api = "openai-completions" | "openai-images";

export interface ThinkingConfig {
  mode: "effort";
  efforts: readonly Effort[];
  /** Effort -> provider wire value. Identity for efforts the map omits. */
  effortMap?: Partial<Record<Effort, string>>;
}

/** The subset of omp's OpenAI-compatible compat we rely on. */
export interface OpenAiCompat {
  supportsStore?: boolean;
  supportsDeveloperRole?: boolean;
  supportsReasoningEffort?: boolean;
  supportsUsageInStreaming?: boolean;
  maxTokensField?: "max_tokens" | "max_completion_tokens";
  reasoningDisableMode?: "none-effort" | "lowest-effort";
  /** omp local-backend heuristics: keep off for a remote gateway. */
  qwenPreserveThinking?: boolean;
  replayReasoningContent?: boolean;
}

/**
 * A model as accepted by `pi.registerProvider(name, { models })`.
 * Mirrors omp's ProviderModelConfig for the fields this plugin sets.
 */
export interface OmpModel {
  id: string;
  name: string;
  /** Omitted means the provider's chat api (`openai-completions`). */
  api?: Api;
  reasoning: boolean;
  thinking?: ThinkingConfig;
  input: ("text" | "image")[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  contextWindow: number;
  maxTokens: number;
  compat?: OpenAiCompat;
}

/** omp's masked prompt for a paste-a-key login. */
export interface OAuthPrompt {
  message: string;
  placeholder?: string;
  allowEmpty?: boolean;
  secret?: boolean;
}

export interface OAuthController {
  onProgress?(message: string): void;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

export interface OAuthLoginCallbacks extends OAuthController {
  onPrompt(prompt: OAuthPrompt): Promise<string>;
}

/** The extension API slice this plugin needs. */
export interface PiApi {
  registerProvider(
    name: string,
    config: {
      baseUrl: string;
      apiKey: string;
      api: Api;
      models: OmpModel[];
      fetchDynamicModels?: (apiKey: string | undefined) => Promise<readonly OmpModel[]>;
      oauth?: {
        name: string;
        login(callbacks: OAuthLoginCallbacks): Promise<string>;
      };
    },
  ): void;
}
