import type { ProviderAdapter, QuotaWindow } from "../types.ts";
import { fields, isFiniteNumber, text } from "./values.ts";

const baseUrl = "https://api.mistral.ai";

function addBudget(windows: QuotaWindow[], group: string, value: unknown) {
  const budget = fields(value);
  const percent = budget.usage_percentage;
  if (!isFiniteNumber(percent)) return;

  const window: QuotaWindow = { group, percent };
  const first = Array.isArray(budget.windows) ? budget.windows[0] : undefined;
  const reset = text(budget.reset_at) ?? text(fields(first).resets_at);
  if (reset) {
    const resetsAt = Date.parse(reset);
    if (Number.isFinite(resetsAt)) window.resetsAt = resetsAt;
  }
  windows.push(window);
}

export const mistral = {
  match(url) {
    return url === baseUrl || url === `${baseUrl}/v1` ? baseUrl : undefined;
  },

  async read(get) {
    const [body, subscription] = await Promise.all([
      get("/v1/billing/budget"),
      get("/v1/billing/subscription"),
    ]);
    const budget = fields(body);
    const windows: QuotaWindow[] = [];
    if (budget.merged === true || (!budget.vibe_budget && !budget.api_budget)) {
      addBudget(windows, "monthly", budget);
    } else {
      addBudget(windows, "vibe", budget.vibe_budget);
      addBudget(windows, "api", budget.api_budget);
    }
    if (!windows.length) return;

    const planType = text(fields(subscription).plan_name);
    return { windows, ...(planType && { planType }) };
  },
} satisfies ProviderAdapter;
