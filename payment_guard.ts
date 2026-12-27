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
    const res = await fetch(input, { ...init, redirect: "manual" });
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
