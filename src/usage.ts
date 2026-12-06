import { DEFAULT_BASE_URL, PROVIDER_ID } from "./config.ts";
import { NAN_MODELS } from "./models.generated.ts";
import type {
  UsageFetchContext,
  UsageFetchParams,
  UsageLimit,
  UsageProvider,
  UsageReport,
} from "./types.ts";

const USAGE_TIMEOUT_MS = 10_000;

/** Model id -> friendly name, for the per-model usage rows. */
const MODEL_NAMES = new Map(NAN_MODELS.map((model) => [model.id, model.name]));

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

function number(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isoEpoch(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function count(value: number): string {
  return value.toLocaleString("en-US");
}

/**
 * Map a NaN `GET /v1/usage` payload to omp's normalized usage report.
 *
 * - One `credits` limit from the billing block (allowance / used / remaining),
 *   with the billing period as its reset window.
 * - One `credits` limit per model from `totals.by_model`, with tokens and
 *   requests as notes. No caps are invented: NaN's plan allowances are read
 *   from the API, never copied from docs.
 */
export function mapNanUsage(payload: unknown, now = Date.now()): UsageReport | null {
  const body = record(payload);
  if (!body) return null;
  const limits: UsageLimit[] = [];

  const credits = record(body.credits);
  if (credits) {
    const used = number(credits.used);
    const limit = number(credits.allowance);
    const remaining = number(credits.remaining);
    if (used !== undefined || limit !== undefined || remaining !== undefined) {
      const resetsAt = isoEpoch(credits.period_end);
      const notes: string[] = [];
      if (credits.frozen === true) notes.push("Account frozen: the subscription is not active.");
      const pack = number(credits.pack_credits);
      if (pack && pack > 0) {
        const expires = typeof credits.pack_expires_at === "string" ? credits.pack_expires_at : undefined;
        notes.push(`${count(pack)} pack credits${expires ? `, expire ${expires}` : ""}.`);
      }
      limits.push({
        id: "credits",
        label: "Credits",
        scope: { provider: PROVIDER_ID },
        ...(resetsAt !== undefined
          ? { window: { id: "billing-period", label: "Billing period", resetsAt } }
          : {}),
        amount: {
          ...(used !== undefined ? { used } : {}),
          ...(limit !== undefined ? { limit } : {}),
          ...(remaining !== undefined ? { remaining } : {}),
          unit: "credits",
        },
        ...(notes.length > 0 ? { notes } : {}),
      });
    }
  }

  const totals = record(body.totals);
  const byModel = totals?.by_model;
  if (Array.isArray(byModel)) {
    for (const row of byModel) {
      const model = record(row);
      const id = typeof model?.model === "string" ? model.model.trim() : "";
      if (!id) continue;
      const used = number(model.credits) ?? 0;
      const tokens = number(model.total_tokens) ?? 0;
      const requests = number(model.api_requests) ?? 0;
      if (used === 0 && tokens === 0 && requests === 0) continue;
      const notes: string[] = [];
      if (tokens > 0) notes.push(`${count(tokens)} tokens`);
      if (requests > 0) notes.push(`${count(requests)} requests`);
      limits.push({
        id: `model:${id}`,
        label: MODEL_NAMES.get(id) ?? id,
        scope: { provider: PROVIDER_ID, modelId: id },
        amount: { used, unit: "credits" },
        ...(notes.length > 0 ? { notes } : {}),
      });
    }
  }

  if (limits.length === 0) return null;

  const periodStart = typeof credits?.period_start === "string" ? credits.period_start : undefined;
  const periodEnd = typeof credits?.period_end === "string" ? credits.period_end : undefined;
  const allTime = record(body.all_time);
  return {
    provider: PROVIDER_ID,
    fetchedAt: now,
    limits,
    ...(periodStart || periodEnd || allTime
      ? {
          metadata: {
            ...(periodStart ? { periodStart } : {}),
            ...(periodEnd ? { periodEnd } : {}),
            ...(allTime
              ? {
                  allTime: {
                    tokens: number(allTime.total_tokens),
                    requests: number(allTime.api_requests),
                    cachedAt: typeof allTime.cached_at === "string" ? allTime.cached_at : undefined,
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}

/**
 * NaN usage provider for omp.
 *
 * omp caches reports in its shared `agent.db` (`cacheVersion` retires older
 * shapes), so the 30 req/min `/usage` limit is not a concern. Failures return
 * `null`: the UI keeps the last good report instead of showing an error.
 */
export function createNanUsageProvider(): UsageProvider {
  return {
    id: PROVIDER_ID,
    cacheVersion: 1,
    validatesCredentials: false,
    retainLastGoodOnFailure: true,
    async fetchUsage(params: UsageFetchParams, ctx: UsageFetchContext): Promise<UsageReport | null> {
      const apiKey = params.credential?.apiKey ?? params.credential?.accessToken;
      if (!apiKey) return null;

      const baseUrl = (params.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
      const signal = params.signal ?? AbortSignal.timeout(USAGE_TIMEOUT_MS);

      let response: Response;
      try {
        response = await ctx.fetch(`${baseUrl}/usage`, {
          headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
          signal,
        });
      } catch {
        return null;
      }

      if (!response.ok) {
        if (response.status === 429) ctx.onRateLimit?.(response.headers.get("retry-after"));
        return null;
      }

      try {
        return mapNanUsage(await response.json());
      } catch {
        return null;
      }
    },
  };
}
