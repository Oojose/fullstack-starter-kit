import { describe, it, expect } from "vitest";
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = mem(); g.sessionStorage = mem(); g.window = { addEventListener() {}, removeEventListener() {} };
import * as db from "../../src/lib/mock-db";
import { setPersonaId } from "../../src/lib/demo/identity";
const as = (id: string) => setPersonaId(id);
const rejects = async (p: Promise<unknown>, re: RegExp) => { let msg = ""; try { await p; } catch (e) { msg = (e as Error).message; } expect(msg).toMatch(re); };
const photo = { kind: "photo" as const, caption: "Front", fileName: "front.jpg", storagePath: null, mime: "image/jpeg", sizeBytes: 500_000 };
let reqId = "", sourcer = "";

describe("verification session → quote → purchase with proof", () => {
  it("setup: a request is accepted by a Sourcer", async () => {
    as("usr_buyer_1"); await db.demoTopUp(30_000_000, "NGN");
    const r = await db.createSourcingRequest({ category: "electronics", productType: "Phone", quantity: 1, attributes: { brand: "Tecno", model: "Spark", condition: "new" }, marketId: "mkt_computer_village", currency: "NGN", maxBudget: 60_000, bargainingMode: "sourcer" });
    reqId = r.requestId;
    for (const id of ["usr_sourcer_1", "usr_sourcer_3", "usr_sourcer_2"]) { as(id); const d = await db.getSourcingDetail(reqId); if (d?.myOffer?.status === "offered") { sourcer = id; break; } }
    expect(sourcer).not.toBe(""); as(sourcer); await db.respondSourcingOffer(reqId, "accept");
  });
  it("messages: only the two parties, rate-limited, notify the other side", async () => {
    as("usr_buyer_2"); await rejects(db.sendSourcingMessage(reqId, "hello"), /not found/);
    as("usr_buyer_1"); await rejects(db.sendSourcingMessage(reqId, "   "), /Write a message/);
    await db.sendSourcingMessage(reqId, "Please make sure it's the 128GB one.");
    as(sourcer); expect((await db.listNotifications())[0]!.body).toMatch(/128GB/);
    expect((await db.listSourcingMessages(reqId)).length).toBe(1);
    as("usr_buyer_1"); for (let i = 0; i < 19; i++) await db.sendSourcingMessage(reqId, `m${i}`);
    await rejects(db.sendSourcingMessage(reqId, "one too many"), /too fast/);
  });
  it("sourcer shows the goods; needs evidence; client can't be skipped; only the sourcer submits", async () => {
    as("usr_buyer_1"); await rejects(db.submitSourcingVerification({ requestId: reqId, targetItem: "x", evidence: [photo], notes: "", outcome: "verified_by_sourcer" }), /Only the Sourcer/);
    as(sourcer);
    await rejects(db.submitSourcingVerification({ requestId: reqId, targetItem: "Tecno Spark 20", evidence: [], notes: "", outcome: "verified_by_sourcer" }), /at least one photo/);
    await rejects(db.submitSourcingVerification({ requestId: reqId, targetItem: "Tecno Spark 20", evidence: [{ ...photo, fileName: "x.exe" }], notes: "", outcome: "verified_by_sourcer" }), /can't be attached/);
    const v = await db.submitSourcingVerification({ requestId: reqId, targetItem: "Tecno Spark 20 128GB", evidence: [photo], notes: "Sealed box, IMEI matches", outcome: "verified_by_sourcer" });
    expect(v.clientAck).toBe("pending"); expect((await db.getSourcingDetail(reqId))!.request.status).toBe("VERIFYING");
    await rejects(db.submitSourcingVerification({ requestId: reqId, targetItem: "again", evidence: [photo], notes: "", outcome: "verified_by_sourcer" }), /Wait for the client/);
  });
  it("client answers: a note is required to send it back; approving lets the sourcer quote", async () => {
    const vid = (await db.getSourcingDetail(reqId))!.verifications[0]!.id;
    as(sourcer); await rejects(db.answerSourcingVerification(vid, "approved"), /Only the client/);
    as("usr_buyer_1"); await rejects(db.answerSourcingVerification(vid, "rejected", ""), /what to change/);
    await db.answerSourcingVerification(vid, "approved");
    await rejects(db.answerSourcingVerification(vid, "negotiate"), /already answered/);
    as(sourcer); const q = await db.submitSourcingQuote({ requestId: reqId, goodsCostMinor: 4_500_000, sourcerFeeMinor: 300_000, deliveryFeeMinor: 100_000 });
    expect(q.version).toBe(1);
  });
  it("client approves the quote; purchase needs real proof of payment and saves the seller in the directory", async () => {
    as("usr_buyer_1"); const d = await db.getSourcingDetail(reqId); await db.approveSourcingQuote(reqId, d!.quotes[0]!.id);
    as(sourcer); await db.sourcingProgress(reqId, "start_procurement");
    const base = { sellerName: "Mr Ade Phones", amountMinor: 4_400_000, sellerPhone: "08030000000", sellerLocation: "Shop B12" };
    await rejects(db.sourcingProgress(reqId, "record_purchase", { ...base, paymentMethod: "bank_transfer" }), /transfer confirmation/);
    await rejects(db.sourcingProgress(reqId, "record_purchase", { ...base, paymentMethod: "cash" }), /Cash purchases/);
    await db.sourcingProgress(reqId, "record_purchase", { ...base, paymentMethod: "bank_transfer", evidence: [{ ...photo, kind: "bank_transfer_proof", fileName: "transfer.png", mime: "image/png" }] });
    const sellers = await db.listExternalSellers(); expect(sellers.map((s) => s.name)).toContain("Mr Ade Phones");
    const detail = await db.getSourcingDetail(reqId); expect(detail!.request.purchase!.evidence).toHaveLength(1); expect(detail!.request.savingMinor).toBe(100_000);
  });
  it("a second purchase from the same seller reuses the directory entry", async () => {
    as("usr_buyer_1"); await db.demoTopUp(30_000_000, "NGN");
    const r = await db.createSourcingRequest({ category: "electronics", productType: "Charger", quantity: 1, attributes: { brand: "Tecno", model: "Fast", condition: "new" }, marketId: "mkt_computer_village", currency: "NGN", maxBudget: 20_000, bargainingMode: "sourcer" });
    as(sourcer); if ((await db.getSourcingDetail(r.requestId))?.myOffer?.status !== "offered") return;   // another Sourcer got this one: nothing more to assert
    await db.respondSourcingOffer(r.requestId, "accept");
    await db.submitSourcingQuote({ requestId: r.requestId, goodsCostMinor: 500_000, sourcerFeeMinor: 50_000, deliveryFeeMinor: 0 });
    as("usr_buyer_1"); await db.approveSourcingQuote(r.requestId, (await db.getSourcingDetail(r.requestId))!.quotes[0]!.id);
    as(sourcer); await db.sourcingProgress(r.requestId, "start_procurement");
    await db.sourcingProgress(r.requestId, "record_purchase", { sellerName: "mr ade phones", amountMinor: 500_000, paymentMethod: "cash", receiptNumber: "RC-77" });
    expect((await db.listExternalSellers()).filter((s) => s.name.toLowerCase() === "mr ade phones")).toHaveLength(1);
  });
});

