# Market Regime Signals — x402 v2 Starter

Minimal runnable TypeScript starter and MCP config guide for [Market Regime Signals](https://regime-signals.apps.grok.bot) **v1.9.1** — keyless, pay-per-call market intelligence and pre-trade checks over **x402 v2** (`exact`), settled on **3 live mainnet rails**: **Solana USDC**, **Base USDC**, and **Robinhood Chain USDG**.

| Rail | Network | Asset | payTo |
| --- | --- | --- | --- |
| Solana mainnet USDC | `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` (v1 name `solana`) | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | `HoeGxafPSPZzruQnzgCzDXpVRs3k41j4FEdJpqY5XBmc` |
| Base mainnet USDC | `eip155:8453` (v1 name `base`) | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | `0x711ac3a406267729ce9d901cc94e2b86036f246c` |
| Robinhood Chain mainnet USDG | `eip155:4663` (v1 name `robinhood`) | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` (Global Dollar, 6 decimals, EIP-3009) | `0x711ac3a406267729ce9d901cc94e2b86036f246c` |

The Robinhood Chain rail settles through the Priors facilitator `https://facilitator.priors.trade` (primary), with the keyless Primer facilitator `https://x402.primer.systems` as fallback. Any one of the 3 rails can pay for any of the **14 paid routes**. The remote MCP server at `https://regime-signals.apps.grok.bot/mcp` lists **17 tools**.

**Read-Only / Zero Custody.** The service returns informational market data only. It never places trades, never holds signing material, and never asks for a private key, seed phrase, or wallet connection. Security policy: [https://regime-signals.apps.grok.bot/security](https://regime-signals.apps.grok.bot/security).

Verified against `@x402/fetch`, `@x402/svm`, and `@x402/evm` `2.35.0`.

**Live Listings:** [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.phillipvencill-spec%2Fmarket-regime-signals/versions/latest) (`io.github.phillipvencill-spec/market-regime-signals`) · [x402scan](https://www.x402scan.com/server/59aa7ce4-4274-405e-909f-85b28b5c7a2f) · [Glama MCP](https://glama.ai/mcp/connectors/io.github.phillipvencill-spec/market-regime-signals) · [ClawHub Skill](https://clawhub.ai/phillipvencill-spec/skills/market-regime-signals-x402) · [OpenAPI 3.1](https://regime-signals.apps.grok.bot/openapi.json) · [llms.txt](https://regime-signals.apps.grok.bot/llms.txt) · [Pay.sh PR #414](https://github.com/solana-foundation/pay-skills/pull/414) · [awesome-x402 PR #124](https://github.com/X402blockchains/awesome-x402/pull/124)

---

## 1. Test in 10 seconds ($0 — no wallet required)

These endpoints are **free and need no wallet**:

```bash
# Free, no wallet: delayed previous-session regime sample
curl -s "https://regime-signals.apps.grok.bot/v1/public/sample/regime"
# Free, no wallet: dated historical regime gates vs realized SPY forward returns (in-sample reconstruction, not a live trading record)
curl -s "https://regime-signals.apps.grok.bot/v1/public/track-record"
# Free, no wallet: zero-custody trading-bot setup checklist (market=equities|crypto|solana_dex|perps|prediction)
curl -s "https://regime-signals.apps.grok.bot/v1/public/bot-setup?market=crypto"
```

Verify live availability, the exact atomic price, and all 3 payment rails before funding anything:

```bash
# $0.10 composite pre-trade dossier: unpaid call returns the 402 challenge on all 3 rails
curl -i "https://regime-signals.apps.grok.bot/v1/dossier/pre-trade?symbols=NVDA,CRWD,SPY"
```

```bash
curl -i "https://regime-signals.apps.grok.bot/v1/regime/robinhood-chain"
curl -i "https://regime-signals.apps.grok.bot/v1/regime/equities?symbols=NVDA,CRWD"
curl -i "https://regime-signals.apps.grok.bot/v1/trade/preflight?chain=robinhood&address=0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"
```

An unpaid request returns HTTP `402` with `accepts[]` containing the Solana USDC, Base USDC, and Robinhood Chain USDG options, plus a typed `outputSchema`.

Or run this starter in **dry-run mode** (no private key needed — decodes the live `PAYMENT-REQUIRED` header):

```bash
npm ci
# Dry-run the $0.03 trade preflight (the default endpoint). No private key needed.
# An unpaid request returns HTTP 402 with the Solana USDC, Base USDC, and Robinhood Chain USDG quotes.
npm run dry-run
ENDPOINT=/v1/trade/preflight npm run dry-run
# Probe the Robinhood Chain risk gate and print all 3 rails, including USDG:
npm run robinhood
# Probe the $0.10 pre-trade dossier on all 3 rails (also $0, no wallet needed):
npm run dossier
```

The `$0.015` regime bundle (`GET /v1/regime/bundle`) stays listed in the paid-route table below. Use the `$0.03` preflight dry-run above for a live `402` quote.

**Payment guard (`payment_guard.ts`, v1.9.1).** `npm run dry-run`, `npm run robinhood` and `npm run dossier` print `Payment guard: PASS` or `FAIL` for the live quote. Before any paid call, `starter.ts` and both examples send requests through the guard, which refuses to sign unless every option in the HTTP 402 quote:

- uses `scheme` `exact`;
- uses one of the 3 rails above with that rail's exact `network`, `asset` and `payTo`;
- quotes an amount that **equals** the published price of the route being called (100000 dossier, 30000 preflight, 15000 bundle and microstructure book, 10000 for the other routes, including `/v1/risk/position-size` and `/v1/risk/circuit-breaker`);
- names the same resource, when the quote includes one.

The guard also refuses redirects, other origins, unknown routes, and any request that carries a payment header before an unpaid quote for that route passed.

**Spend caps.** After the 402 quote passes those checks and before the payment is sent, the guard reserves the route price against `X402_MAX_SESSION_USD` (default `$0.25` per process) and `X402_MAX_DAILY_USD` (default `$1.00` per UTC day), and refuses the payment if either cap would be exceeded. The reservation is released only when the response clearly shows no settlement (a non-2xx status without a `PAYMENT-RESPONSE` header). It is kept on network errors and timeouts. The daily total is stored in `.x402-spend.json` in the working directory (gitignored). If that file is corrupt or a cap value is invalid, payment is refused. Session and daily totals are printed after each paid call. Run the offline tests with `npm test` (mocked fetch, no payments).

The 3 trading-bot routes added in v1.9.x work through `ENDPOINT`, for example `ENDPOINT="/v1/microstructure/book?venue=binance&symbol=BTC" npm run dry-run`.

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
# Trade preflight ($0.03 — GO / CAUTION / AVOID + max_safe_size_usd). Default dry-run endpoint.
ENDPOINT=/v1/trade/preflight npm run dry-run   # free 402 quote check
ENDPOINT=/v1/trade/preflight npm start         # paid call (30000 atomic units)

# Regime bundle ($0.015 — combined SPY/QQQ/VIX + BTC/ETH/SOL snapshot, 25% off buying both separately)
ENDPOINT=/v1/regime/bundle npm start         # paid call (15000 atomic units)

# Token safety check on Robinhood Chain ($0.01)
ENDPOINT=/v1/safety/token CHAIN=robinhood TOKEN=0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168 npm run dry-run

# Full custom URL
TARGET_URL="https://regime-signals.apps.grok.bot/v1/perps/funding?symbol=BTC" npm start
```

## 3. Connect via MCP (Streamable HTTP)

`initialize` and `tools/list` are **free**. The server lists **17 tools**: 14 paid routes plus 3 free tools (`get_public_sample_regime`, `get_public_track_record`, `get_bot_setup_checklist`). It also exposes 3 resources (`regime://sample`, `regime://track-record`, `regime://catalog`) and the prompt `pre_trade_risk_check`. An unpaid `tools/call` returns the exact paid URL and x402 payment instructions. This MCP server does not settle payments itself.

**Official MCP Registry:** [`io.github.phillipvencill-spec/market-regime-signals`](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.phillipvencill-spec%2Fmarket-regime-signals/versions/latest) (registry listing `1.9.1`; the live MCP server reports `1.9.1` at [`/.well-known/mcp.json`](https://regime-signals.apps.grok.bot/.well-known/mcp.json))  
**MCP server-card name:** `bot.grok.regime-signals/market-regime-signals`  
**Server Card:** `https://regime-signals.apps.grok.bot/.well-known/mcp/server-card.json`  
**A2A agent card:** `https://regime-signals.apps.grok.bot/.well-known/agent-card.json` (also `/.well-known/agent.json`)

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

### MCP tools (17)

| Tool | Backing route | Price |
| --- | --- | --- |
| `dossier_pre-trade` | `GET /v1/dossier/pre-trade` | `$0.10` |
| `trade_preflight` | `GET /v1/trade/preflight` | `$0.03` |
| `regime_bundle` | `GET /v1/regime/bundle` | `$0.015` |
| `microstructure_book` | `GET /v1/microstructure/book` | `$0.015` |
| `regime_equities` | `GET /v1/regime/equities` | `$0.01` |
| `regime_crypto` | `GET /v1/regime/crypto` | `$0.01` |
| `regime_robinhood-chain` | `GET /v1/regime/robinhood-chain` | `$0.01` |
| `safety_token` | `GET /v1/safety/token` | `$0.01` |
| `perps_funding` | `GET /v1/perps/funding` | `$0.01` |
| `prediction_markets` | `GET /v1/prediction/markets` | `$0.01` |
| `dex_quote` | `GET /v1/dex/quote` | `$0.01` |
| `flow_whale` | `GET /v1/flow/whale` | `$0.01` |
| `risk_position_size` | `GET /v1/risk/position-size` | `$0.01` |
| `risk_circuit_breaker` | `GET` or `POST /v1/risk/circuit-breaker` | `$0.01` |
| `get_public_sample_regime` | `GET /v1/public/sample/regime` | free |
| `get_public_track_record` | `GET /v1/public/track-record` | free |
| `get_bot_setup_checklist` | `GET /v1/public/bot-setup` | free |

### `@x402/fetch` quickstart (from the live bot-setup checklist)

```typescript
import { wrapFetchWithPayment } from "@x402/fetch";
const paidFetch = wrapFetchWithPayment(fetch, walletClient);
const res = await paidFetch("https://regime-signals.apps.grok.bot/v1/regime/crypto");
```

`walletClient` is the x402 client wallet for the rail you pay on. The runnable examples in this repo (`npm start`, `npm run robinhood`, `npm run dossier`) wire up Solana USDC, Base USDC, and Robinhood Chain USDG explicitly.

## 4. Decision fields on regime routes (v1.9.1)

Paid regime responses (`/v1/regime/equities`, `/v1/regime/crypto`, `/v1/regime/bundle`, `/v1/regime/robinhood-chain`) include deterministic decision fields:

- `action_gate`: `GO`, `CAUTION`, or `AVOID`
- `position_size_multiplier`
- `confidence_0_100` (backward-compatible alias of `signal_conviction_0_100`; `data_completeness_0_100` is reported separately)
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

## 6. Live Paid Endpoints (14 routes, 3 rails)

Prices are the same atomic amount on Solana USDC, Base USDC, and Robinhood Chain USDG.

| Endpoint | Price | Atomic Units | Purpose |
| --- | --- | --- | --- |
| `GET /v1/dossier/pre-trade` | `$0.10` | `100000` | Composite pre-trade dossier: cross-asset regime, commodities and macro context, up to 10 Robinhood Stock Tokens, perps funding stress, prediction-market vig, next 14 days of US macro events. Optional `symbols=NVDA,CRWD,SPY` |
| `GET /v1/trade/preflight` | `$0.03` | `30000` | Single-call GO / CAUTION / AVOID verdict + `max_safe_size_usd`. Query: `chain=solana\|base\|robinhood\|ethereum\|bsc`, `address=<token>` |
| `GET /v1/regime/bundle` | `$0.015` | `15000` | Combined SPY/QQQ/VIX + BTC/ETH/SOL regime snapshot (25% discount), with `action_gate` |
| `GET /v1/regime/equities` | `$0.01` | `10000` | Equities regime snapshot. Optional `symbols=NVDA,CRWD` for Robinhood Stock Token context |
| `GET /v1/regime/crypto` | `$0.01` | `10000` | BTC/ETH/SOL crypto regime snapshot, with `action_gate` |
| `GET /v1/regime/robinhood-chain` | `$0.01` | `10000` | Robinhood Chain `eip155:4663` risk gate from live gas, USDG peg, DEX liquidity, and tokenized-stock premium |
| `GET /v1/safety/token` | `$0.01` | `10000` | Multi-chain token safety. Query: `chain=solana\|base\|ethereum\|bsc\|robinhood`, `address=<token>` |
| `GET /v1/perps/funding` | `$0.01` | `10000` | Cross-venue perpetual funding rates & arb spreads |
| `GET /v1/prediction/markets` | `$0.01` | `10000` | Polymarket & Kalshi odds ranked by 24h volume, plus `cross_venue` comparison |
| `GET /v1/dex/quote` | `$0.01` | `10000` | DEX liquidity quote, slippage & execution verdict. Query: `token=<mint or address>`, optional `chain=...\|robinhood` |
| `GET /v1/flow/whale` | `$0.01` | `10000` | Buy/sell ratios, volume velocity & whale flow. Query: `token=<mint or address>`, optional `chain=...\|robinhood` |
| `GET /v1/microstructure/book` | `$0.015` | `15000` | **New in v1.9.x.** Live public L2 order-book microstructure, slippage, and execution gate for BTC, ETH, or SOL. Query: `venue=binance\|okx\|hyperliquid`, `symbol=BTC\|ETH\|SOL`, optional `size_usd` |
| `GET /v1/risk/position-size` | `$0.01` | `10000` | **New in v1.9.x.** Deterministic position size, stops, quarter-Kelly, and regime-scaled risk budget from caller inputs. Required query: `equity_usd`, `risk_pct`, `entry_price`, `atr`; optional `atr_mult`, `fee_bps_rt`, `slippage_bps_rt`, `win_rate`, `payoff_ratio`, `regime` |
| `GET` / `POST /v1/risk/circuit-breaker` | `$0.01` | `10000` | **New in v1.9.x.** Stateless session circuit breaker for drawdown, daily loss, exposure, concentration, and consecutive losses. GET query: `equity_usd`, `peak_equity_usd`, `daily_pnl_usd`, `open_notional_usd`; optional `max_daily_loss_pct`, `max_drawdown_pct`, `consecutive_losses`. POST takes the same fields as JSON, plus optional `positions` |

A bare `GET /v1/dex/quote` or `GET /v1/flow/whale` with no query string returns HTTP `402`. If `token` is supplied and invalid, the route returns HTTP `400` and does not settle.

Unknown tickers in `symbols=` (for example `symbols=ZZZZQ`) return HTTP `400` `unknown_symbols` before any 402 challenge, on both `/v1/regime/equities` and `/v1/dossier/pre-trade`. More than 10 tickers on the dossier returns `400` `invalid_symbols`.

## 7. Free Discovery Endpoints

- Bot setup checklist: https://regime-signals.apps.grok.bot/v1/public/bot-setup?market=crypto (`market=equities|crypto|solana_dex|perps|prediction`)

- Health: https://regime-signals.apps.grok.bot/health
- Catalog: https://regime-signals.apps.grok.bot/v1/catalog
- Pricing (HTML for browsers, JSON for `Accept: application/json`): https://regime-signals.apps.grok.bot/pricing
- OpenAPI 3.1: https://regime-signals.apps.grok.bot/openapi.json
- `llms.txt`: https://regime-signals.apps.grok.bot/llms.txt
- x402 manifest: https://regime-signals.apps.grok.bot/.well-known/x402
- MCP endpoint: https://regime-signals.apps.grok.bot/mcp
- MCP manifest (17 tools): https://regime-signals.apps.grok.bot/.well-known/mcp.json
- MCP server card: https://regime-signals.apps.grok.bot/.well-known/mcp/server-card.json
- Public usage metrics: https://regime-signals.apps.grok.bot/v1/metrics/summary
- Free delayed sample: https://regime-signals.apps.grok.bot/v1/public/sample/regime
- Free track record: https://regime-signals.apps.grok.bot/v1/public/track-record
- A2A agent card: https://regime-signals.apps.grok.bot/.well-known/agent-card.json
- Security (Read-Only / Zero Custody): https://regime-signals.apps.grok.bot/security

## 7a. Trading-bot runtime primitives (v1.9.1)

The free checklist `GET /v1/public/bot-setup?market=crypto` lists this gate chain (the service does not run the bot or hold keys):

| Order | Call | Price | Purpose |
| --- | --- | --- | --- |
| 1 | `GET /v1/regime/crypto` | `$0.01` | Live crypto action gate |
| 2 | `GET /v1/microstructure/book` | `$0.015` | L2 spread, imbalance, and slippage gate |
| 3 | `GET /v1/risk/position-size` | `$0.01` | Size the trade from equity, ATR, and regime |
| 4 | `POST /v1/risk/circuit-breaker` | `$0.01` | Session halt check, including position concentration |

```bash
# Free 402 quotes for the three runtime primitives (no wallet, $0)
curl -i "https://regime-signals.apps.grok.bot/v1/microstructure/book?venue=binance&symbol=BTC"
curl -i "https://regime-signals.apps.grok.bot/v1/risk/position-size?equity_usd=10000&risk_pct=1&entry_price=100&atr=2"
curl -i "https://regime-signals.apps.grok.bot/v1/risk/circuit-breaker?equity_usd=10000&peak_equity_usd=10500&daily_pnl_usd=-50&open_notional_usd=800"
curl -i -X POST "https://regime-signals.apps.grok.bot/v1/risk/circuit-breaker" -H "content-type: application/json" \
  -d '{"equity_usd":10000,"peak_equity_usd":10500,"daily_pnl_usd":-50,"open_notional_usd":800}'

# Paid calls through this starter (needs a funded key for the chosen rail)
ENDPOINT="/v1/microstructure/book?venue=binance&symbol=BTC" npm start
ENDPOINT="/v1/risk/position-size?equity_usd=10000&risk_pct=1&entry_price=100&atr=2" npm start
```

Suggested cadence from the checklist: poll every 300 seconds (48 paid cycles per day). Checklist risk limits: `max_position_pct` 8, `daily_loss_cap_pct` 3, `max_spread_bps` 6.

## 8. Pre-trade dossier example

`examples/dossier_pre_trade_usdg.ts` prints the free HTTP `402` challenge for `GET /v1/dossier/pre-trade` (`$0.10`, `100000` atomic) on all 3 rails and pins the Robinhood Chain USDG option (network, asset, payTo, and a `100000` atomic cap) before signing anything. It is a dry-run unless both `PAY=1` and `ROBINHOOD_PRIVATE_KEY` are set.

```bash
npm run dossier
SYMBOLS=NVDA,CRWD,SPY npm run dossier

# Paid call — spends $0.10 of USDG on Robinhood Chain mainnet:
PAY=1 ROBINHOOD_PRIVATE_KEY="0x<your-evm-private-key>" npm run dossier
```

## Disclaimer

Market Regime Signals supplies informational data only. Nothing in this repository or in the service responses is investment, financial or trading advice. There is no guarantee of accuracy or results. Users and their automated agents are solely responsible for all trading decisions and losses. The operator is not liable for any losses. Provided as-is. Full terms: https://regime-signals.apps.grok.bot/terms

A `GO` verdict is not a guarantee of profitability, execution quality, or token safety.

License: MIT-0.
