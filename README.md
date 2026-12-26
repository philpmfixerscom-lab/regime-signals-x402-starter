# Market Regime Signals — x402 v2 Starter

Minimal runnable TypeScript starter and MCP config guide for [Market Regime Signals](https://regime-signals.apps.grok.bot) **v1.6.0** — keyless, pay-per-call market intelligence and pre-trade checks over **x402 v2** (`exact`), settled on **3 live mainnet rails**:

| Rail | Network | Asset | payTo |
| --- | --- | --- | --- |
| Solana mainnet USDC | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` (v1 name `solana`) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | `HoeGxafPSPZzruQnzgCzDXpVRs3k41j4FEdJpqY5XBmc` |
| Base mainnet USDC | `eip155:8453` (v1 name `base`) | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | `0x711ac3a406267729ce9d901cc94e2b86036f246c` |
| Robinhood Chain mainnet USDG | `eip155:4663` (v1 name `robinhood`) | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` (Global Dollar, 6 decimals, EIP-3009) | `0x711ac3a406267729ce9d901cc94e2b86036f246c` |

The Robinhood Chain rail is verified by the keyless Primer facilitator `https://x402.primer.systems` (fallback `https://facilitator.ultravioletadao.xyz`). Any one of the 3 rails can pay for any of the 10 paid routes.

Verified against `@x402/fetch`, `@x402/svm`, and `@x402/evm` `2.35.0`.

**Live Listings:** [x402scan](https://www.x402scan.com/server/59aa7ce4-4274-405e-909f-85b28b5c7a2f) · [Glama MCP](https://glama.ai/mcp/connectors/bot.grok.apps.regime-signals/market-regime-signals) · [ClawHub Skill](https://clawhub.ai/phillipvencill-spec/skills/market-regime-signals-x402) · [OpenAPI 3.1](https://regime-signals.apps.grok.bot/openapi.json) · [llms.txt](https://regime-signals.apps.grok.bot/llms.txt) · [Pay.sh PR #414](https://github.com/solana-foundation/pay-skills/pull/414) · [awesome-x402 PR #124](https://github.com/X402blockchains/awesome-x402/pull/124)

---

## 1. Test in 10 seconds ($0 — no wallet required)

Verify live availability, the exact atomic price, and all 3 payment rails before funding anything:

```bash
curl -i "https://regime-signals.apps.grok.bot/v1/regime/robinhood-chain"
curl -i "https://regime-signals.apps.grok.bot/v1/regime/equities?symbols=NVDA,CRWD"
curl -i "https://regime-signals.apps.grok.bot/v1/trade/preflight?chain=robinhood&address=0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"
```

An unpaid request returns HTTP `402` with `accepts[]` containing the Solana USDC, Base USDC, and Robinhood Chain USDG options, plus a typed `outputSchema`.

Or run this starter in **dry-run mode** (no private key needed — decodes the live `PAYMENT-REQUIRED` header):

```bash
npm ci
npm run dry-run
# Probe the $0.015 regime bundle (also $0, no wallet needed):
ENDPOINT=/v1/regime/bundle npm run dry-run
# Probe the Robinhood Chain risk gate and print all 3 rails, including USDG:
npm run robinhood
```

## 2. Run your first paid call (<60 seconds)

> **Wallet hygiene:** Use a dedicated low-balance burner wallet (e.g., `$1–$5` of USDC or USDG). Keys are read from environment variables only — never commit them. Any payment rail can query **any** supported token chain (`solana`, `base`, `ethereum`, `bsc`, or `robinhood`).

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

### Option C — Pay with Robinhood Chain USDG (`eip155:4663`)

`examples/robinhood_chain_usdg.ts` defaults to a free dry-run of `GET /v1/regime/robinhood-chain`. It signs and pays only when both `PAY=1` and `ROBINHOOD_PRIVATE_KEY` are set.

```bash
npm run robinhood
ENDPOINT="/v1/regime/equities?symbols=NVDA,CRWD" npm run robinhood

# Paid call — spends USDG on Robinhood Chain mainnet:
export ROBINHOOD_PRIVATE_KEY="0x<your-evm-private-key>"
PAY=1 npm run robinhood
```

### Switch endpoints without editing code

```bash
# Regime bundle ($0.015 — combined SPY/QQQ/VIX + BTC/ETH/SOL snapshot, 25% off buying both separately)
ENDPOINT=/v1/regime/bundle npm run dry-run   # free 402 quote check
ENDPOINT=/v1/regime/bundle npm start         # paid call (15000 atomic units)

# Token safety check on Robinhood Chain ($0.01)
ENDPOINT=/v1/safety/token CHAIN=robinhood TOKEN=0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168 npm run dry-run

# Full custom URL
TARGET_URL="https://regime-signals.apps.grok.bot/v1/perps/funding?symbol=BTC" npm start
```

## 3. Connect via MCP (Streamable HTTP)

`initialize` and `tools/list` are **free** (10 tools, one per paid route, including `regime_robinhood-chain`). An unpaid `tools/call` returns the exact paid URL and x402 payment instructions. This MCP server does not settle payments itself.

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

## 4. Decision fields on regime routes (v1.6.0)

Paid regime responses (`/v1/regime/equities`, `/v1/regime/crypto`, `/v1/regime/bundle`, `/v1/regime/robinhood-chain`) include deterministic decision fields:

- `action_gate`: `GO`, `CAUTION`, or `AVOID`
- `position_size_multiplier`
- `confidence_0_100`
- `data_freshness_sec`
- `invalidation_levels`
- `regime_age_bars`

Optional `symbols=` on `/v1/regime/equities` (for example `symbols=NVDA,CRWD`) adds Robinhood Chain Stock Token context: canonical token check, multiplier, halt, dividend, and DEX premium.

`chain=robinhood` is supported on `/v1/safety/token`, `/v1/dex/quote`, `/v1/flow/whale`, and `/v1/trade/preflight`.

## 5. Example `/v1/trade/preflight` Response (`$0.03`)

Schema example from the OpenAPI 3.1 contract (illustrative field layout, not a live quote):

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

## 6. Live Paid Endpoints (10 routes, 3 rails)

Prices are the same atomic amount on Solana USDC, Base USDC, and Robinhood Chain USDG.

| Endpoint | Price | Atomic Units | Purpose |
| --- | --- | --- | --- |
| `GET /v1/trade/preflight` | `$0.03` | `30000` | Single-call GO / CAUTION / AVOID verdict + `max_safe_size_usd`. Query: `chain=solana\|base\|robinhood`, `address=<token>` |
| `GET /v1/regime/bundle` | `$0.015` | `15000` | Combined SPY/QQQ/VIX + BTC/ETH/SOL regime snapshot (25% discount), with `action_gate` |
| `GET /v1/regime/equities` | `$0.01` | `10000` | Equities regime snapshot. Optional `symbols=NVDA,CRWD` for Robinhood Stock Token context |
| `GET /v1/regime/crypto` | `$0.01` | `10000` | BTC/ETH/SOL crypto regime snapshot, with `action_gate` |
| `GET /v1/regime/robinhood-chain` | `$0.01` | `10000` | Robinhood Chain `eip155:4663` risk gate from live gas, USDG peg, DEX liquidity, and tokenized-stock premium |
| `GET /v1/safety/token` | `$0.01` | `10000` | Multi-chain token safety. Query: `chain=solana\|base\|ethereum\|bsc\|robinhood`, `address=<token>` |
| `GET /v1/perps/funding` | `$0.01` | `10000` | Cross-venue perpetual funding rates & arb spreads |
| `GET /v1/prediction/markets` | `$0.01` | `10000` | Polymarket & Kalshi odds ranked by 24h volume, plus `cross_venue` comparison |
| `GET /v1/dex/quote` | `$0.01` | `10000` | DEX liquidity quote, slippage & execution verdict. Query: `token=<mint or address>`, optional `chain=...\|robinhood` |
| `GET /v1/flow/whale` | `$0.01` | `10000` | Buy/sell ratios, volume velocity & whale flow. Query: `token=<mint or address>`, optional `chain=...\|robinhood` |

A bare `GET /v1/dex/quote` or `GET /v1/flow/whale` with no query string returns HTTP `402`. If `token` is supplied and invalid, the route returns HTTP `400` and does not settle.

## 7. Free Discovery Endpoints

- Health: https://regime-signals.apps.grok.bot/health
- Catalog: https://regime-signals.apps.grok.bot/v1/catalog
- Pricing: https://regime-signals.apps.grok.bot/pricing
- OpenAPI 3.1: https://regime-signals.apps.grok.bot/openapi.json
- `llms.txt`: https://regime-signals.apps.grok.bot/llms.txt
- x402 manifest: https://regime-signals.apps.grok.bot/.well-known/x402
- MCP endpoint: https://regime-signals.apps.grok.bot/mcp
- MCP server card: https://regime-signals.apps.grok.bot/.well-known/mcp/server-card.json
- Public usage metrics: https://regime-signals.apps.grok.bot/v1/metrics/summary

## Disclaimer

Informational market snapshots computed from public market APIs. Not investment advice. A `GO` verdict is not a guarantee of profitability, execution quality, or token safety.

License: MIT-0.
