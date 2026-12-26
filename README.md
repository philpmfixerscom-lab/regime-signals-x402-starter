# Market Regime Signals — x402 Starter

Minimal runnable TypeScript starter for [Market Regime Signals](https://regime-signals.apps.grok.bot), a pay-per-call **x402 v2** API settled in USDC on **Solana mainnet** and **Base mainnet**.

Verified against `@x402/fetch`, `@x402/svm`, and `@x402/evm` `2.35.0`.

## Quickstart

```bash
npm install
# Provide either or both (never commit keys):
export SOLANA_KEYPAIR_B58="<base58-64-byte-keypair>"
# and/or:
export BASE_PRIVATE_KEY="0x<base-evm-private-key>"

npm start
```

## Live Paid Endpoints (Base & Solana USDC)

| Endpoint | Price (USDC) | Purpose |
| --- | --- | --- |
| `GET /v1/trade/preflight` | `$0.03` | Single-call GO / CAUTION / AVOID verdict + `max_safe_size_usd` |
| `GET /v1/regime/bundle` | `$0.015` | Combined equities + crypto regime snapshot |
| `GET /v1/regime/equities` | `$0.01` | Equities regime snapshot |
| `GET /v1/regime/crypto` | `$0.01` | Crypto regime snapshot |
| `GET /v1/safety/token` | `$0.01` | Token safety & rug risk checks |
| `GET /v1/perps/funding` | `$0.01` | Perps funding rates |
| `GET /v1/prediction/markets` | `$0.01` | Prediction market odds |
| `GET /v1/dex/quote` | `$0.01` | Live DEX quote |
| `GET /v1/flow/whale` | `$0.01` | Whale flow signals |

## Free Discovery

- OpenAPI: https://regime-signals.apps.grok.bot/openapi.json
- LLMs.txt: https://regime-signals.apps.grok.bot/llms.txt
- x402 manifest: https://regime-signals.apps.grok.bot/.well-known/x402
- Streamable HTTP MCP: https://regime-signals.apps.grok.bot/mcp
