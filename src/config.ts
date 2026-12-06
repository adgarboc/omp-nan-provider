/** Provider identity and endpoint resolution, shared by the extension and login. */

export const PROVIDER_ID = "nan";
export const DEFAULT_BASE_URL = "https://api.nan.builders/v1";
export const API_KEY_ENV = "NAN_API_KEY";

/** `NAN_BASE_URL` exists for tests and self-hosted gateways; NaN's endpoint is the default. */
export function resolveBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NAN_BASE_URL?.trim();
  return (raw && raw.length > 0 ? raw : DEFAULT_BASE_URL).replace(/\/+$/, "");
}
