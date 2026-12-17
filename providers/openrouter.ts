import type { ProviderAdapter, Quota } from "../types.ts";
import { fields, isFiniteNumber } from "./values.ts";

export const openrouter = {
  match(url) {
    return url === "https://openrouter.ai/api/v1" ? "https://openrouter.ai" : undefined;
  },

  async read(get) {
    const [account, keyInfo] = await Promise.all([get("/api/v1/credits"), get("/api/v1/key")]);
    const { total_credits, total_usage } = fields(fields(account).data);
    const key = fields(fields(keyInfo).data);

    const limits: number[] = [];
    if (isFiniteNumber(total_credits) && total_credits > 0 && isFiniteNumber(total_usage)) {
      limits.push(Math.max(0, total_credits - total_usage));
    }
    if (isFiniteNumber(key.limit_remaining)) limits.push(key.limit_remaining);

    const quota: Quota = {};
    const total = limits.length ? Math.min(...limits) : undefined;
    if (total !== undefined) {
      quota.balance = [{ currency: "USD", total, granted: 0, toppedUp: total }];
    }
    if ((total === undefined || total <= 0) && key.is_free_tier === true) {
      const { used, limit } = fields(key.free_model_daily_requests);
      if (isFiniteNumber(used) && isFiniteNumber(limit) && limit > 0) {
        quota.windows = [{ group: "daily", percent: (used / limit) * 100 }];
      }
    }
    if (quota.balance || quota.windows) return quota;
  },
} satisfies ProviderAdapter;
