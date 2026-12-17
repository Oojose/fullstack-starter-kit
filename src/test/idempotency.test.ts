import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseIdempotencyKey, sha256Hex, decide, STALE_AFTER_MS, type SavedRequest } from "../../supabase/functions/_shared/idempotencyRules";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const T = Date.parse("2026-11-04T12:00:00Z");
const saved = (o: Partial<SavedRequest> = {}): SavedRequest => ({ requestHash: "h", state: "done", status: 200, updatedAt: new Date(T - 1000).toISOString(), ...o });

describe("idempotency key", () => {
  it("accepts a UUID and URL-safe tokens of 16 to 80 characters; ignores anything else", () => {
    expect(parseIdempotencyKey("3f2b8a3e-1c4d-4e5f-9a6b-7c8d9e0f1a2b")).not.toBeNull();
    expect(parseIdempotencyKey(" abcdefgh12345678 ")).toBe("abcdefgh12345678");
    for (const bad of [null, "", "short", "has space in it 123456", "x".repeat(81), "semi;colon;1234567890", "emoji-🙂-1234567890"]) expect(parseIdempotencyKey(bad)).toBeNull();
  });
  it("hashes a body to a stable 64-character fingerprint", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(await sha256Hex('{"a":1}')).not.toBe(await sha256Hex('{"a":2}'));
  });
});

describe("what to do with a key we have seen", () => {
  it("replays a finished request and never runs it again", () => expect(decide(saved(), "h", T)).toBe("replay"));
  it("refuses the same key with a different request", () => expect(decide(saved(), "other", T)).toBe("mismatch"));
  it("says busy while the first attempt is still recent, and takes over once it is long dead", () => {
    expect(decide(saved({ state: "in_progress", status: null }), "h", T)).toBe("busy");
    expect(decide(saved({ state: "in_progress", status: null, updatedAt: new Date(T - STALE_AFTER_MS - 1).toISOString() }), "h", T)).toBe("takeover");
  });
  it("checks the body before anything else, even for a request still running", () => expect(decide(saved({ state: "in_progress", status: null }), "other", T)).toBe("mismatch"));
});

describe("wiring", () => {
  it("the money- and record-creating endpoints are wrapped", () => {
    for (const fn of ["deposit-funds", "create-deal", "create-sourcing-request"]) {
      const src = read(`../../supabase/functions/${fn}/index.ts`);
      expect(src).toContain(`Deno.serve(idempotent("${fn}", async (req) => {`);
      expect(src.trimEnd().endsWith("}));")).toBe(true);
    }
    const createOrder = read("../../supabase/functions/create-order/index.ts");
    expect(createOrder).toContain("Idempotency-Key");
    expect(createOrder).toContain("requestHash");
    expect(createOrder).toContain('db.from("idempotency_keys")');
    const retiredTopup = read("../../supabase/functions/initiate-topup/index.ts");
    expect(retiredTopup).toContain("PAYSTACK_RETIRED");
    expect(retiredTopup).toContain("}, 410)");

  });
  it("legacy top-up creation is retired instead of wrapped as a new money operation", () => {
    const src = read("../../supabase/functions/initiate-topup/index.ts");
    expect(src).toContain("PAYSTACK_RETIRED");
    expect(src).toContain("410");
  });
  it("browsers may send the header, and the table is closed to every client", () => {
    expect(read("../../supabase/functions/_shared/cors.ts")).toContain("idempotency-key");
    const sql = read("../../supabase/migrations/20261104120000_idempotency_keys.sql");
    expect(sql).toContain("alter table idempotency_keys enable row level security");
    expect(sql).toContain("revoke all on idempotency_keys from anon, authenticated");
    expect(sql).toContain("primary key (user_id, scope, key)");
  });
  it("a failed request is forgotten so the same key can be retried; a success is saved", () => {
    const src = read("../../supabase/functions/_shared/idempotency.ts");
    expect(src).toMatch(/else \{\s*await db\.from\("idempotency_keys"\)\.delete\(\)/);
    expect(src).toContain('state: "done"');
  });
});

describe("the browser sends one key per click", () => {
  it("the four forms that create something use a key, and renew it after success", () => {
    for (const f of ["features/buyer/CreateOrderPage.tsx", "features/communication/ProposeDealPage.tsx", "features/orders/DepositControl.tsx", "features/sourcing/pages.tsx"]) {
      const src = read(`../${f}`);
      expect(src).toContain("useIdempotencyKey()");
      expect(src).toContain("key.current()");
      expect(src).toContain("key.renew()");
    }
  });
  it("invokeFn turns the key into the Idempotency-Key header", () => {
    expect(read("../lib/repositories/invoke.ts")).toContain('"Idempotency-Key": opts.idempotencyKey');
  });
});

describe("sending a request out (a database function, not an Edge Function)", () => {
  const sql = read("../../supabase/migrations/20261105090000_create_broadcast_idempotent.sql");
  it("wraps the original rules instead of copying them, and closes the original to direct calls", () => {
    expect(sql).toContain("rename to _create_broadcast_core");
    expect(sql).toContain("revoke all on function public._create_broadcast_core(jsonb) from public, anon, authenticated");
  });
  it("saves the answer on success, replays it for the same key, refuses a different body, and checks the key's shape", () => {
    expect(sql).toContain("on conflict do nothing");
    expect(sql).toContain("return v_saved.response::jsonb");
    expect(sql).toContain("already used for a different request");
    expect(sql).toContain("[A-Za-z0-9_-]{16,80}");
  });
  it("the Send request button sends a key and renews it after success", () => {
    const page = read("../features/broadcast/NewRequestPage.tsx");
    expect(page).toContain("key.current()");
    expect(page).toContain("key.renew()");
    expect(read("../lib/repositories/broadcasts.ts")).toContain("idempotencyKey");
  });
});
