import type { ProviderAdapter } from "../types.ts";
import { fields, isFiniteNumber, text } from "./values.ts";

type Unit = "TOKENS" | { currency: "CNY" | "USD"; scale: number };

function unitFromStatus(body: unknown): Unit | undefined {
  const { quota_per_unit, quota_display_type, usd_exchange_rate } = fields(fields(body).data);
  if (!isFiniteNumber(quota_per_unit) || quota_per_unit <= 0) return;

  const type = text(quota_display_type)?.toUpperCase();
  if (type === "TOKENS") return "TOKENS";
  const currency = type === "CNY" ? "CNY" : "USD";
  const rate = currency === "CNY" && isFiniteNumber(usd_exchange_rate) && usd_exchange_rate > 0
    ? usd_exchange_rate : 1;
  return { currency, scale: rate / quota_per_unit };
}

export function createNewApi(): ProviderAdapter {
  const sites = new Map<string, Promise<Unit | undefined>>();

  return {
    match(baseUrl) {
      const url = URL.parse(baseUrl);
      if (url?.protocol === "https:" || url?.protocol === "http:") return url.origin;
    },

    async read(get, origin) {
      let probe = sites.get(origin);
      if (!probe) {
        probe = get("/api/status", { auth: false }).then((body) => {
          if (body === undefined) {
            sites.delete(origin);
            return;
          }
          return unitFromStatus(body);
        });
        sites.set(origin, probe);
      }
      const unit = await probe;
      if (!unit) return;

      const usage = fields(fields(await get("/api/usage/token")).data);
      const account = fields(usage.user_quota).total_available;
      const limits: number[] = [];
      if (usage.unlimited_quota !== true && isFiniteNumber(usage.total_available)) {
        limits.push(usage.total_available);
      }
      if (isFiniteNumber(account)) limits.push(account);
      if (!limits.length) return;

      const available = Math.max(0, Math.min(...limits));
      if (unit === "TOKENS") return { credits: { remaining: available } };

      const total = available * unit.scale;
      return { balance: [{ currency: unit.currency, total, granted: 0, toppedUp: total }] };
    },
  };
}
