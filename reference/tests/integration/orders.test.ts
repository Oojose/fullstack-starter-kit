import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { HAS_TEST_PROJECT } from "./_env";
import { createUser, cleanup, call, placeOrder, service, type TestUser } from "./_helpers";

describe.skipIf(!HAS_TEST_PROJECT)("order commands (§33 ORDERS)", () => {
  let buyer: TestUser, seller: TestUser, stranger: TestUser;
  beforeAll(async () => { buyer = await createUser("buyer"); seller = await createUser("seller"); stranger = await createUser("buyer"); });
  afterAll(cleanup);

  it("create-order needs the required fields and a real rail", async () => {
    expect((await call("create-order", buyer, { sellerId: seller.id, itemSummary: "x", quantity: 0, unitPrice: 5, rail: "card" })).status).toBe(400);
    expect((await call("create-order", buyer, { sellerId: seller.id, itemSummary: "x", quantity: 1, unitPrice: 5, rail: "cheque" })).status).toBe(400);
  });
  it("a seller cannot place an order (buyers only)", async () => { expect((await call("create-order", seller, { sellerId: seller.id, itemSummary: "x", quantity: 1, unitPrice: 5, rail: "card" })).status).toBe(403); });
  it("crypto escrow is refused honestly, not simulated", async () => { expect((await call("create-order", buyer, { sellerId: seller.id, itemSummary: "x", quantity: 1, unitPrice: 5, rail: "escrow_ton" })).status).toBe(409); });
  it("the seller accepts; the total is computed server-side from quantity × unit price", async () => {
    const id = await placeOrder(buyer, seller, { quantity: 3, unitPrice: 2500, total: 1 });
    const { data: before } = await service().from("orders").select("total, status").eq("id", id).single(); expect(Number(before!.total)).toBe(7500);
    expect((await call("accept-order", seller, { orderId: id })).status).toBeLessThan(300);
  });
  it("decline-order needs a reason and only the seller can decline", async () => {
    const id = await placeOrder(buyer, seller);
    expect((await call("decline-order", seller, { orderId: id, reason: "  " })).status).toBe(400);
    expect((await call("decline-order", stranger, { orderId: id, reason: "not mine" })).status).toBeGreaterThanOrEqual(400);
    expect((await call("decline-order", seller, { orderId: id, reason: "Out of stock" })).status).toBeLessThan(300);
  });
  it("an invalid transition is a business error: nothing can be confirmed before delivery", async () => {
    const id = await placeOrder(buyer, seller);
    const r = await call("confirm-delivery", buyer, { orderId: id }); expect(r.status).toBe(409);
    expect((await call("record-delivery-handover", seller, { orderId: id, otp: "123456" })).status).toBeGreaterThanOrEqual(400);
  });
  it("deposit-funds rejects an over-long delivery instruction and a deposit before the seller accepted", async () => {
    const id = await placeOrder(buyer, seller);
    expect((await call("deposit-funds", buyer, { orderId: id, deliveryCity: "Lagos", rail: "card", deliveryRequirements: "x".repeat(501) })).status).toBe(400);
    expect((await call("deposit-funds", buyer, { orderId: id, deliveryCity: "Lagos", rail: "card" })).status).toBe(409);
  });
  it("dispute evidence is only accepted while the order is disputed", async () => {
    const id = await placeOrder(buyer, seller);
    expect((await call("add-dispute-entry", buyer, { orderId: id, body: "Nothing to dispute yet, really." })).status).toBe(400);
  });
  it("a settled-order dispute attempt is refused", async () => {
    const id = await placeOrder(buyer, seller);
    await service().from("orders").update({ status: "SETTLED" }).eq("id", id);
    expect((await call("open-dispute", buyer, { orderId: id, reason: "too late" })).status).toBeGreaterThanOrEqual(400);
  });
});
