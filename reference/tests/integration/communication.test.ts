import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { HAS_TEST_PROJECT, TEST_URL, TEST_ANON_KEY } from "./_env";
import { createUser, cleanup, call, placeOrder, service, type TestUser } from "./_helpers";

describe.skipIf(!HAS_TEST_PROJECT)("communication (§33 COMMUNICATION)", () => {
  let buyer: TestUser, seller: TestUser, stranger: TestUser, orderId: string;
  beforeAll(async () => { buyer = await createUser("buyer"); seller = await createUser("seller"); stranger = await createUser("buyer"); orderId = await placeOrder(buyer, seller); });
  afterAll(cleanup);

  it("the Telegram webhook refuses requests without the secret", async () => {
    const r = await fetch(`${TEST_URL}/functions/v1/ingest-telegram-webhook`, { method: "POST", headers: { "Content-Type": "application/json", apikey: TEST_ANON_KEY }, body: JSON.stringify({ update_id: 1, message: { chat: { id: 1 }, text: "hi" } }) });
    expect(r.status).toBe(401);
  });
  it("only a participant can log a call on an order", async () => {
    expect((await call("log-call", stranger, { orderId, counterpartyId: seller.id, channel: "whatsapp", outcome: "completed" })).status).toBe(403);
    expect((await call("log-call", buyer, { orderId, counterpartyId: seller.id, channel: "whatsapp", outcome: "completed", durationSeconds: 90 })).status).toBeLessThan(300);
    expect((await call("log-call", buyer, { orderId, counterpartyId: seller.id, channel: "whatsapp", outcome: "teleported" })).status).toBe(400);
  });
  it("in-app calling says so when no provider is configured, and never creates a session", async () => {
    const r = await call("call-session", buyer, { action: "start", orderId, kind: "audio" });
    if (r.status === 409) { expect((r.body as { code?: string }).code).toBe("provider_not_connected"); expect((await service().from("call_sessions").select("id").eq("order_id", orderId)).data).toHaveLength(0); }
    else expect(r.status).toBeLessThan(300);   // a provider IS configured on this project: the session was really created
  });
  it("a stranger cannot start or join calls on someone else's order", async () => {
    const r = await call("call-session", stranger, { action: "start", orderId, kind: "audio" });
    expect([403, 404, 409]).toContain(r.status);
  });
});
