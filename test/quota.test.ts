import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import iridiumQuota from "../index.ts";
import { deepseek } from "../providers/deepseek.ts";
import { mistral } from "../providers/mistral.ts";
import { createNewApi } from "../providers/new-api.ts";
import { codex } from "../providers/openai-codex.ts";
import { stepfun } from "../providers/stepfun.ts";
import type { QuotaPayload } from "../types.ts";

test("Codex 按时长识别主窗口和子模型窗口，将重置时间转换为毫秒", async () => {
  const quota = await codex.read(async () => ({
    plan_type: "plus",
    rate_limit: {
      primary_window: { limit_window_seconds: 604800, used_percent: 41, reset_at: 1797990000 },
      secondary_window: { limit_window_seconds: 18000, used_percent: 0, reset_at: 1797480000 },
    },
    additional_rate_limits: [{
      limit_name: "spark",
      rate_limit: { primary_window: { limit_window_seconds: 18000, used_percent: 24 } },
    }],
    credits: { balance: "12.50", unlimited: false },
  }));

  assert.deepEqual(quota, {
    planType: "plus",
    windows: [
      { group: "weekly", percent: 41, resetsAt: 1797990000000 },
      { group: "session", percent: 0, resetsAt: 1797480000000 },
      { group: "session", model: "spark", percent: 24 },
    ],
    credits: { remaining: 12.5 },
  });
});

test("DeepSeek 按币种保留余额明细，将字符串金额转为数字", async () => {
  const quota = await deepseek.read(async () => ({
    balance_infos: [
      { currency: "CNY", total_balance: "85.40", granted_balance: "10", topped_up_balance: "75.40" },
      { currency: "USD", total_balance: "0.00", granted_balance: "0", topped_up_balance: "0" },
    ],
  }));
  assert.deepEqual(quota, {
    balance: [
      { currency: "CNY", total: 85.4, granted: 10, toppedUp: 75.4 },
      { currency: "USD", total: 0, granted: 0, toppedUp: 0 },
    ],
  });
});

function rpcSession(t: TestContext, provider: string, baseUrl: string) {
  const model = { provider, baseUrl };
  const updates: QuotaPayload[] = [];
  const ctx = {
    mode: "rpc",
    model,
    modelRegistry: {
      getAll: () => [model],
      getProvider: () => ({ baseUrl }),
      getApiKeyForProvider: async (id: string) => id === provider ? "test-key" : undefined,
    },
    ui: {
      setStatus(key: string, value: string) {
        if (key === "iridium:quota") updates.push(JSON.parse(value));
      },
    },
  };
  const emit: Record<string, () => void> = {};
  iridiumQuota({
    on(event: string, handler: (event: unknown, ctx: unknown) => void) {
      emit[event] = () => handler({ type: event }, ctx);
    },
  } as ExtensionAPI);

  emit.session_start();
  t.after(() => emit.session_shutdown());
  return { emit, updates };
}

test("同一 provider 查询期间合并刷新，查询失败后允许再次刷新", async (t) => {
  const response = Promise.withResolvers<Response>();
  const request = t.mock.method(globalThis, "fetch", () => response.promise);
  const { emit } = rpcSession(t, "deepseek", "https://api.deepseek.com");
  await setImmediate();
  emit.agent_settled();
  await setImmediate();
  assert.equal(request.mock.callCount(), 1);

  response.resolve(new Response(null, { status: 503 }));
  await setImmediate();
  emit.agent_settled();
  await setImmediate();
  assert.equal(request.mock.callCount(), 2);
});

test("Mistral 分开上报 Vibe 和 API 预算，合并预算只报一个月度窗口", async () => {
  const split = await mistral.read(async (path) => path === "/v1/billing/budget" ? {
    merged: false,
    vibe_budget: { usage_percentage: 30.64, reset_at: "2027-01-01T00:00:00Z" },
    api_budget: { usage_percentage: 100, windows: [{ resets_at: "2027-01-01T00:00:00Z" }] },
  } : { plan_name: "EDU" });
  assert.deepEqual(split, {
    planType: "EDU",
    windows: [
      { group: "vibe", percent: 30.64, resetsAt: 1798761600000 },
      { group: "api", percent: 100, resetsAt: 1798761600000 },
    ],
  });

  const merged = await mistral.read(async (path) => path === "/v1/billing/budget"
    ? { merged: true, usage_percentage: 12, vibe_budget: { usage_percentage: 30 } }
    : undefined);
  assert.deepEqual(merged, { windows: [{ group: "monthly", percent: 12 }] });
});

test("OpenRouter 用实际 provider 名推送可用余额或免费请求日限", async (t) => {
  let free = false;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "https://openrouter.ai/api/v1/credits") {
      if (free) return new Response(null, { status: 403 });
      return Response.json({ data: { total_credits: 10, total_usage: 4 } });
    }
    if (url === "https://openrouter.ai/api/v1/key") {
      const data = free
        ? { is_free_tier: true, limit_remaining: null, free_model_daily_requests: { used: 10, limit: 50 } }
        : { limit_remaining: 2.5 };
      return Response.json({ data });
    }
    throw new Error("未知额度接口");
  });
  const { emit, updates } = rpcSession(t, "particle", "https://openrouter.ai/api/v1/");
  await setImmediate();
  free = true;
  emit.agent_settled();
  await setImmediate();

  assert.deepEqual(updates, [
    { providers: [{ provider: "particle", balance: [{ currency: "USD", total: 2.5, granted: 0, toppedUp: 2.5 }] }] },
    { providers: [{ provider: "particle", windows: [{ group: "daily", percent: 20 }] }] },
  ]);
});

test("StepFun 按官方域名区分预付余额的币种，保留赠送和充值明细", async () => {
  const account = { balance: 11.98, total_cash_balance: 2, total_voucher_balance: 9.98 };
  for (const [url, currency] of [
    ["https://api.stepfun.com/step_plan/v1", "CNY"],
    ["https://api.stepfun.ai/v1", "USD"],
  ]) {
    const origin = stepfun.match(url);
    assert.ok(origin);
    const quota = await stepfun.read(async () => account, origin);
    assert.deepEqual(quota, {
      balance: [{ currency, total: 11.98, granted: 9.98, toppedUp: 2 }],
    });
  }
});

test("New-API 按令牌和账户的可用额度换算余额或点数", async () => {
  function read(display: string, usage: object) {
    const status = { quota_per_unit: 500_000, quota_display_type: display, usd_exchange_rate: 7 };
    return createNewApi().read(async (path) => ({
      data: path === "/api/status" ? status : usage,
    }), "https://relay.example");
  }

  const usd = await read("USD", {
    unlimited_quota: true, total_available: 0, user_quota: { total_available: 1_500_000 },
  });
  assert.deepEqual(usd, { balance: [{ currency: "USD", total: 3, granted: 0, toppedUp: 3 }] });

  const cny = await read("CNY", {
    unlimited_quota: false, total_available: 500_000, user_quota: { total_available: 250_000 },
  });
  assert.deepEqual(cny, { balance: [{ currency: "CNY", total: 3.5, granted: 0, toppedUp: 3.5 }] });

  const tokens = await read("TOKENS", {
    unlimited_quota: false, total_available: 800, user_quota: { total_available: 900 },
  });
  assert.deepEqual(tokens, { credits: { remaining: 800 } });
});

test("New-API 匿名探测遇到网络故障会重试，确认站点不匹配后停止探测", async (t) => {
  const requests: { url: string; authenticated: boolean }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, authenticated: new Headers(init.headers).has("authorization") });
    if (requests.length === 1) throw new TypeError("fetch failed");
    return Response.json({ data: {} });
  });
  const { emit, updates } = rpcSession(t, "deepseek", "https://relay.example/v1");
  await setImmediate();
  for (let i = 0; i < 2; i++) {
    emit.agent_settled();
    await setImmediate();
  }

  const probe = { url: "https://relay.example/api/status", authenticated: false };
  assert.deepEqual(requests, [probe, probe]);
  assert.deepEqual(updates, []);
});
