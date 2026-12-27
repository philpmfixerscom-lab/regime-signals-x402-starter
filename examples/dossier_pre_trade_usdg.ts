// Pre-trade dossier example for Market Regime Signals v1.9.1
// Free by default: prints the live HTTP 402 challenge for GET /v1/dossier/pre-trade ($0.10).
// Pays only when PAY=1 and ROBINHOOD_PRIVATE_KEY are both set.
//
//   npm run dossier
//   SYMBOLS=NVDA,CRWD,SPY npm run dossier
//   PAY=1 ROBINHOOD_PRIVATE_KEY=0x... npm run dossier
//
// Rail: Robinhood Chain mainnet USDG, eip155:4663,
// asset 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168 (Global Dollar, 6 decimals, EIP-3009),
// payTo 0x711ac3a406267729ce9d901cc94e2b86036f246c. 100000 atomic = $0.10.
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";
import { assertSafeChallenge, createGuardedFetch } from "../payment_guard.js";

const BASE_URL = "https://regime-signals.apps.grok.bot";
const ROBINHOOD_NETWORK = "eip155:4663";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const PAY_TO = "0x711ac3a406267729ce9d901cc94e2b86036f246c";
const MAX_ATOMIC = 100000n; // hard cap: $0.10 dossier

type Accept = {
  network?: string; asset?: string; amount?: string; maxAmountRequired?: string;
  payTo?: string; maxTimeoutSeconds?: number; extra?: { name?: string; version?: string; feePayer?: string };
};

async function main() {
  const symbols = process.env.SYMBOLS ?? "NVDA,CRWD,SPY";
  const url = `${BASE_URL}/v1/dossier/pre-trade?symbols=${encodeURIComponent(symbols)}`;

  // 1. Free challenge
  const challenge = await fetch(url, { redirect: "error" });
  console.log("GET", url, "-> HTTP", challenge.status);
  if (challenge.status === 400) {
    console.log(await challenge.text()); // e.g. unknown_symbols
    return;
  }
  if (challenge.status !== 402) {
    console.log((await challenge.text()).slice(0, 800));
    return;
  }
  const header = challenge.headers.get("PAYMENT-REQUIRED");
  const body = (await challenge.json()) as { accepts?: Accept[]; sample_url?: string };
  const decoded = header
    ? (JSON.parse(Buffer.from(header, "base64").toString("utf8")) as { accepts?: Accept[] })
    : body;
  const accepts = decoded.accepts ?? [];
  for (const a of accepts) {
    console.log(`  - ${a.network} | ${a.amount ?? a.maxAmountRequired} atomic | ${a.asset} -> ${a.payTo}`);
  }
  console.log("Free sample:", body.sample_url ?? `${BASE_URL}/v1/public/sample/regime`);

  // 2. Pin the Robinhood Chain USDG option before signing anything
  const rh = accepts.find((a) => a.network === ROBINHOOD_NETWORK);
  if (!rh) throw new Error("Robinhood Chain rail eip155:4663 missing from accepts[]");
  if ((rh.asset ?? "").toLowerCase() !== USDG) throw new Error("Unexpected USDG asset " + rh.asset);
  if ((rh.payTo ?? "").toLowerCase() !== PAY_TO) throw new Error("Unexpected payTo " + rh.payTo);
  if (BigInt(rh.amount ?? rh.maxAmountRequired ?? "0") > MAX_ATOMIC) throw new Error("Price above $0.10 cap");
  // Full guard over every rail: exact $0.10 price, scheme, network, asset and payTo.
  assertSafeChallenge("/v1/dossier/pre-trade", { accepts });
  console.log("Payment guard: PASS");

  const key = process.env.ROBINHOOD_PRIVATE_KEY as `0x${string}` | undefined;
  if (process.env.PAY !== "1" || !key) {
    console.log("Dry-run only. No payment signed or sent. Set PAY=1 and ROBINHOOD_PRIVATE_KEY to pay in USDG.");
    return;
  }

  // 3. Paid call: ExactEvmScheme signs EIP-3009 transferWithAuthorization for USDG
  const fetchWithPayment = wrapFetchWithPaymentFromConfig(createGuardedFetch(url), {
    schemes: [{ network: "eip155:4663", client: new ExactEvmScheme(privateKeyToAccount(key)) }],
  });
  const res = await fetchWithPayment(url);
  console.log("HTTP", res.status);
  console.log(await res.text());
  const receipt = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
  if (receipt) console.log("settlement:", decodePaymentResponseHeader(receipt));
}

main().catch((e) => { console.error(e); process.exit(1); });
