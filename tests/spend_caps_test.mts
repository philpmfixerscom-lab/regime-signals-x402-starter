// Spend-cap tests for payment_guard.ts. Uses a mocked fetch only: no network, no payments, no keys.
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const guardUrl = pathToFileURL(join(process.cwd(), "payment_guard.ts")).href;
const BASE_URL = "https://regime-signals.apps.grok.bot";
let pass = 0, fail = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log("PASS:", label); } else { fail++; console.log("FAIL:", label, detail); }
}

type Mode = "ok" | "fail-no-receipt" | "fail-receipt" | "ok-no-receipt" | "network" | "redirect";
let mode: Mode = "ok";
let paidSent = 0;
const realFetch = globalThis.fetch;
function challenge(amount: string) {
  const accepts = [
    { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount, payTo: "HoeGxafPSPZzruQnzgCzDXpVRs3k41j4FEdJpqY5XBmc" },
    { scheme: "exact", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", amount, payTo: "0x711ac3a406267729ce9d901cc94e2b86036f246c" },
    { scheme: "exact", network: "eip155:4663", asset: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", amount, payTo: "0x711ac3a406267729ce9d901cc94e2b86036f246c" },
  ];
  return Buffer.from(JSON.stringify({ x402Version: 2, accepts })).toString("base64");
}
const PRICES: Record<string, string> = { "/v1/dossier/pre-trade": "100000", "/v1/trade/preflight": "30000", "/v1/risk/position-size": "10000" };
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const path = new URL(raw).pathname;
  const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const paying = h.has("PAYMENT-SIGNATURE") || h.has("X-PAYMENT");
  if (!paying) return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": challenge(PRICES[path]) } });
  paidSent++;
  if (mode === "network") throw new TypeError("fetch failed (simulated timeout)");
  if (mode === "fail-no-receipt") return new Response("{}", { status: 500 });
  if (mode === "fail-receipt") return new Response("{}", { status: 500, headers: { "PAYMENT-RESPONSE": "e30=" } });
  if (mode === "redirect") return new Response("", { status: 302, headers: { location: "https://example.com/" } });
  return new Response("{}", { status: 200, headers: mode === "ok-no-receipt" ? {} : { "PAYMENT-RESPONSE": "e30=" } });
}) as typeof fetch;

let modCount = 0;
async function freshGuard() {
  // New module instance = new process session.
  return await import(guardUrl + "?n=" + modCount++);
}
function newDir() {
  const d = mkdtempSync(join(tmpdir(), "x402-spend-"));
  process.chdir(d);
  return d;
}
const daily = () => (existsSync(".x402-spend.json") ? JSON.parse(readFileSync(".x402-spend.json", "utf8")) : null);

async function paidCall(g: typeof fetch, path: string) {
  const url = BASE_URL + path;
  await g(url); // unpaid 402 quote, must pass the guard
  return g(url, { headers: { "PAYMENT-SIGNATURE": "mock" } });
}
// Like expectThrow, but the payment request is expected to be sent (failure happens after sending).
async function expectSentThrow(label: string, fn: () => Promise<unknown>, re: RegExp) {
  const before = paidSent;
  try { await fn(); check(label, false, "no error"); }
  catch (e) { check(label, re.test((e as Error).message) && paidSent === before + 1, (e as Error).message); }
}
async function expectThrow(label: string, fn: () => Promise<unknown>, re: RegExp) {
  const before = paidSent;
  try { await fn(); check(label, false, "no error"); }
  catch (e) { check(label, re.test((e as Error).message) && paidSent === before, (e as Error).message + " paidSentDelta=" + (paidSent - before)); }
}

delete process.env.X402_MAX_SESSION_USD;
delete process.env.X402_MAX_DAILY_USD;
const dirs: string[] = [];

// 1. Default session cap $0.25: two $0.10 dossiers ok, third refused before sending.
dirs.push(newDir());
{
  const G = await freshGuard();
  mode = "ok";
  const g = G.createGuardedFetch(BASE_URL + "/v1/dossier/pre-trade");
  await paidCall(g, "/v1/dossier/pre-trade");
  await paidCall(g, "/v1/dossier/pre-trade");
  check("two $0.10 calls reserved: daily 200000", daily()?.spent_atomic === "200000", JSON.stringify(daily()));
  await expectThrow("third $0.10 call refused by session cap", () => paidCall(g, "/v1/dossier/pre-trade"), /session spend cap exceeded/);
  check("daily unchanged after session refusal", daily()?.spent_atomic === "200000");
  const t = G.spendTotals();
  check("session total 200000", t.sessionAtomic === 200000n);
}

// 2. Session cap override via env.
dirs.push(newDir());
{
  process.env.X402_MAX_SESSION_USD = "0.03";
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/trade/preflight");
  await paidCall(g, "/v1/trade/preflight");
  await expectThrow("X402_MAX_SESSION_USD=0.03 refuses second $0.03", () => paidCall(g, "/v1/trade/preflight"), /session spend cap/);
  delete process.env.X402_MAX_SESSION_USD;
}

// 3. Release only on non-2xx without PAYMENT-RESPONSE.
dirs.push(newDir());
{
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/dossier/pre-trade");
  mode = "fail-no-receipt";
  await paidCall(g, "/v1/dossier/pre-trade");
  check("500 without PAYMENT-RESPONSE releases", daily()?.spent_atomic === "0" && G.spendTotals().sessionAtomic === 0n, JSON.stringify(daily()));
  mode = "fail-receipt";
  await paidCall(g, "/v1/dossier/pre-trade");
  check("500 with PAYMENT-RESPONSE keeps", daily()?.spent_atomic === "100000", JSON.stringify(daily()));
  mode = "ok-no-receipt";
  await paidCall(g, "/v1/dossier/pre-trade");
  check("200 keeps even without PAYMENT-RESPONSE", daily()?.spent_atomic === "200000", JSON.stringify(daily()));
  mode = "ok";
}

// 3b. Network errors and timeouts keep the reservation.
dirs.push(newDir());
{
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/dossier/pre-trade");
  mode = "network";
  await expectSentThrow("network error propagates", () => paidCall(g, "/v1/dossier/pre-trade"), /simulated timeout/);
  check("network error keeps reservation", daily()?.spent_atomic === "100000" && G.spendTotals().sessionAtomic === 100000n, JSON.stringify(daily()));
  mode = "redirect";
  await expectSentThrow("redirect after payment refused", () => paidCall(g, "/v1/dossier/pre-trade"), /refusing HTTP redirect 302/);
  check("302 without PAYMENT-RESPONSE releases", daily()?.spent_atomic === "100000", JSON.stringify(daily()));
  mode = "ok";
}

// 4. Daily cap persists across processes (fresh module instances), default $1.00.
dirs.push(newDir());
{
  process.env.X402_MAX_SESSION_USD = "10";
  mode = "ok";
  for (let i = 0; i < 10; i++) {
    const G = await freshGuard();
    const g = G.createGuardedFetch(BASE_URL + "/v1/dossier/pre-trade");
    await paidCall(g, "/v1/dossier/pre-trade");
  }
  check("10 x $0.10 across sessions = daily 1000000", daily()?.spent_atomic === "1000000", JSON.stringify(daily()));
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/risk/position-size");
  await expectThrow("11th call refused by daily cap in new session", () => paidCall(g, "/v1/risk/position-size"), /daily spend cap exceeded/);
  delete process.env.X402_MAX_SESSION_USD;
}

// 5. Previous UTC day resets; corrupt file fails closed.
dirs.push(newDir());
{
  process.env.X402_MAX_SESSION_USD = "10";
  writeFileSync(".x402-spend.json", JSON.stringify({ utc_day: "2000-01-01", spent_atomic: "1000000" }));
  mode = "ok";
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/dossier/pre-trade");
  await paidCall(g, "/v1/dossier/pre-trade");
  check("old UTC day resets daily total", daily()?.spent_atomic === "100000" && daily()?.utc_day === G.utcDay(), JSON.stringify(daily()));
  delete process.env.X402_MAX_SESSION_USD;
}
for (const [label, content] of [["invalid JSON", "{not json"], ["wrong shape", JSON.stringify({ spent: 5 })], ["negative", JSON.stringify({ utc_day: "2000-01-01", spent_atomic: "-5" })], ["number type", JSON.stringify({ utc_day: "2000-01-01", spent_atomic: 5 })], ["empty", ""]] as const) {
  dirs.push(newDir());
  writeFileSync(".x402-spend.json", content);
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/risk/position-size");
  await expectThrow("corrupt spend file (" + label + ") fails closed", () => paidCall(g, "/v1/risk/position-size"), /corrupt/);
  check("corrupt file (" + label + ") left untouched", readFileSync(".x402-spend.json", "utf8") === content);
}
dirs.push(newDir());
{
  process.env.X402_MAX_DAILY_USD = "abc";
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/risk/position-size");
  await expectThrow("invalid X402_MAX_DAILY_USD fails closed", () => paidCall(g, "/v1/risk/position-size"), /invalid X402_MAX_DAILY_USD/);
  delete process.env.X402_MAX_DAILY_USD;
}

// 6. Payment before an approved quote is still refused and reserves nothing.
dirs.push(newDir());
{
  const G = await freshGuard();
  const g = G.createGuardedFetch(BASE_URL + "/v1/risk/position-size");
  await expectThrow("payment header before approved quote refused", () => g(BASE_URL + "/v1/risk/position-size", { headers: { "PAYMENT-SIGNATURE": "mock" } }), /before a 402 quote/);
  check("no spend file created by refused pre-quote payment", !existsSync(".x402-spend.json"));
}

// 7. Concurrent reservations cannot exceed the daily cap.
dirs.push(newDir());
{
  process.env.X402_MAX_SESSION_USD = "10";
  process.env.X402_MAX_DAILY_USD = "0.25";
  mode = "ok";
  const calls: Promise<unknown>[] = [];
  for (let i = 0; i < 5; i++) {
    const G = await freshGuard();
    const g = G.createGuardedFetch(BASE_URL + "/v1/dossier/pre-trade");
    calls.push(paidCall(g, "/v1/dossier/pre-trade").catch((e) => e));
  }
  await Promise.all(calls);
  check("concurrent calls stop at daily cap 0.25 (200000)", daily()?.spent_atomic === "200000", JSON.stringify(daily()));
  delete process.env.X402_MAX_SESSION_USD;
  delete process.env.X402_MAX_DAILY_USD;
}

globalThis.fetch = realFetch;
process.chdir(tmpdir());
for (const d of dirs) rmSync(d, { recursive: true, force: true });
console.log("SPEND RESULT", fail === 0 ? "PASS" : "FAIL", "passed", pass, "failed", fail);
process.exit(fail === 0 ? 0 : 1);
