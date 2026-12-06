import { modelsUrl, parseLiveModelIds } from "./catalog.ts";
import { resolveBaseUrl } from "./config.ts";
import type { OAuthLoginCallbacks } from "./types.ts";

const LOGIN_TIMEOUT_MS = 10_000;

/**
 * Paste-a-key login for `/login nan`. omp persists the returned string as the
 * provider credential; a stored login outranks the `NAN_API_KEY` fallback.
 *
 * The key is validated against `GET /v1/models` before it is stored: a 401 or
 * a failed probe rejects the login instead of saving a key that cannot call
 * models. Platform tokens (`nan_pat_`) are not inference keys.
 */
export async function loginNan(callbacks: OAuthLoginCallbacks): Promise<string> {
  const raw = await callbacks.onPrompt({
    message: "NaN API key (sk-…, from cloud.nan.builders → API Keys)",
    placeholder: "sk-…",
    secret: true,
  });
  const apiKey = raw.trim();
  if (apiKey.length === 0) throw new Error("NaN API key is required");
  if (apiKey.startsWith("nan_pat_")) {
    throw new Error("Platform tokens cannot call models. Use an inference key that starts with sk-.");
  }
  if (!apiKey.startsWith("sk-")) throw new Error("NaN inference keys start with sk-");

  callbacks.onProgress?.("Checking the key against NaN /models…");
  const fetchImpl = callbacks.fetch ?? fetch;
  const response = await fetchImpl(modelsUrl(resolveBaseUrl()), {
    headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(LOGIN_TIMEOUT_MS),
  });
  if (response.status === 401) throw new Error("NaN rejected the API key (401)");
  if (!response.ok) throw new Error(`NaN /models failed (${response.status})`);
  parseLiveModelIds(await response.json());
  return apiKey;
}
