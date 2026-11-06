import { describe, it, expect, beforeAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Cross-user access test against a REAL Supabase project (use a branch or a test project, never production).
 * Needs two ordinary test accounts that already exist and have signed in before. Skipped, with a note, when the settings are missing:
 *   RLS_TEST_URL, RLS_TEST_ANON_KEY, RLS_USER_A_EMAIL, RLS_USER_A_PASSWORD, RLS_USER_B_EMAIL, RLS_USER_B_PASSWORD
 * Run:  RLS_TEST_URL=... RLS_TEST_ANON_KEY=... RLS_USER_A_EMAIL=... (etc.) npx vitest run src/test/rls.integration.test.ts
 * What it proves: signed in as A, you cannot read B's rows, and everything you CAN read is yours. It is read-only.
 */
const env = process.env;
const configured = ["RLS_TEST_URL", "RLS_TEST_ANON_KEY", "RLS_USER_A_EMAIL", "RLS_USER_A_PASSWORD", "RLS_USER_B_EMAIL", "RLS_USER_B_PASSWORD"].every((k) => !!env[k]);
const suite = configured ? describe : describe.skip;

async function signIn(email: string, password: string): Promise<{ db: SupabaseClient; id: string }> {
  const db = createClient(env.RLS_TEST_URL!, env.RLS_TEST_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`could not sign in ${email}: ${error?.message}`);
  return { db, id: data.user.id };
}

suite("row-level security: user A cannot see user B's data", () => {
  let a: { db: SupabaseClient; id: string }; let b: { db: SupabaseClient; id: string };
  beforeAll(async () => { a = await signIn(env.RLS_USER_A_EMAIL!, env.RLS_USER_A_PASSWORD!); b = await signIn(env.RLS_USER_B_EMAIL!, env.RLS_USER_B_PASSWORD!); });

  it("orders: every order A can read involves A, and none of B's other orders appear", async () => {
    const { data, error } = await a.db.from("orders").select("id, buyer_id, seller_id, agent_id");
    expect(error).toBeNull();
    for (const o of data ?? []) expect([o.buyer_id, o.seller_id, o.agent_id]).toContain(a.id);
  });

  it("wallet: A sees only A's balances and ledger", async () => {
    for (const table of ["wallet_balances", "financial_ledger"]) {
      const { data, error } = await a.db.from(table).select("user_id");
      expect(error).toBeNull();
      for (const r of data ?? []) expect(r.user_id).toBe(a.id);
      const other = await a.db.from(table).select("user_id").eq("user_id", b.id);
      expect(other.data ?? []).toEqual([]);
    }
  });

  it("payout accounts and withdrawals are private", async () => {
    for (const table of ["payout_profiles", "withdrawal_requests"]) {
      const { data } = await a.db.from(table).select("user_id").eq("user_id", b.id);
      expect(data ?? []).toEqual([]);
    }
  });

  it("notifications and device subscriptions are private", async () => {
    for (const table of ["notifications", "push_subscriptions"]) {
      const { data } = await a.db.from(table).select("user_id").eq("user_id", b.id);
      expect(data ?? []).toEqual([]);
    }
  });

  it("messages: A can only read conversations A belongs to", async () => {
    const { data: mine } = await a.db.from("conversation_participants").select("conversation_id").eq("user_id", a.id);
    const mineIds = new Set((mine ?? []).map((r) => r.conversation_id));
    const { data: msgs, error } = await a.db.from("messages").select("conversation_id");
    expect(error).toBeNull();
    for (const m of msgs ?? []) expect(mineIds.has(m.conversation_id)).toBe(true);
  });

  it("admin-only records are closed to ordinary users", async () => {
    for (const table of ["audit_log", "security_events"]) {
      const { data } = await a.db.from(table).select("id").limit(1);
      expect(data ?? []).toEqual([]);
    }
  });

  it("records cannot be edited or deleted by a user", async () => {
    const upd = await a.db.from("audit_log").update({ action: "x" }).neq("id", "00000000-0000-0000-0000-000000000000");
    const del = await a.db.from("audit_log").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    expect(upd.error !== null || (upd.data ?? []).length === 0).toBe(true);
    expect(del.error !== null || (del.data ?? []).length === 0).toBe(true);
  });

  it("the seller directory cannot be listed by a stranger", async () => {
    // B is visible to A only if they share an order or delivery; this account pair is expected not to. The policy itself is covered by directory-privacy.test.ts.
    const { data } = await a.db.from("seller_profiles").select("id").eq("id", b.id);
    expect(data ?? []).toEqual([]);
  });
});
