import type { Balance, ProviderAdapter } from "../types.ts";
import { amount, fields, text } from "./values.ts";

const baseUrl = "https://api.deepseek.com";

export const deepseek = {
  match(url) {
    return url === baseUrl || url === `${baseUrl}/v1` ? baseUrl : undefined;
  },

  async read(get) {
    const body = await get("/user/balance");
    const infos = fields(body).balance_infos;
    if (!Array.isArray(infos)) return;

    const balance: Balance[] = [];
    for (const info of infos) {
      const row = fields(info);
      const currency = text(row.currency);
      const total = amount(row.total_balance);
      const granted = amount(row.granted_balance);
      const toppedUp = amount(row.topped_up_balance);
      if (currency && total !== undefined && granted !== undefined && toppedUp !== undefined) {
        balance.push({ currency, total, granted, toppedUp });
      }
    }
    if (balance.length) return { balance };
  },
} satisfies ProviderAdapter;
