import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import iridiumQuota from "../index.ts";
import { deepseek } from "../providers/deepseek.ts";
import { codex } from "../providers/openai-codex.ts";

test("Codex 按时长识别主窗口和子模型窗口，将重置时间转换为毫秒", () => {
  const quota = codex.parse({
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
  });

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

test("DeepSeek 按币种保留余额明细，将字符串金额转为数字", () => {
  const quota = deepseek.parse({
    balance_infos: [
      { currency: "CNY", total_balance: "85.40", granted_balance: "10", topped_up_balance: "75.40" },
      { currency: "USD", total_balance: "0.00", granted_balance: "0", topped_up_balance: "0" },
    ],
  });
  assert.deepEqual(quota, {
    balance: [
      { currency: "CNY", total: 85.4, granted: 10, toppedUp: 75.4 },
      { currency: "USD", total: 0, granted: 0, toppedUp: 0 },
    ],
  });
});

test("同一 provider 查询期间合并刷新，查询失败后允许再次刷新", async (t) => {
  const response = Promise.withResolvers<Response>();
  const request = t.mock.method(globalThis, "fetch", () => response.promise);
  const ctx = {
    mode: "rpc",
    model: { provider: "deepseek" },
    modelRegistry: {
      getProvider: () => ({ baseUrl: "https://api.deepseek.com" }),
      getApiKeyForProvider: async (id: string) => id === "deepseek" ? "test-key" : undefined,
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
