import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { HAS_TEST_PROJECT, TEST_URL, TEST_ANON_KEY } from "./_env";
import { createUser, cleanup, call, placeOrder, type TestUser } from "./_helpers";

describe.skipIf(!HAS_TEST_PROJECT)("auth & authorization (§33, §47)", () => {
  let buyer: TestUser, otherBuyer: TestUser, seller: TestUser, orderId: string;
  beforeAll(async () => { buyer = await createUser("buyer"); otherBuyer = await createUser("buyer"); seller = await createUser("seller"); orderId = await placeOrder(buyer, seller); });
  afterAll(cleanup);

  it("an anonymous client cannot read orders", async () => {
    const anon = createClient(TEST_URL, TEST_ANON_KEY, { auth: { persistSession: false } });
    const { data } = await anon.from("orders").select("id"); expect(data ?? []).toHaveLength(0);
  });
  it("a buyer sees their own order but not someone else's", async () => {
    expect((await buyer.client.from("orders").select("id").eq("id", orderId)).data).toHaveLength(1);
    expect((await otherBuyer.client.from("orders").select("id").eq("id", orderId)).data).toHaveLength(0);
  });
  it("the seller on the order can read it too", async () => { expect((await seller.client.from("orders").select("id").eq("id", orderId)).data).toHaveLength(1); });
  it("function calls without a valid session are refused", async () => { expect((await call("accept-order", null, { orderId })).status).toBe(401); });
  it("a buyer cannot accept an order as the seller", async () => { expect((await call("accept-order", buyer, { orderId })).status).toBeGreaterThanOrEqual(400); });
  it("a stranger cannot confirm receipt, open a dispute or add dispute evidence on someone else's order", async () => {
    expect((await call("confirm-delivery", otherBuyer, { orderId })).status).toBeGreaterThanOrEqual(400);
    expect((await call("open-dispute", otherBuyer, { orderId, reason: "not mine" })).status).toBeGreaterThanOrEqual(400);
    expect((await call("add-dispute-entry", otherBuyer, { orderId, body: "I was never part of this order." })).status).toBe(404);
  });
  it("users cannot write to the ledger or reset rate limits through RPC", async () => {
    const { error } = await buyer.client.rpc("ledger_post_transfer", { p_from: "external_bank", p_to: `user_available:${buyer.id}`, p_amount: 5, p_currency: "NGN", p_type: "wallet_topup", p_key: "it-forged" });
    expect(error).toBeTruthy();
    expect((await buyer.client.rpc("rate_limit_hit", { p_user: buyer.id, p_bucket: "x", p_limit: 1, p_window_seconds: 1 })).error).toBeTruthy();
  });
  it("the scheduled jobs refuse everyone but the scheduler", async () => {
    for (const fn of ["expire-sourcing-offers", "deliver-notifications"]) expect((await call(fn, buyer, {})).status).toBe(401);
  });
});
