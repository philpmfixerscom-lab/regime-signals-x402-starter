import { closeSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Client-side payment guard for the Market Regime Signals x402 starter (service v1.9.1).
// Before anything is signed, every payment option in the HTTP 402 quote must:
//   - use scheme "exact";
//   - use one of the 3 canonical rails (exact network, asset and payTo);
//   - quote an amount that EQUALS the published price of the route being called.
// Redirects are not followed, and a request carrying a payment header is sent only
// after the unpaid 402 quote for the same route and method passed these checks.

export const BASE_URL = "https://regime-signals.apps.grok.bot";

// Published price per paid route, in atomic units (6 decimals). Service v1.9.1: 14 paid routes.
export const ROUTE_PRICE_ATOMIC: Readonly<Record<string, bigint>> = Object.freeze({
  "/v1/trade/preflight": 30000n, // $0.03
  "/v1/regime/bundle": 15000n, // $0.015
  "/v1/microstructure/book": 15000n, // $0.015
  "/v1/regime/equities": 10000n, // $0.01
  "/v1/regime/crypto": 10000n, // $0.01
  "/v1/regime/robinhood-chain": 10000n, // $0.01
  "/v1/safety/token": 10000n, // $0.01
  "/v1/perps/funding": 10000n, // $0.01
  "/v1/prediction/markets": 10000n, // $0.01
  "/v1/dex/quote": 10000n, // $0.01
  "/v1/flow/whale": 10000n, // $0.01
  "/v1/risk/position-size": 10000n, // $0.01
  "/v1/risk/circuit-breaker": 10000n, // $0.01 (GET or POST)
  "/v1/dossier/pre-trade": 100000n, // $0.10
});

type Rail = { asset: string; payTo: string; caseInsensitive: boolean };

export const CANONICAL_RAILS: Readonly<Record<string, Rail>> = Object.freeze({
  "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp": {
    asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC on Solana
    payTo: "HoeGxafPSPZzruQnzgCzDXpVRs3k41j4FEdJpqY5XBmc",
    caseInsensitive: false,
  },
  "eip155:8453": {
    asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // USDC on Base
    payTo: "0x711ac3a406267729ce9d901cc94e2b86036f246c",
    caseInsensitive: true,
  },
  "eip155:4663": {
    asset: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", // USDG on Robinhood Chain
    payTo: "0x711ac3a406267729ce9d901cc94e2b86036f246c",
    caseInsensitive: true,
  },
});

export type Accept = {
  scheme?: string;
  network?: string;
  asset?: string;
  amount?: string;
  maxAmountRequired?: string;
  payTo?: string;
  extra?: { name?: string; version?: string; feePayer?: string };
};

export type Challenge = {
  x402Version?: number;
  resource?: string | { url?: string };
  accepts?: Accept[];
};

function same(actual: unknown, expected: string, caseInsensitive: boolean): boolean {
  if (typeof actual !== "string") return false;
  return caseInsensitive ? actual.toLowerCase() === expected.toLowerCase() : actual === expected;
}

function atomic(raw: unknown): bigint {
  const s = String(raw ?? "").trim();
  if (!/^[0-9]+$/.test(s)) throw new Error("invalid non-integer atomic payment amount: " + s);
  return BigInt(s);
}

export function routePrice(pathname: string): bigint {
  const price = ROUTE_PRICE_ATOMIC[pathname];
  if (price === undefined) throw new Error("refusing unrecognized paid route: " + pathname);
  return price;
}

export function assertAllowedUrl(rawUrl: string): URL {
  const u = new URL(rawUrl);
  if (u.origin !== BASE_URL) throw new Error("refusing request to unexpected origin: " + u.origin);
  routePrice(u.pathname);
  return u;
}

export function assertSafeChallenge(pathname: string, challenge: Challenge | null): void {
  const price = routePrice(pathname);
  const resource = typeof challenge?.resource === "string" ? challenge.resource : challenge?.resource?.url;
  if (resource !== undefined) {
    const r = new URL(resource);
    if (r.origin !== BASE_URL || r.pathname !== pathname) {
      throw new Error("HTTP 402 challenge is for a different resource: " + resource);
    }
  }
  const accepts = challenge?.accepts;
  if (!Array.isArray(accepts) || accepts.length === 0) {
    throw new Error("HTTP 402 challenge missing accepts array, refusing to sign");
  }
  for (const a of accepts) {
    if (a.scheme !== "exact") throw new Error("unexpected payment scheme: " + String(a.scheme));
    const rail = a.network ? CANONICAL_RAILS[a.network] : undefined;
    if (!rail) throw new Error("unexpected payment network: " + String(a.network));
    if (!same(a.payTo, rail.payTo, rail.caseInsensitive)) {
      throw new Error("payTo mismatch on " + a.network + ": got " + String(a.payTo));
    }
    if (!same(a.asset, rail.asset, rail.caseInsensitive)) {
      throw new Error("asset mismatch on " + a.network + ": got " + String(a.asset));
    }
    const amount = atomic(a.amount ?? a.maxAmountRequired);
    if (amount !== price) {
      throw new Error(
        "quote is not the exact published price for " + pathname + " on " + a.network + ": quoted " + amount + ", expected " + price,
      );
    }
    if (a.maxAmountRequired !== undefined && atomic(a.maxAmountRequired) !== amount) {
      throw new Error("amount and maxAmountRequired disagree on " + a.network);
    }
  }
}

export function decodeChallenge(header: string | null, body: unknown): Challenge | null {
  if (header) {
    try {
      return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Challenge;
    } catch {
      /* fall through to body */
    }
  }
  return body && typeof body === "object" ? (body as Challenge) : null;
}

function hasPaymentHeader(input: RequestInfo | URL, init?: RequestInit): boolean {
  const source = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  if (!source) return false;
  const headers = new Headers(source);
  return headers.has("PAYMENT-SIGNATURE") || headers.has("X-PAYMENT");
}

// ---- Spend caps -------------------------------------------------------------
// After a 402 quote passes the checks above and before a payment is sent, the
// route price is reserved against two caps:
//   X402_MAX_SESSION_USD  default 0.25  (this process)
//   X402_MAX_DAILY_USD    default 1.00  (per UTC day, persisted in .x402-spend.json)
// The reservation is released only when the response clearly shows no settlement:
// a non-2xx status without a PAYMENT-RESPONSE header. It is kept on 2xx, on any
// response carrying PAYMENT-RESPONSE, and on network errors or timeouts.
// A missing spend file counts as 0. An unreadable or corrupt file, or an invalid
// cap, refuses payment (fail closed).

export const SPEND_FILE = ".x402-spend.json";
const DEFAULT_SESSION_USD = "0.25";
const DEFAULT_DAILY_USD = "1.00";

let sessionSpentAtomic = 0n;

// Parse a USD decimal string (max 6 decimals) into atomic units. Rejects anything else.
export function usdToAtomic(raw: string, label = "amount"): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(raw.trim());
  if (!m) {
    throw new Error("invalid " + label + ": " + JSON.stringify(raw) + " (expected a non-negative USD amount with up to 6 decimals)");
  }
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export function atomicToUsd(a: bigint): string {
  const whole = a / 1_000_000n;
  let frac = (a % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  while (frac.length < 2) frac += "0";
  return whole.toString() + "." + frac;
}

function capAtomic(envName: string, fallback: string): bigint {
  const raw = process.env[envName];
  try {
    return usdToAtomic(raw === undefined || raw.trim() === "" ? fallback : raw, envName);
  } catch (e) {
    throw new Error("refusing payment: " + (e as Error).message);
  }
}

export function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function spendPath(): string {
  return resolve(process.cwd(), SPEND_FILE);
}

// Today's persisted daily total in atomic units. Missing file = 0. Unreadable or malformed throws.
export function readDailySpent(today = utcDay()): bigint {
  let text: string;
  try {
    text = readFileSync(spendPath(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return 0n;
    throw new Error("refusing payment: cannot read " + SPEND_FILE + ": " + (e as Error).message);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("refusing payment: " + SPEND_FILE + " is corrupt (invalid JSON)");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("refusing payment: " + SPEND_FILE + " is corrupt (not an object)");
  }
  const d = data as { utc_day?: unknown; spent_atomic?: unknown };
  if (
    typeof d.utc_day !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(d.utc_day) ||
    typeof d.spent_atomic !== "string" ||
    !/^\d+$/.test(d.spent_atomic)
  ) {
    throw new Error("refusing payment: " + SPEND_FILE + " is corrupt (expected utc_day YYYY-MM-DD and spent_atomic digit string)");
  }
  if (d.utc_day > today) throw new Error("refusing payment: " + SPEND_FILE + " is dated in the future (" + d.utc_day + ")");
  return d.utc_day === today ? BigInt(d.spent_atomic) : 0n;
}

function writeDailySpent(today: string, spent: bigint): void {
  const path = spendPath();
  const tmp = path + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify({ utc_day: today, spent_atomic: spent.toString() }) + "\n");
  renameSync(tmp, path);
}

// Cross-process lock so concurrent processes cannot both pass the daily cap.
function withFileLock<T>(fn: () => T): T {
  const lock = spendPath() + ".lock";
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      closeSync(openSync(lock, "wx"));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") {
        throw new Error("refusing payment: cannot lock " + SPEND_FILE + ": " + (e as Error).message);
      }
      try {
        if (Date.now() - statSync(lock).mtimeMs > 30_000) {
          unlinkSync(lock); // stale lock left by a crashed process
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > deadline) throw new Error("refusing payment: timed out waiting for the " + SPEND_FILE + " lock");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return fn();
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      /* already gone */
    }
  }
}

export type SpendTotals = {
  sessionAtomic: bigint;
  dailyAtomic: bigint;
  sessionCapAtomic: bigint;
  dailyCapAtomic: bigint;
  utcDay: string;
};

export function spendTotals(): SpendTotals {
  const today = utcDay();
  return {
    sessionAtomic: sessionSpentAtomic,
    dailyAtomic: readDailySpent(today),
    sessionCapAtomic: capAtomic("X402_MAX_SESSION_USD", DEFAULT_SESSION_USD),
    dailyCapAtomic: capAtomic("X402_MAX_DAILY_USD", DEFAULT_DAILY_USD),
    utcDay: today,
  };
}

function printTotals(note: string): void {
  try {
    const t = spendTotals();
    console.log(
      "x402 spend " + note + ": session $" + atomicToUsd(t.sessionAtomic) + " / $" + atomicToUsd(t.sessionCapAtomic) +
        ", daily $" + atomicToUsd(t.dailyAtomic) + " / $" + atomicToUsd(t.dailyCapAtomic) + " (UTC " + t.utcDay + ")",
    );
  } catch (e) {
    console.log("x402 spend " + note + ": totals unavailable - " + (e as Error).message);
  }
}

// Reserve amount against both caps before a payment is sent. Throws if either cap would be exceeded.
export function reserveSpend(amount: bigint): void {
  const sessionCap = capAtomic("X402_MAX_SESSION_USD", DEFAULT_SESSION_USD);
  const dailyCap = capAtomic("X402_MAX_DAILY_USD", DEFAULT_DAILY_USD);
  const today = utcDay();
  if (sessionSpentAtomic + amount > sessionCap) {
    throw new Error(
      "refusing payment: session spend cap exceeded (spent $" + atomicToUsd(sessionSpentAtomic) + " + $" + atomicToUsd(amount) +
        " > X402_MAX_SESSION_USD $" + atomicToUsd(sessionCap) + ")",
    );
  }
  withFileLock(() => {
    const daily = readDailySpent(today);
    if (daily + amount > dailyCap) {
      throw new Error(
        "refusing payment: daily spend cap exceeded (spent $" + atomicToUsd(daily) + " + $" + atomicToUsd(amount) +
          " > X402_MAX_DAILY_USD $" + atomicToUsd(dailyCap) + " for UTC " + today + ")",
      );
    }
    writeDailySpent(today, daily + amount);
    sessionSpentAtomic += amount;
  });
}

// Release a reservation only after a response that clearly shows no settlement.
function releaseSpend(amount: bigint, reservedDay: string): void {
  withFileLock(() => {
    const today = utcDay();
    // If the UTC day rolled over since the reservation, the new day's file does not include it.
    if (today === reservedDay) {
      const current = readDailySpent(today);
      writeDailySpent(today, current > amount ? current - amount : 0n);
    }
    sessionSpentAtomic = sessionSpentAtomic > amount ? sessionSpentAtomic - amount : 0n;
  });
}

function hasSettlementHeader(res: Response): boolean {
  return res.headers.has("PAYMENT-RESPONSE") || res.headers.has("X-PAYMENT-RESPONSE");
}

// fetch wrapper for paid calls. Pass it to wrapFetchWithPaymentFromConfig instead of fetch.
export function createGuardedFetch(targetUrl: string, method = "GET"): typeof fetch {
  const expected = assertAllowedUrl(targetUrl);
  const expectedMethod = method.toUpperCase();
  let approvedQuote = false;
  const guarded = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const u = assertAllowedUrl(raw);
    if (u.pathname !== expected.pathname) throw new Error("refusing route change to: " + u.pathname);
    const m = String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (m !== expectedMethod) throw new Error("refusing unexpected HTTP method " + m);
    const paying = hasPaymentHeader(input, init);
    if (paying && !approvedQuote) throw new Error("refusing to send a payment before a 402 quote passed the guard");
    let reserved = 0n;
    let reservedDay = "";
    if (paying) {
      // The approved quote equals the published route price on every rail.
      reserved = routePrice(u.pathname);
      reservedDay = utcDay();
      try {
        reserveSpend(reserved);
      } catch (e) {
        printTotals("refused");
        throw e;
      }
    }
    let res: Response;
    try {
      res = await fetch(input, { ...init, redirect: "manual" });
    } catch (e) {
      // Network error or timeout: the payment may have settled, so keep the reservation.
      if (paying) printTotals("kept after network error");
      throw e;
    }
    if (paying) {
      const ok2xx = res.status >= 200 && res.status < 300;
      if (!ok2xx && !hasSettlementHeader(res)) {
        releaseSpend(reserved, reservedDay);
        printTotals("released, no settlement (HTTP " + res.status + ")");
      } else {
        printTotals("kept (HTTP " + res.status + ")");
      }
    }
    if (res.status >= 300 && res.status < 400) throw new Error("refusing HTTP redirect " + res.status);
    if (res.status === 402 && !paying) {
      let body: unknown = null;
      try {
        body = await res.clone().json();
      } catch {
        body = null;
      }
      assertSafeChallenge(u.pathname, decodeChallenge(res.headers.get("PAYMENT-REQUIRED"), body));
      approvedQuote = true;
    }
    return res;
  };
  return guarded as typeof fetch;
}
