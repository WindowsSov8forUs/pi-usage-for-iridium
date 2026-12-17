import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { deepseek } from "./providers/deepseek.ts";
import { codex } from "./providers/openai-codex.ts";
import type { ProviderAdapter, QuotaPayload } from "./types.ts";

const adapters = [codex, deepseek];

function start(ctx: ExtensionContext) {
  const shutdown = new AbortController();
  const pending = new Set<string>();

  async function query(adapter: ProviderAdapter) {
    const { provider, requiredBaseUrl } = adapter;
    if (pending.has(provider)) return;
    pending.add(provider);
    try {
      const registry = ctx.modelRegistry;
      if (requiredBaseUrl) {
        const baseUrl = registry.getProvider(provider)?.baseUrl;
        if (baseUrl?.replace(/\/+$/, "").replace(/\/v1$/, "") !== requiredBaseUrl) return;
      }

      const key = await registry.getApiKeyForProvider(provider);
      if (!key || shutdown.signal.aborted) return;
      const response = await fetch(adapter.url, {
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          ...adapter.headers?.(key),
        },
        signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(15_000)]),
      });
      if (!response.ok) return;

      const quota = adapter.parse(await response.json());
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
    for (const adapter of adapters) void query(adapter);
  }

  refreshAll();
  const timer = setInterval(refreshAll, 5 * 60_000);
  timer.unref();

  return {
    refresh(provider: string | undefined) {
      const adapter = adapters.find((item) => item.provider === provider);
      if (adapter) void query(adapter);
    },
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
      session?.refresh(model.provider);
    }
  });

  pi.on("agent_settled", (_, ctx) => {
    session?.refresh(ctx.model?.provider);
  });

  pi.on("session_shutdown", () => {
    session?.stop();
    session = undefined;
  });
}
