import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TEST_URL, TEST_ANON_KEY, TEST_SERVICE_KEY } from "./_env";

export type Role = "buyer" | "seller" | "agent";
export interface TestUser { id: string; email: string; password: string; role: Role; client: SupabaseClient; token: string }

export const service = (): SupabaseClient => createClient(TEST_URL, TEST_SERVICE_KEY, { auth: { persistSession: false } });
const run = Date.now().toString(36);
let n = 0;
const created: string[] = [];

/** A confirmed user with a profile (the handle_new_user trigger makes it), signed in with the anon key — so RLS applies to everything it does. */
export async function createUser(role: Role, name = role): Promise<TestUser> {
  const email = `it-${run}-${++n}-${role}@example.test`, password = `Pw-${run}-${n}-x!`;
  const admin = service();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role, display_name: `IT ${name} ${n}` } });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  created.push(data.user.id);
  if (role === "seller") await admin.from("seller_profiles").insert({ user_id: data.user.id, business_name: `IT Seller ${n}`, categories: ["food"], country: "NG", verification_status: "verified" });
  const client = createClient(TEST_URL, TEST_ANON_KEY, { auth: { persistSession: false } });
  const { data: s, error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2 || !s.session) throw new Error(`sign-in failed: ${e2?.message}`);
  return { id: data.user.id, email, password, role, client, token: s.session.access_token };
}
export async function cleanup() { const admin = service(); for (const id of created.splice(0)) await admin.auth.admin.deleteUser(id); }

/** Calls a deployed function as `user` and returns the HTTP status plus parsed body, so tests can assert on refusals, not just successes. */
export async function call<T = Record<string, unknown>>(fn: string, user: TestUser | null, body: Record<string, unknown>): Promise<{ status: number; body: T & { error?: string } }> {
  const res = await fetch(`${TEST_URL}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: TEST_ANON_KEY, Authorization: `Bearer ${user?.token ?? TEST_ANON_KEY}` }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

export async function placeOrder(buyer: TestUser, seller: TestUser, over: Record<string, unknown> = {}) {
  const r = await call<{ order?: { id: string }; id?: string }>("create-order", buyer, { sellerId: seller.id, itemSummary: "IT crates of tomatoes", quantity: 4, unitPrice: 5000, currency: "NGN", rail: "bank_transfer", ...over });
  const id = r.body.order?.id ?? r.body.id;
  if (r.status >= 300 || !id) throw new Error(`create-order failed (${r.status}): ${r.body.error}`);
  return id;
}
