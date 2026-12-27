// Market Regime Signals v1.9.1 — pay-per-call x402 v2 starter
// Verified against @x402/fetch, @x402/svm, @x402/evm 2.35.0.
//
// Free dry-run (no wallet needed):   npm run dry-run
// Paid call (Base or Solana USDC):   BASE_PRIVATE_KEY=0x... npm start
//                                    SOLANA_KEYPAIR_B58=... npm start
// Optional overrides: ENDPOINT, CHAIN (solana|base), TOKEN, AMOUNT_USD, TARGET_URL
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactSvmScheme } from "@x402/svm";
import { ExactEvmScheme } from "@x402/evm";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { privateKeyToAccount } from "viem/accounts";
import { assertSafeChallenge, createGuardedFetch, decodeChallenge } from "./payment_guard.js";

const BASE_URL = "https://regime-signals.apps.grok.bot";
const DEFAULT_TOKENS: Record<string, string> = {
  solana: "So11111111111111111111111111111111111111112", // Wrapped SOL
  base: "0x4200000000000000000000000000000000000006", // Base WETH
};

const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const ch of s) {
    const i = b58.indexOf(ch);
    if (i < 0) throw new Error("invalid base58 character");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const ch of s) {
    if (ch === "1") bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

function buildTargetUrl(): string {
  if (process.env.TARGET_URL) return process.env.TARGET_URL;

  const endpoint = process.env.ENDPOINT ?? "/v1/trade/preflight";
  const chain = (process.env.CHAIN ?? (process.env.BASE_PRIVATE_KEY && !process.env.SOLANA_KEYPAIR_B58 ? "base" : "solana")).toLowerCase();
  const token = process.env.TOKEN ?? DEFAULT_TOKENS[chain] ?? DEFAULT_TOKENS.solana;
  const amountUsd = process.env.AMOUNT_USD ?? "25";

  const url = new URL(endpoint, BASE_URL);
  if (endpoint === "/v1/trade/preflight") {
    url.searchParams.set("chain", chain);
    url.searchParams.set("address", token);
    url.searchParams.set("amount_usd", amountUsd);
  } else if (endpoint === "/v1/safety/token") {
    url.searchParams.set("chain", chain);
    url.searchParams.set("address", token);
  } else if (endpoint === "/v1/dex/quote") {
    url.searchParams.set("chain", chain);
    url.searchParams.set("token", token);
    url.searchParams.set("amount_usd", amountUsd);
  } else if (endpoint === "/v1/flow/whale") {
    url.searchParams.set("chain", chain);
    url.searchParams.set("token", token);
  }
  return url.toString();
}

async function runDryRun(url: string) {
  const t0 = performance.now();
  const res = await fetch(url);
  const ms = Math.round(performance.now() - t0);
  console.log(`DRY-RUN (unpaid) -> HTTP ${res.status} in ${ms}ms`);
  console.log("URL:", url);

  const prHeader = res.headers.get("PAYMENT-REQUIRED");
  if (prHeader) {
    try {
      const decoded = JSON.parse(Buffer.from(prHeader, "base64").toString("utf8"));
      console.log("x402Version:", decoded.x402Version);
      try {
        assertSafeChallenge(new URL(url).pathname, decodeChallenge(prHeader, null));
        console.log("Payment guard: PASS (exact published price, scheme, network, asset and payTo on every rail)");
      } catch (e) {
        console.log("Payment guard: FAIL -", (e as Error).message);
      }
      console.log("Accepted payment rails:");
      for (const a of decoded.accepts ?? []) {
        const rawAmt = Number(a.amount ?? a.maxAmountRequired ?? 0);
        const asset = String(a.asset ?? "").toLowerCase();
        const symbol = asset === "0x5fc5360d0400a0fd4f2af552add042d716f1d168" ? "USDG" : "USDC";
        const usd = rawAmt ? `$${(rawAmt / 1_000_000).toFixed(4)} ${symbol}` : "unknown";
        console.log(`  - ${a.network} | ${usd} (${a.amount ?? a.maxAmountRequired} atomic) | asset ${a.asset} -> ${a.payTo}`);
      }
    } catch {
      console.log("Raw PAYMENT-REQUIRED header length:", prHeader.length);
    }
  } else {
    console.log("Body:", (await res.text()).slice(0, 800));
  }
  console.log("\nTo execute this paid call, set SOLANA_KEYPAIR_B58 or BASE_PRIVATE_KEY and run: npm start");
}

async function main() {
  const url = buildTargetUrl();
  if (process.argv.includes("--dry-run")) {
    await runDryRun(url);
    return;
  }

  const solanaKey = process.env.SOLANA_KEYPAIR_B58;
  const baseKey = process.env.BASE_PRIVATE_KEY as `0x${string}` | undefined;
  if (!solanaKey && !baseKey) {
    throw new Error(
      "Set SOLANA_KEYPAIR_B58 and/or BASE_PRIVATE_KEY for paid calls, or run 'npm run dry-run' to inspect the live 402 challenge for free."
    );
  }

  // Dedicated low-balance burner wallets recommended. Either rail pays for any supported chain query.
  const schemes = [];
  if (solanaKey) {
    const signerSolana = await createKeyPairSignerFromBytes(base58Decode(solanaKey));
    schemes.push({ network: "solana:*" as const, client: new ExactSvmScheme(signerSolana) });
  }
  if (baseKey) {
    schemes.push({ network: "eip155:8453" as const, client: new ExactEvmScheme(privateKeyToAccount(baseKey)) });
  }

  // Guarded fetch: refuses to sign unless the 402 quote equals the published route price and matches the rail allowlist.
  const fetchWithPayment = wrapFetchWithPaymentFromConfig(createGuardedFetch(url), { schemes });
  console.log("Calling (paid):", url);
  const res = await fetchWithPayment(url);
  console.log("HTTP", res.status, await res.json());

  const receipt = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
  if (receipt) console.log("settlement:", decodePaymentResponseHeader(receipt));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
