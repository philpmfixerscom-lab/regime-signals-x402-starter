// Robinhood Chain USDG example for Market Regime Signals v1.9.1
// Free by default: prints the live HTTP 402 challenge and its 3 payment rails.
// A paid call happens only when PAY=1 and ROBINHOOD_PRIVATE_KEY is set.
//
//   npm run robinhood
//   ENDPOINT="/v1/regime/equities?symbols=NVDA,CRWD" npm run robinhood
//   PAY=1 ROBINHOOD_PRIVATE_KEY=0x... npm run robinhood
//
// Settlement rail: Robinhood Chain Mainnet USDG, network eip155:4663,
// asset 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168 (Global Dollar, 6 decimals,
// EIP-3009). The same 402 also offers Solana USDC and Base USDC.
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";
import { assertSafeChallenge, createGuardedFetch } from "../payment_guard.js";

const BASE_URL = "https://regime-signals.apps.grok.bot";
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const ROBINHOOD_NETWORK = "eip155:4663";

type Accept = {
  scheme?: string;
  network?: string;
  asset?: string;
  amount?: string;
  maxAmountRequired?: string;
  payTo?: string;
  extra?: { name?: string; version?: string };
};

function symbolFor(a: Accept): string {
  if ((a.asset ?? "").toLowerCase() === USDG.toLowerCase()) return "USDG";
  if (a.network === "eip155:8453" || a.network?.startsWith("solana:")) return "USDC";
  return a.extra?.name ?? "unknown";
}

function targetUrl(): string {
  if (process.env.TARGET_URL) return process.env.TARGET_URL;
  const endpoint = process.env.ENDPOINT ?? "/v1/regime/robinhood-chain";
  return new URL(endpoint, BASE_URL).toString();
}

async function readChallenge(url: string): Promise<{ status: number; accepts: Accept[]; body: string }> {
  const res = await fetch(url);
  const body = await res.text();
  let accepts: Accept[] = [];
  const header = res.headers.get("PAYMENT-REQUIRED");
  if (header) {
    const decoded = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as { accepts?: Accept[] };
    accepts = decoded.accepts ?? [];
  } else {
    try {
      const parsed = JSON.parse(body) as { accepts?: Accept[] };
      accepts = parsed.accepts ?? [];
    } catch {
      accepts = [];
    }
  }
  return { status: res.status, accepts, body };
}

function printRails(accepts: Accept[]) {
  console.log("accepts[] rails: " + accepts.length);
  for (const a of accepts) {
    const atomic = a.amount ?? a.maxAmountRequired ?? "?";
    const usd = atomic !== "?" ? (Number(atomic) / 1_000_000).toFixed(3) : "?";
    const mark = a.network === ROBINHOOD_NETWORK ? "  <-- Robinhood Chain USDG" : "";
    console.log(
      "  - " + a.network + " | " + symbolFor(a) + " | $" + usd + " (" + atomic + " atomic) | asset " + a.asset + " | payTo " + a.payTo + mark
    );
  }
}

async function main() {
  const url = targetUrl();
  const challenge = await readChallenge(url);
  console.log("GET " + url);
  console.log("HTTP " + challenge.status);
  if (challenge.status !== 402) {
    console.log(challenge.body.slice(0, 800));
    return;
  }
  printRails(challenge.accepts);
  const rh = challenge.accepts.find((a) => a.network === ROBINHOOD_NETWORK);
  if (!rh) {
    throw new Error("Robinhood Chain rail eip155:4663 was not present in accepts[]");
  }
  if ((rh.asset ?? "").toLowerCase() !== USDG.toLowerCase()) {
    throw new Error("Unexpected Robinhood Chain asset " + rh.asset);
  }
  // Full guard over every rail: exact published route price, scheme, network, asset and payTo.
  assertSafeChallenge(new URL(url).pathname, { accepts: challenge.accepts });
  console.log("Payment guard: PASS");

  const pay = process.env.PAY === "1";
  const key = process.env.ROBINHOOD_PRIVATE_KEY as `0x${string}` | undefined;
  if (!pay || !key) {
    console.log("\nDry-run only. No payment was signed or sent.");
    console.log("To pay this challenge in Robinhood Chain USDG, set PAY=1 and ROBINHOOD_PRIVATE_KEY.");
    return;
  }

  const account = privateKeyToAccount(key);
  const fetchWithPayment = wrapFetchWithPaymentFromConfig(createGuardedFetch(url), {
    schemes: [{ network: "eip155:4663", client: new ExactEvmScheme(account) }],
  });
  console.log("\nCalling (paid, Robinhood Chain USDG):", url);
  const res = await fetchWithPayment(url);
  console.log("HTTP", res.status);
  console.log(await res.text());
  const receipt = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
  if (receipt) console.log("settlement:", decodePaymentResponseHeader(receipt));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
