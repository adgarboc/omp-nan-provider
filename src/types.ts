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

/** Normalized usage surface (omp shows these limits in its own UI). */

export type UsageUnit = "percent" | "tokens" | "requests" | "credits" | "usd" | "minutes" | "bytes" | "unknown";

export interface UsageAmount {
  used?: number;
  limit?: number;
  remaining?: number;
  usedFraction?: number;
  remainingFraction?: number;
  unit: UsageUnit;
}

export interface UsageScope {
  provider: string;
  modelId?: string;
  windowId?: string;
  tier?: string;
}

export interface UsageWindow {
  id: string;
  label: string;
  durationMs?: number;
  resetsAt?: number;
  resetLabel?: string;
}

export interface UsageLimit {
  id: string;
  label: string;
  scope: UsageScope;
  window?: UsageWindow;
  amount: UsageAmount;
  status?: "ok" | "warning" | "exhausted" | "unknown";
  notes?: string[];
}

export interface UsageReport {
  provider: string;
  fetchedAt: number;
  limits: UsageLimit[];
  notes?: string[];
  metadata?: Record<string, unknown>;
  raw?: unknown;
}

export interface UsageCredential {
  type: "api_key" | "oauth";
  apiKey?: string;
  accessToken?: string;
}

export interface UsageFetchParams {
  provider: string;
  credential: UsageCredential;
  accountKey?: string;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface UsageFetchContext {
  fetch: typeof fetch;
  onRateLimit?(retryAfter: string | null): void;
  previousReport?: UsageReport;
}

export interface UsageProvider {
  id: string;
  /** Bump when the report shape changes; retires older cached reports. */
  cacheVersion?: number;
  fetchUsage(params: UsageFetchParams, ctx: UsageFetchContext): Promise<UsageReport | null>;
  validatesCredentials?: boolean;
  retainLastGoodOnFailure?: boolean;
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
      usage?: UsageProvider;
      oauth?: {
        name: string;
        login(callbacks: OAuthLoginCallbacks): Promise<string>;
      };
    },
  ): void;
}
