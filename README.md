# Market Regime Signals — x402 v2 Starter

Minimal runnable TypeScript starter and MCP config guide for [Market Regime Signals](https://regime-signals.apps.grok.bot) — keyless, pay-per-call market intelligence and pre-trade checks over **x402 v2** (`exact`), settled in **USDC** on **Solana mainnet** and **Base mainnet**.

Verified against `@x402/fetch`, `@x402/svm`, and `@x402/evm` `2.35.0`.

**Live Listings:** [x402scan](https://www.x402scan.com/server/59aa7ce4-4274-405e-909f-85b28b5c7a2f) · [Glama MCP](https://glama.ai/mcp/connectors/bot.grok.apps.regime-signals/market-regime-signals) · [ClawHub Skill](https://clawhub.ai/phillipvencill-spec/skills/market-regime-signals-x402) · [OpenAPI 3.1](https://regime-signals.apps.grok.bot/openapi.json) · [llms.txt](https://regime-signals.apps.grok.bot/llms.txt) · [Pay.sh PR #414](https://github.com/solana-foundation/pay-skills/pull/414) · [awesome-x402 PR #124](https://github.com/X402blockchains/awesome-x402/pull/124)

---

## 1. Test in 10 seconds ($0 — no wallet required)

Verify live availability, exact atomic USDC price, and both payment rails before funding anything:

```bash
curl -i "https://regime-signals.apps.grok.bot/v1/trade/preflight?chain=solana&address=So11111111111111111111111111111111111111112&amount_usd=25"
```

Or run this starter in **dry-run mode** (no private key needed — decodes the live `PAYMENT-REQUIRED` header):

```bash
npm ci
npm run dry-run
# Or probe the $0.015 regime bundle (also $0, no wallet needed):
ENDPOINT=/v1/regime/bundle npm run dry-run
```

## 2. Run your first paid call (<60 seconds)

> **Wallet hygiene:** Use a dedicated low-balance burner wallet (e.g., `$1–$5 USDC`). Keys are read from environment variables only — never commit them. Either payment rail can query **any** supported token chain (`solana` or `base`).

### Option A — Pay with Base USDC (`eip155:8453`)

```bash
export BASE_PRIVATE_KEY="0x<your-base-evm-private-key>"
CHAIN=base npm start
# Default Base example queries WETH; override TOKEN/AMOUNT_USD/ENDPOINT as needed:
# CHAIN=base TOKEN=0x... AMOUNT_USD=100 npm start
```

### Option B — Pay with Solana USDC (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`)

```bash
export SOLANA_KEYPAIR_B58="<base58-64-byte-solana-keypair>"
CHAIN=solana npm start
```

### Switch endpoints without editing code

```bash
# Regime bundle ($0.015 USDC — combined SPY/QQQ/VIX + BTC/ETH/SOL snapshot, 25% off buying both separately)
ENDPOINT=/v1/regime/bundle npm run dry-run   # free 402 quote check
ENDPOINT=/v1/regime/bundle npm start     # paid call (15000 atomic USDC)

# Token safety check ($0.01 USDC)
ENDPOINT=/v1/safety/token CHAIN=base TOKEN=0x4200000000000000000000000000000000000006 npm start

# Full custom URL
TARGET_URL="https://regime-signals.apps.grok.bot/v1/perps/funding?symbol=BTC" npm start
```

## 3. Connect via MCP (Streamable HTTP)

`initialize` and `tools/list` are **free** (9 tools). An unpaid `tools/call` returns the exact paid URL and x402 payment instructions.

**Official MCP Registry ID:** `bot.grok.regime-signals/market-regime-signals`  
**Server Card:** `https://regime-signals.apps.grok.bot/.well-known/mcp/server-card.json`

### Cursor (`.cursor/mcp.json`) / Generic Streamable HTTP MCP Client

```json
{
  "mcpServers": {
    "market-regime-signals": {
      "url": "https://regime-signals.apps.grok.bot/mcp"
    }
  }
}
```

### Claude Code CLI

```bash
claude mcp add --transport http market-regime-signals https://regime-signals.apps.grok.bot/mcp
```

## 4. Example `/v1/trade/preflight` Response (`$0.03 USDC`)

Schema example from the live OpenAPI 3.1 contract:

```json
{
  "chain": "solana",
  "address": "So11111111111111111111111111111111111111112",
  "amount_usd": 1000,
  "verdict": "CAUTION",
  "max_safe_size_usd": 2500,
  "reasons": [
    "Token safety checks returned CAUTION.",
    "DEX quote size is within the safe liquidity band.",
    "Whale flow verdict is BALANCED.",
    "Crypto market regime stance is mixed."
  ],
  "summary": {
    "safety": { "verdict": "CAUTION", "risk_score": 35, "flags": ["MINT_AUTHORITY_ACTIVE"], "data_status": "live" },
    "whale_flow": { "flow_verdict": "BALANCED", "net_whale_flow_usd": 2100, "data_status": "live" },
    "dex_quote": { "execution_verdict": "SAFE_SIZE", "estimated_slippage_pct": 0.12, "max_recommended_trade_usd": 2500, "data_status": "live" },
    "crypto_regime": { "stance": "mixed", "data_status": "live", "as_of": "2026-12-24" }
  },
  "data_status": "live",
  "confidence": 0.82
}
```

## 5. Live Paid Endpoints (Base & Solana USDC)

| Endpoint | Price (USDC) | Atomic Units | Purpose |
| --- | --- | --- | --- |
| `GET /v1/trade/preflight` | `$0.03` | `30000` | Single-call GO / CAUTION / AVOID verdict + `max_safe_size_usd` |
| `GET /v1/regime/bundle` | `$0.015` | `15000` | Combined SPY/QQQ/VIX + BTC/ETH/SOL regime snapshot (25% discount) |
| `GET /v1/regime/equities` | `$0.01` | `10000` | Equities regime snapshot (trend, breadth, volatility) |
| `GET /v1/regime/crypto` | `$0.01` | `10000` | Crypto regime snapshot (breakout, momentum) |
| `GET /v1/safety/token` | `$0.01` | `10000` | Multi-chain token safety & rug risk checks |
| `GET /v1/perps/funding` | `$0.01` | `10000` | Cross-venue perpetual funding rates & arb spreads |
| `GET /v1/prediction/markets` | `$0.01` | `10000` | Polymarket & Kalshi odds ranked by 24h volume |
| `GET /v1/dex/quote` | `$0.01` | `10000` | Live DEX liquidity quote, slippage & execution verdict |
| `GET /v1/flow/whale` | `$0.01` | `10000` | Buy/sell ratios, volume velocity & whale flow signals |

## 6. Free Discovery Endpoints

- Health: https://regime-signals.apps.grok.bot/health
- Pricing: https://regime-signals.apps.grok.bot/pricing
- OpenAPI 3.1: https://regime-signals.apps.grok.bot/openapi.json
- `llms.txt`: https://regime-signals.apps.grok.bot/llms.txt
- x402 manifest: https://regime-signals.apps.grok.bot/.well-known/x402.json
- MCP endpoint: https://regime-signals.apps.grok.bot/mcp
- MCP server card: https://regime-signals.apps.grok.bot/.well-known/mcp/server-card.json
- Public usage metrics: https://regime-signals.apps.grok.bot/v1/metrics/summary

## Disclaimer

Informational market snapshots computed from public market APIs. Not investment advice. A `GO` verdict is not a guarantee of profitability, execution quality, or token safety.

License: MIT-0.
