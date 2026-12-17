import type { ProviderAdapter, QuotaWindow } from "../types.ts";
import { amount, fields, isFiniteNumber, text } from "./values.ts";

function accountId(token: string): string | undefined {
  const payload = token.split(".")[1];
  if (!payload) return;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return text(claims?.["https://api.openai.com/auth"]?.chatgpt_account_id);
  } catch {
    return undefined;
  }
}

function addWindows(windows: QuotaWindow[], rateLimit: unknown, model?: string) {
  const limit = fields(rateLimit);
  for (const raw of [limit.primary_window, limit.secondary_window]) {
    const { limit_window_seconds: seconds, used_percent: percent, reset_at: reset } = fields(raw);
    const group = seconds === 18000 ? "session" : seconds === 604800 ? "weekly" : undefined;
    if (!group || !isFiniteNumber(percent)) continue;

    const window: QuotaWindow = { group, percent };
    if (model) window.model = model;
    if (isFiniteNumber(reset)) {
      window.resetsAt = Math.round(reset * 1000);
    }
    windows.push(window);
  }
}

export const codex = {
  match(url) {
    return url === "https://chatgpt.com/backend-api" ? "https://chatgpt.com" : undefined;
  },

  headers(token) {
    const headers: Record<string, string> = { originator: "pi" };
    const id = accountId(token);
    if (id) headers["ChatGPT-Account-Id"] = id;
    return headers;
  },

  async read(get) {
    const usage = fields(await get("/backend-api/wham/usage"));
    const windows: QuotaWindow[] = [];
    addWindows(windows, usage.rate_limit);
    if (Array.isArray(usage.additional_rate_limits)) {
      for (const item of usage.additional_rate_limits) {
        const entry = fields(item);
        const model = text(entry.limit_name) ?? text(entry.metered_feature);
        if (model) addWindows(windows, entry.rate_limit, model);
      }
    }

    const credits = fields(usage.credits);
    const remaining = credits.has_credits === false || credits.unlimited
      ? undefined
      : amount(credits.balance);
    if (!windows.length && remaining === undefined) return;

    const planType = text(usage.plan_type);
    return {
      ...(planType && { planType }),
      ...(windows.length && { windows }),
      ...(remaining !== undefined && { credits: { remaining } }),
    };
  },
} satisfies ProviderAdapter;
