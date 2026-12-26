// Market Regime Signals — pay-per-call x402 v2 starter
// Verified against @x402/fetch, @x402/svm, @x402/evm 2.35.0 (npm latest, Dec 25, 2026).
// Run: npm i && npx tsx starter.ts
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactSvmScheme } from "@x402/svm";
import { ExactEvmScheme } from "@x402/evm";
import { createKeyPairSignerFromBytes } from "@solana/kit";
import { privateKeyToAccount } from "viem/accounts";

// Keys come from environment variables only. Never paste a private key into shared code.
// SOLANA_KEYPAIR_B58: base58-encoded 64-byte Solana keypair (the format Phantom/Solflare export).
// BASE_PRIVATE_KEY:  0x-prefixed EVM private key holding USDC on Base.
const b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const ch of s) {
    const i = b58.indexOf(ch);
    if (i < 0) throw new Error("invalid base58 character");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) { bytes.unshift(Number(n % 256n)); n /= 256n; }
  for (const ch of s) { if (ch === "1") bytes.unshift(0); else break; }
  return Uint8Array.from(bytes);
}

async function main() {
  const solanaKey = process.env.SOLANA_KEYPAIR_B58;
  const baseKey = process.env.BASE_PRIVATE_KEY as `0x${string}` | undefined;
  if (!solanaKey && !baseKey) throw new Error("Set SOLANA_KEYPAIR_B58 and/or BASE_PRIVATE_KEY");

  const schemes = [];
  if (solanaKey) {
    const signerSolana = await createKeyPairSignerFromBytes(base58Decode(solanaKey));
    schemes.push({ network: "solana:*" as const, client: new ExactSvmScheme(signerSolana) });
  }
  if (baseKey) {
    schemes.push({ network: "eip155:8453" as const, client: new ExactEvmScheme(privateKeyToAccount(baseKey)) });
  }

  const fetchWithPayment = wrapFetchWithPaymentFromConfig(fetch, { schemes });

  // Example: one-call trade preflight ($0.03 USDC). Replace the address with the token you want checked.
  const url =
    "https://regime-signals.apps.grok.bot/v1/trade/preflight?chain=solana&address=So11111111111111111111111111111111111111112&amount_usd=25";
  const res = await fetchWithPayment(url);
  console.log(res.status, await res.json());

  const receipt = res.headers.get("PAYMENT-RESPONSE") ?? res.headers.get("X-PAYMENT-RESPONSE");
  if (receipt) console.log("settlement:", decodePaymentResponseHeader(receipt));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
