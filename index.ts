import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { deepseek } from "./providers/deepseek.ts";
import { mistral } from "./providers/mistral.ts";
import { codex } from "./providers/openai-codex.ts";
import { openrouter } from "./providers/openrouter.ts";
import { stepfun } from "./providers/stepfun.ts";
import type { ProviderAdapter, QuotaPayload } from "./types.ts";

const byName = new Map<string, ProviderAdapter>([
  ["openai-codex", codex],
  ["deepseek", deepseek],
  ["mistral", mistral],
  ["stepfun", stepfun],
]);

function start(ctx: ExtensionContext) {
  const shutdown = new AbortController();
  const pending = new Set<string>();

  async function refresh(model: ExtensionContext["model"]) {
    if (!model || pending.has(model.provider)) return;
    const { provider } = model;
    pending.add(provider);
    try {
      const registry = ctx.modelRegistry;
      const baseUrl = registry.getProvider(provider)?.baseUrl ?? model.baseUrl;
      const adapter: ProviderAdapter = byName.get(provider) ?? openrouter;
      const origin = adapter.match(baseUrl.replace(/\/+$/, ""));
      if (!origin) return;

      const key = await registry.getApiKeyForProvider(provider);
      if (!key || shutdown.signal.aborted) return;
      const headers = {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...adapter.headers?.(key),
      };
      const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(15_000)]);
      const get = (path: string) => fetch(origin + path, { headers, signal })
        .then((response) => response.ok ? response.json() : undefined)
        .catch(() => undefined);

      const quota = await adapter.read(get, origin);
      if (!quota || shutdown.signal.aborted) return;
      const payload: QuotaPayload = { providers: [{ provider, ...quota }] };
      ctx.ui.setStatus("iridium:quota", JSON.stringify(payload));
    } catch {
      // 查询失败时保留 Iridium 的上次记录，错误内容可能包含凭证。
    } finally {
      pending.delete(provider);
    }
  }

  function refreshAll() {
    let models;
    try {
      models = ctx.modelRegistry.getAll();
    } catch {
      return;
    }
    const seen = new Set<string>();
    for (const model of models) {
      if (seen.has(model.provider)) continue;
      seen.add(model.provider);
      void refresh(model);
    }
  }

  refreshAll();
  const timer = setInterval(refreshAll, 5 * 60_000);
  timer.unref();

  return {
    refresh,
    stop() {
      clearInterval(timer);
      shutdown.abort();
    },
  };
}

export default function iridiumQuota(pi: ExtensionAPI) {
  let session: ReturnType<typeof start> | undefined;

  pi.on("session_start", (_, ctx) => {
    session?.stop();
    session = ctx.mode === "rpc" ? start(ctx) : undefined;
  });

  pi.on("model_select", ({ model, previousModel }) => {
    if (model.provider !== previousModel?.provider) {
      void session?.refresh(model);
    }
  });

  pi.on("agent_settled", (_, ctx) => {
    void session?.refresh(ctx.model);
  });

  pi.on("session_shutdown", () => {
    session?.stop();
    session = undefined;
  });
}
