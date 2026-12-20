import { describe, it, expect } from "vitest";
import { passwordStrength, isEmail } from "../app/auth/passwordStrength";
import { normalizeUsername, usernameProblem } from "../app/auth/identifier";
import { isServiceRoleBearer } from "../../supabase/functions/_shared/requireServiceRole";
import { resolveCallerId, HttpError } from "../../supabase/functions/_shared/client";
import { settleWithProvider } from "../../supabase/functions/_shared/withdrawalSettle";

describe("password strength meter", () => {
  it("short passwords are always 'Too short', whatever they contain", () => { expect(passwordStrength("Aa1!").score).toBe(0); expect(passwordStrength("").label).toBe(""); });
  it("common or repeated passwords stay weak", () => { expect(passwordStrength("password").score).toBe(1); expect(passwordStrength("aaaaaaaaaaaa").score).toBe(1); });
  it("length and variety raise the score", () => { expect(passwordStrength("correct horse battery").score).toBeGreaterThan(1); expect(passwordStrength("Tr0ub4dor&3-horse").score).toBe(4); });
  it("email check", () => { expect(isEmail("a@b.co")).toBe(true); expect(isEmail(" a@b.co ")).toBe(true); expect(isEmail("a@b")).toBe(false); expect(isEmail("a b@c.de")).toBe(false); });
});

const g = globalThis as unknown as { fetch: typeof fetch };
describe("unauthenticated function requests are rejected by the shared caller guard", () => {
  it("returns 401 when Supabase Auth has no user for a missing or invalid bearer token", async () => {
    for (const result of [
      { data: { user: null }, error: null },
      { data: { user: null }, error: new Error("Invalid JWT") },
    ]) {
      await expect(resolveCallerId({ getUser: async () => result })).rejects.toMatchObject({ status: 401, message: "Not authenticated." });
    }
  });
  it("returns the authenticated user id only after Supabase Auth validates the token", async () => {
    await expect(resolveCallerId({ getUser: async () => ({ data: { user: { id: "verified-user" } }, error: null }) })).resolves.toBe("verified-user");
  });
});

describe("service-role bearer guard — internal functions are not callable with the public anon key", () => {
  const req = (auth?: string) => new Request("https://x/f", { headers: auth ? { Authorization: auth } : {} });
  it("accepts only the configured service-role bearer", () => {
    expect(isServiceRoleBearer(req("Bearer srv-key"), "srv-key")).toBe(true);
    expect(isServiceRoleBearer(req(), "srv-key")).toBe(false);
    expect(isServiceRoleBearer(req("Bearer anon-key"), "srv-key")).toBe(false);
    expect(isServiceRoleBearer(req("Bearer srv-key2"), "srv-key")).toBe(false);
    expect(isServiceRoleBearer(req("srv-key"), "srv-key")).toBe(false);
  });
  it("fails closed when the service-role key is not configured", () => {
    expect(isServiceRoleBearer(req("Bearer "), undefined)).toBe(false);
    expect(isServiceRoleBearer(req(), undefined)).toBe(false);
  });
});

/** Fake supabase client that records what settling a withdrawal does to the ledger and the row. */
function fakeDb() {
  const rpcs: string[] = []; const updates: Record<string, unknown>[] = []; const inserts: string[] = [];
  const chain = (t: string, op: string, v: unknown) => { if (op === "update") updates.push(v as Record<string, unknown>); if (op === "insert") inserts.push(t); const c: Record<string, unknown> = {}; c.eq = () => c; c.then = (r: (x: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r); return c; };
  return { rpcs, updates, inserts, rpc: async (n: string) => { rpcs.push(n); return { data: null, error: null }; }, from: (t: string) => ({ update: (v: unknown) => chain(t, "update", v), insert: (v: unknown) => chain(t, "insert", v) }) };
}
const W = { id: "11111111-2222-3333-4444-555555555555", user_id: "u1", amount_minor: 500000, currency: "NGN", status: "processing" as const };
const CFG = { secretKey: "sk_test_x", baseUrl: "https://api.paystack.co" } as never;
const providerSays = (status: string, amount = 500000, http = 200) => { g.fetch = (async () => new Response(JSON.stringify({ status: http < 400, data: { status, amount, currency: "NGN" }, message: "m" }), { status: http })) as typeof fetch; };

describe("settleWithProvider — only a provider-confirmed result moves money", () => {
  it("success: posts the ledger once and reports completed", async () => { providerSays("success"); const db = fakeDb(); expect(await settleWithProvider(db, CFG, W)).toBe("completed"); expect(db.rpcs).toEqual(["ledger_post_batch"]); expect(db.updates.some((u) => u.status === "completed")).toBe(true); });
  it("failed / abandoned / blocked: releases the hold and reports failed", async () => { for (const st of ["failed", "abandoned", "blocked", "rejected"]) { providerSays(st); const db = fakeDb(); expect(await settleWithProvider(db, CFG, W)).toBe("failed"); expect(db.rpcs).toEqual(["ledger_post_batch"]); } });
  it("reversed: reports reversed", async () => { providerSays("reversed"); expect(await settleWithProvider(fakeDb(), CFG, W)).toBe("reversed"); });
  it("pending or awaiting OTP approval: nothing changes", async () => { for (const st of ["pending", "otp", "received", "processing"]) { providerSays(st); const db = fakeDb(); expect(await settleWithProvider(db, CFG, W)).toBe("pending"); expect(db.rpcs).toHaveLength(0); expect(db.updates).toHaveLength(0); } });
  it("a different amount from the provider is not trusted", async () => { providerSays("success", 100); const db = fakeDb(); expect(await settleWithProvider(db, CFG, W)).toBe("pending"); expect(db.rpcs).toHaveLength(0); });
  it("provider unreachable or unknown transfer: stays pending, funds untouched", async () => { providerSays("x", 0, 500); const a = fakeDb(); expect(await settleWithProvider(a, CFG, W)).toBe("pending"); expect(a.rpcs).toHaveLength(0); providerSays("x", 0, 404); expect(await settleWithProvider(fakeDb(), CFG, W)).toBe("pending"); });
  it("an already-completed withdrawal is never applied twice", async () => { providerSays("success"); const db = fakeDb(); expect(await settleWithProvider(db, CFG, { ...W, status: "completed" as never })).toBe("completed"); expect(db.rpcs).toHaveLength(0); });
});

describe("email registration usernames", () => {
  it("normalizes a Nigerian phone-shaped username to E.164 without treating it as contact verification", () => {
    expect(normalizeUsername("0803 123 4567")).toBe("+2348031234567");
    expect(usernameProblem("0803 123 4567")).toBe(null);
  });
  it("accepts international phone-style handles and ordinary usernames", () => {
    expect(normalizeUsername("+447700900123")).toBe("+447700900123");
    expect(usernameProblem("+447700900123")).toBe(null);
    expect(usernameProblem("zuma_store")).toBe(null);
  });
  it("still rejects malformed and reserved usernames", () => {
    expect(usernameProblem("12")).toBeTruthy();
    expect(usernameProblem("admin")).toBeTruthy();
    expect(usernameProblem("bad handle")).toBeTruthy();
  });
});
