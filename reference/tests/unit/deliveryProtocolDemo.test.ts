import { describe, it, expect } from "vitest";
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = mem(); g.sessionStorage = mem(); g.window = { addEventListener() {}, removeEventListener() {} };
import * as db from "../../src/lib/mock-db";
import { setPersonaId } from "../../src/lib/demo/identity";
import { receiptConcern, handoverFlags, reportsDisagree, orderQuantity } from "../../src/lib/handover";
const as = (id: string) => setPersonaId(id);
const rejects = async (p: Promise<unknown>, re: RegExp) => { let msg = ""; try { await p; } catch (e) { msg = (e as Error).message; } expect(msg).toMatch(re); };
async function offeredTo(id: string) { for (const a of ["usr_agent_1", "usr_agent_2", "usr_agent_3"]) { as(a); if ((await db.listDeliveryOffers()).some((o) => o.orderId === id)) return a; } return null; }
const sig = "data:image/png;base64,iVBORw0KGgo=";
let id = "", agent = "", code = "";

describe("delivery protocol: requirements, handover report, buyer receipt report", () => {
  it("setup: order shipped with delivery requirements the agent can see", async () => {
    as("usr_buyer_1");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: "Crates of tomatoes", quantity: 10, unitPrice: 5_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" }); id = o.id;
    expect(o.quantity).toBe(10); expect(orderQuantity(o)).toBe(10);
    as("sel_01"); await db.acceptRequest(id);
    as("usr_buyer_1"); await rejects(db.depositFunds(id, { deliveryCity: "Lagos", rail: "card", deliveryRequirements: "x".repeat(501) }), /500/);
    await db.depositFunds(id, { deliveryCity: "Lagos", rail: "card", deliveryRequirements: "Call at the gate." });
    as("sel_01"); await db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays" });
    agent = (await offeredTo(id))!; as(agent); await db.acceptDelivery(id);
    expect((await db.getOrder(id))!.deliveryRequirements).toBe("Call at the gate.");
    as("sel_01"); await db.markShipped(id);
    as("usr_buyer_1"); code = (await db.getOrder(id))!.handoverOtp!;
  });
  it("the agent's report is validated: count, condition, damage evidence, signature format", async () => {
    as(agent);
    await rejects(db.recordHandover(id, { otp: code, quantityDelivered: 11 }), /more than the 10/);
    await rejects(db.recordHandover(id, { otp: code, quantityDelivered: 8, condition: "good" }), /can't be 'good'/);
    await rejects(db.recordHandover(id, { otp: code, condition: "damaged", note: "short" }), /Describe what's wrong/);
    await rejects(db.recordHandover(id, { otp: code, condition: "damaged", note: "Two crates crushed in transit" }), /photo of the damage/);
    await rejects(db.recordHandover(id, { otp: code, signature: "not-a-png" }), /signature/);
    expect((await db.getOrder(id))!.status).toBe("SHIPPED");
  });
  it("a short, partly damaged handover is recorded as the agent's own report; the buyer's receipt is separate and can't be over-reported", async () => {
    as(agent);
    const photo = { kind: "photo" as const, caption: "", fileName: "d.jpg", storagePath: null, mime: "image/jpeg", sizeBytes: 100_000 };
    const done = await db.recordHandover(id, { otp: code, quantityDelivered: 8, condition: "partial", note: "Two crates were not on the truck.", recipientName: "Ada", signature: sig, evidence: [photo], location: { lat: 6.52, lng: 3.37, accuracyM: 12 } });
    expect(done.status).toBe("DELIVERED_PENDING_REVIEW");
    expect(done.handoverReport).toMatchObject({ quantityDelivered: 8, recipientName: "Ada", hasSignature: true, condition: "partial" });
    expect(done.receiptReport ?? null).toBeNull();
    expect(handoverFlags(done.handoverReport!, 10, null).map((f) => f.code)).toContain("short");
    as("usr_buyer_1");
    expect(receiptConcern({ quantityReceived: 8, condition: "good", note: "" }, 10)).toMatch(/8 of 10/);   // the screen steers the buyer to report, it doesn't forbid
    await rejects(db.confirmDelivery(id, { quantityReceived: 12, condition: "good", note: "" }), /more than the 10/);
    expect((await db.getOrder(id))!.status).toBe("DELIVERED_PENDING_REVIEW");
    await db.openDispute(id, "Two crates missing");
    const d = (await db.getOrder(id))!;
    expect(d.status).toBe("DISPUTED");
    expect(reportsDisagree(d.handoverReport!, { quantityReceived: 7, condition: "good", note: "" }).length).toBe(2);
  });
  it("an honest full delivery confirms normally and keeps both reports", async () => {
    as("usr_buyer_1");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: "Bags of rice", quantity: 4, unitPrice: 20_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" });
    as("sel_01"); await db.acceptRequest(o.id);
    as("usr_buyer_1"); await db.depositFunds(o.id, { deliveryCity: "Lagos", rail: "card" });
    as("sel_01"); await db.confirmDeposit(o.id, { deliveryMode: "bike", feePayer: "seller_pays" });
    const ag = (await offeredTo(o.id))!; as(ag); await db.acceptDelivery(o.id);
    as("sel_01"); await db.markShipped(o.id);
    as("usr_buyer_1"); const c = (await db.getOrder(o.id))!.handoverOtp!;
    as(ag); await db.recordHandover(o.id, { otp: c, recipientName: "Ada Obi" });
    as("usr_buyer_1"); const r = await db.confirmDelivery(o.id, { quantityReceived: 4, condition: "good", note: "" });
    expect(r.settled).toBe(true);
    expect(r.order.receiptReport).toMatchObject({ quantityReceived: 4, condition: "good" });
    expect(r.order.handoverReport).toMatchObject({ quantityDelivered: 4, recipientName: "Ada Obi" });
  });
});

import { awaitingResponse } from "../../src/lib/disputes";
describe("dispute evidence thread", () => {
  it("parties add statements; only an admin can ask for more; only while disputed; the asked party is flagged until they answer", async () => {
    // `id` is the DISPUTED order from the earlier test
    as("usr_buyer_1");
    await rejects(db.addDisputeEntry(id, { body: "short" }), /little more detail/);
    await rejects(db.addDisputeEntry(id, { kind: "info_request", askedOf: "seller", body: "Please send the loading photos." }), /Only TES operations/);
    await db.addDisputeEntry(id, { body: "Only 8 crates were on the truck and two were crushed." });
    as("sel_01"); await rejects(db.addDisputeEntry(id, {}), /Write what happened/);
    await db.addDisputeEntry(id, { body: "We loaded all 10 crates; the agent can confirm." });
    as(agent); await db.addDisputeEntry(id, { body: "I counted 8 at pickup and wrote it on the receipt." });
    as("usr_buyer_2");                                                   // not a party: acts as TES operations in the demo
    await rejects(db.addDisputeEntry(id, { kind: "info_request", askedOf: "seller", body: "short" }), /what you need/);
    await db.addDisputeEntry(id, { kind: "info_request", askedOf: "seller", body: "Please send the loading photos." });
    expect(awaitingResponse(await db.listDisputeEntries(id))).toEqual(["seller"]);
    as("sel_01"); expect((await db.listNotifications()).some((n) => n.title === "TES needs more information")).toBe(true);
    await db.addDisputeEntry(id, { body: "Loading photos attached.", evidence: [{ kind: "photo", caption: "", fileName: "load.jpg", storagePath: null, mime: "image/jpeg", sizeBytes: 90_000 }] });
    expect(awaitingResponse(await db.listDisputeEntries(id))).toEqual([]);
    expect((await db.listDisputeEntries(id)).length).toBe(5);
    as("usr_buyer_2"); await db.resolveDispute(id, 50, "Split: counts disagree");
    as("usr_buyer_1"); await rejects(db.addDisputeEntry(id, { body: "One more thing to add please." }), /only be added while a dispute is open/);
  });
});
