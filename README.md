# pi-usage-for-iridium

> **注意 / Notice**：本扩展**专用于 [Iridium](https://github.com/kumoSleeping/Iridium)**。它仅在 `pi` 的 `rpc` 模式下静默向 Iridium 推送多 provider 额度与余额数据，**不提供任何 TUI 界面展示或斜杠命令——单独安装到普通终端 `pi` 中没有任何效果。**
>
> This extension is built **exclusively for Iridium**. It only runs in `pi` `rpc` mode and pushes provider quota/balance payloads to Iridium via `setStatus("iridium:quota", ...)`. It provides no TUI widgets or commands and **does nothing if installed standalone in regular `pi`**.

## 安装 / Install

```bash
pi install npm:pi-usage-for-iridium
```

或从 Git 仓库安装 / Or install from Git:

```bash
pi install git:github.com/WindowsSov8forUs/pi-usage-for-iridium
```

## 支持的 Provider / Supported Providers

| Provider | 匹配方式 | 上报内容 |
|---|---|---|
| `openai-codex` | 名称 + 官方 `https://chatgpt.com/backend-api` | 5 小时 / 7 天及子模型已用百分比窗口、`planType`、额外点数（`credits`） |
| `deepseek` | 名称 + 官方 `https://api.deepseek.com`（含 `/v1`） | 按币种上报总余额、赠送余额、充值余额 |
| `mistral` | 名称 + 官方 `https://api.mistral.ai`（含 `/v1`） | `vibe` / `api` 月度预算（或合并后的 `monthly` 窗口）与 `planType` |
| `stepfun` | 名称 + 官方 `api.stepfun.com`（CNY）/ `api.stepfun.ai`（USD） | 预付账户总余额、代金券与现金余额（不含 Step Plan 订阅点数） |
| OpenRouter | `baseUrl` 为 `https://openrouter.ai/api/v1`（兼容自定义 provider 别名） | USD 可用余额（取账号余额与 Key 限额较小值），免费层上报每日请求占比 |
| New-API 中转 | 其他已配置凭证的 HTTP(S) provider，匿名探测 `/api/status` 命中后生效 | 通过 `/api/usage/token` 上报 USD / CNY 余额或 TOKENS 点数 |

## 工作方式 / How It Works

- 仅在 `ctx.mode === "rpc"` 时激活，在 `session_start`、切换 provider 的 `model_select`、`agent_settled` 以及每 5 分钟定时刷新，`session_shutdown` 时清理定时器与在途请求。
- 凭证统一从 `pi` 的 `modelRegistry.getApiKeyForProvider()` 读取（复用 `pi` 的 OAuth 刷新与环境变量配置）；推送内容不包含任何 API Key、Token 或账号标识。
- 未配置凭证或查询失败的 provider 会静默跳过，不覆盖 Iridium 中已有的上次记录。

## License

[MIT](./LICENSE)
