import type { ProviderAdapter } from "../types.ts";
import { fields, isFiniteNumber } from "./values.ts";

const china = "https://api.stepfun.com";
const international = "https://api.stepfun.ai";

export const stepfun = {
  match(url) {
    const { origin } = new URL(url);
    return origin === china || origin === international ? origin : undefined;
  },

  async read(get, origin) {
    const account = fields(await get("/v1/accounts"));
    const { balance: total, total_cash_balance: toppedUp, total_voucher_balance: granted } = account;
    if (!isFiniteNumber(total) || !isFiniteNumber(toppedUp) || !isFiniteNumber(granted)) return;

    const currency = origin === china ? "CNY" : "USD";
    return { balance: [{ currency, total, granted, toppedUp }] };
  },
} satisfies ProviderAdapter;
