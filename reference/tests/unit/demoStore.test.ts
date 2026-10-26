import { describe, it, expect } from "vitest";

// Minimal browser stubs so the demo store runs in Node exactly as it does in two real tabs.
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = mem(); g.sessionStorage = mem(); g.window = { addEventListener() {}, removeEventListener() {} };

import * as db from "../../src/lib/mock-db";
import { setPersonaId } from "../../src/lib/demo/identity";
const as = (id: string) => setPersonaId(id);
const rejects = async (p: Promise<unknown>, re: RegExp) => { let msg = ""; try { await p; } catch (e) { msg = (e as Error).message; } expect(msg).toMatch(re); };

/** Which of the two Lagos bike agents currently holds the live offer? (Ranking depends on workload, so don't hardcode.) */
async function offeredTo(id: string): Promise<string | null> {
  for (const a of ["usr_agent_1", "usr_agent_2", "usr_agent_3"]) { as(a); if ((await db.listDeliveryOffers()).some((o) => o.orderId === id)) return a; }
  return null;
}
const other = (a: string) => (a === "usr_agent_1" ? "usr_agent_2" : "usr_agent_1");
let first = "", second = "";

describe("multi-persona demo store — full deal journey, two people", () => {
  let orderId = "", plainId = "", reqId = "";

  it("buyer places an order; only that seller sees the request; identity is enforced", async () => {
    as("usr_buyer_1");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: "Tomatoes", quantity: 10, unitPrice: 10_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" });
    orderId = o.id; expect(o.status).toBe("SUBMITTED"); expect(o.buyerId).toBe("usr_buyer_1");
    as("sel_02"); expect((await db.listRequests()).some((r) => r.id === orderId)).toBe(false);
    await rejects(db.acceptRequest(orderId), /permission/);
    as("usr_buyer_2"); expect(await db.getOrder(orderId)).toBeNull(); // other buyers can't see it
    as("sel_01"); expect((await db.listRequests()).some((r) => r.id === orderId)).toBe(true);
  });

  it("buyer cannot deposit until the seller accepts the terms; accepting does NOT skip the deposit", async () => {
    as("usr_buyer_1"); await rejects(db.depositFunds(orderId, { deliveryCity: "Lagos", rail: "bank_transfer" }), /hasn't accepted/);
    as("sel_01"); const accepted = await db.acceptRequest(orderId);
    expect(accepted.status).toBe("SUBMITTED"); expect(accepted.termsAcceptedAt).toBeTruthy();
    await rejects(db.acceptRequest(orderId), /already accepted/);
    expect((await db.listRequests()).some((r) => r.id === orderId)).toBe(false);
    as("usr_buyer_1"); expect((await db.listDeals()).length).toBeGreaterThan(0);
  });

  it("24h inspection applies only when BOTH parties agree, and only before funding", async () => {
    as("usr_buyer_1"); expect((await db.agreeInspection(orderId, true)).inspectionActive).toBe(false);
    await rejects(db.agreeInspection(orderId, true), /already agreed/);
    as("sel_01"); expect((await db.agreeInspection(orderId, true)).inspectionActive).toBe(true);
    as("sel_02"); await rejects(db.agreeInspection(orderId, true), /Only the buyer or the seller/);
  });

  it("deposit → seller confirms → ranked dispatch offers rank 1 only; the rest wait", async () => {
    as("sel_02"); await rejects(db.confirmDeposit(orderId, { deliveryMode: "bike", feePayer: "buyer_pays" }), /permission|awaiting/);
    as("usr_buyer_1"); const dep = await db.depositFunds(orderId, { deliveryCity: "Ikeja", deliveryLat: 6.6018, deliveryLng: 3.3515, rail: "bank_transfer" });
    expect(dep.status).toBe("APPROVED"); expect(dep.distanceKm).toBeGreaterThan(0);
    as("sel_01"); const { order, agentsOffered } = await db.confirmDeposit(orderId, { deliveryMode: "bike", feePayer: "buyer_pays" });
    expect(order.status).toBe("FUNDED"); expect(agentsOffered).toBe(2); // two Lagos bike agents, the Abuja van agent is not eligible
    as("usr_agent_3"); expect((await db.listDeliveryOffers()).length).toBe(0);
    // Tunde (veteran) already has a shipment in flight in the seed data, so the workload penalty ranks Amaka first — ranking is real, not hardcoded.
    first = (await offeredTo(orderId))!; second = other(first);
    expect(first).toBe("usr_agent_2");
    as(second); expect((await db.listDeliveryOffers()).length).toBe(0);                                      // not yet offered
    await rejects(db.acceptDelivery(orderId), /no longer available/);
  });

  it("a decline passes the job to the next-ranked agent, who can then accept", async () => {
    as(first); expect((await db.declineDelivery(orderId)).nextAgentOffered).toBe(true);
    expect(await offeredTo(orderId)).toBe(second);
    as(second); const o = await db.acceptDelivery(orderId); expect(o.status).toBe("IN_FULFILLMENT"); expect(o.agentId).toBe(second);
  });

  it("the seller can't ship until the buyer pays their delivery fee share; payment is idempotent", async () => {
    as("sel_01"); await rejects(db.markShipped(orderId), /still owes their share/);
    as("sel_01"); await rejects(db.payFeeShare(orderId, "card"), /Only the buyer/);
    as("usr_buyer_1"); expect((await db.payFeeShare(orderId, "card")).alreadyPaid).toBe(false);
    expect((await db.payFeeShare(orderId, "card")).alreadyPaid).toBe(true);
  });

  it("shipping mints a handover code only the buyer can see; the agent needs it to record delivery", async () => {
    as("sel_01"); const shipped = await db.markShipped(orderId); expect(shipped.status).toBe("SHIPPED");
    expect((await db.getOrder(orderId))!.handoverOtp).toBeNull();                       // seller never sees the code
    as(second); expect((await db.getOrder(orderId))!.handoverOtp).toBeNull();    // nor does the agent
    as("usr_buyer_1"); const code = (await db.getOrder(orderId))!.handoverOtp!; expect(code).toMatch(/^\d{6}$/);
    as("sel_01"); await rejects(db.markDelivered(orderId), /transporter is assigned/);
    as(first); await rejects(db.recordHandover(orderId, { otp: code }), /Only the assigned/);
    as(second); await rejects(db.recordHandover(orderId, { otp: code === "000000" ? "111111" : "000000" }), /not correct/);
    const done = await db.recordHandover(orderId, { otp: code, condition: "good" });
    expect(done.status).toBe("DELIVERED_PENDING_REVIEW"); expect(done.handoverOtp).toBeNull();
    await rejects(db.confirmDelivery(orderId), /Only the buyer/);                      // the agent can never confirm receipt
  });

  it("receipt starts the agreed 24h window (not payment); a dispute is still possible inside it; confirming again releases early", async () => {
    as("usr_buyer_1"); const r = await db.confirmDelivery(orderId);
    expect(r.settled).toBe(false); expect(r.order.status).toBe("DELIVERED_PENDING_REVIEW");
    const ends = new Date(r.order.inspectionEndsAt!).getTime(); expect(ends - Date.now()).toBeGreaterThan(23.9 * 3_600_000);
    const rel = await db.confirmDelivery(orderId);
    expect(rel.settled).toBe(true); expect(rel.order.status).toBe("SETTLED"); expect(rel.order.settlementReason).toBe("buyer_agreed");
    await rejects(db.confirmDelivery(orderId), /already settled/);
    as("sel_01"); expect((await db.listNotifications()).some((n) => n.title === "Funds released")).toBe(true);
    as(second); expect((await db.listNotifications()).some((n) => n.title === "Delivery completed")).toBe(true);
  });

  it("settlement credits real wallets from the double-entry ledger, and the ledger reconciles", async () => {
    // order 1: 10 x 10,000 NGN, 5% commission, delivery fee paid by the buyer
    as("sel_01"); const seller = (await db.getWallet("NGN")).balances;
    expect(seller.availableMinor).toBe(9_500_000); expect(seller.withdrawableMinor).toBe(9_500_000);
    as("usr_buyer_1"); const feeMinor = Math.round((await db.getOrder(orderId))!.deliveryFee! * 100); expect(feeMinor).toBeGreaterThan(50_000); // distance-based, not just the base fee
    as(second); expect((await db.getWallet("NGN")).balances.availableMinor).toBe(feeMinor);   // the delivery agent is paid the full fee
    as("usr_buyer_1"); expect((await db.getWallet("NGN")).balances.availableMinor).toBe(0);
    expect(await db.ledgerProblems()).toEqual([]);
    as("sel_01"); const act = (await db.getWallet("NGN")).activity; expect(act[0]!.type).toBe("seller_payout"); expect(act[0]!.direction).toBe("in");
  });

  it("withdrawals follow the real rules and are NEVER faked: unverified, wrong name, too much, and no provider all refuse", async () => {
    as("sel_01");
    await rejects(db.addPayoutProfile({ accountHolderName: "A", bankName: "GTB", accountIdentifier: "12", currency: "NGN", country: "NG" }), /full name/);
    const prof = await db.addPayoutProfile({ accountHolderName: "Lagos Fresh Farms", bankName: "GTBank", accountIdentifier: "0123456789", currency: "NGN", country: "NG" });
    expect(prof.verificationStatus).toBe("unverified"); expect(prof.isDefault).toBe(true);    // owners can never self-verify
    expect((await db.listPayoutProfiles())[0]!.masked).toBe("••••6789");
    const ask = (amountMinor: number, id = prof.id) => db.requestWithdrawal({ amountMinor, currency: "NGN", payoutProfileId: id });
    expect(await ask(1000)).toMatchObject({ ok: false, code: "profile_not_verified" });
    await db.demoVerifyPayoutProfile(prof.id);
    expect(await ask(0)).toMatchObject({ ok: false, code: "invalid_amount" });
    expect(await ask(99_999_999)).toMatchObject({ ok: false, code: "insufficient_available" });
    expect(await ask(1000)).toMatchObject({ ok: false, code: "provider_not_connected" });   // honest refusal; no money moves
    expect((await db.getWallet("NGN")).balances.availableMinor).toBe(9_500_000);
    const other = await db.addPayoutProfile({ accountHolderName: "Someone Else", bankName: "GTBank", accountIdentifier: "9876543210", currency: "NGN", country: "NG" });
    await db.demoVerifyPayoutProfile(other.id);
    expect(await ask(1000, other.id)).toMatchObject({ ok: false, code: "account_name_mismatch" });
    as("sel_02"); expect(await db.listPayoutProfiles()).toEqual([]);                           // private to their owner
  });

  it("with NO inspection agreement, receipt confirmation settles immediately", async () => {
    as("usr_buyer_1");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: "Yams", quantity: 5, unitPrice: 10_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" }); plainId = o.id;
    as("sel_01"); await db.acceptRequest(plainId);
    as("usr_buyer_1"); await db.depositFunds(plainId, { deliveryCity: "Lagos", rail: "bank_transfer" });
    as("sel_01"); await db.confirmDeposit(plainId, { deliveryMode: "bike", feePayer: "seller_pays" });
    const ag2 = (await offeredTo(plainId))!; as(ag2); await db.acceptDelivery(plainId);
    as("sel_01"); await db.markShipped(plainId);
    as("usr_buyer_1"); const code = (await db.getOrder(plainId))!.handoverOtp!;
    as(ag2); await db.recordHandover(plainId, { otp: code });
    as("usr_buyer_1"); const r = await db.confirmDelivery(plainId);
    expect(r.settled).toBe(true); expect(r.order.settlementReason).toBe("receipt_confirmed");
  });

  it("an expired inspection window releases funds on the next read (demo stand-in for the scheduler); disputes close at expiry", async () => {
    as("usr_buyer_1");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: "Peppers", quantity: 2, unitPrice: 10_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" });
    as("usr_buyer_1"); await db.agreeInspection(o.id, true); as("sel_01"); await db.agreeInspection(o.id, true); // order is still SUBMITTED, so this is allowed
    await db.acceptRequest(o.id);
    as("usr_buyer_1"); await db.depositFunds(o.id, { deliveryCity: "Lagos", rail: "card" });
    as("sel_01"); await db.confirmDeposit(o.id, { deliveryMode: "bike", feePayer: "seller_pays" });
    const ag3 = (await offeredTo(o.id))!; as(ag3); await db.acceptDelivery(o.id);
    as("sel_01"); await db.markShipped(o.id);
    as("usr_buyer_1"); const code = (await db.getOrder(o.id))!.handoverOtp!;
    as(ag3); await db.recordHandover(o.id, { otp: code });
    as("usr_buyer_1"); await db.confirmDelivery(o.id);
    // time travel: rewrite the stored window to the past
    const store = JSON.parse((g.localStorage as Storage).getItem("tes_demo_state_v5")!);
    store.orders.find((x: { id: string }) => x.id === o.id).inspectionEndsAt = new Date(Date.now() - 1000).toISOString();
    (g.localStorage as Storage).setItem("tes_demo_state_v5", JSON.stringify(store));
    await rejects(db.openDispute(o.id, "too late"), /closed|no longer/);
    const after = await db.getOrder(o.id);
    expect(after!.status).toBe("SETTLED"); expect(after!.settlementReason).toBe("window_expired");
  });

  it("a dispute freezes funds and an admin resolution refunds the buyer", async () => {
    as("usr_buyer_2");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: "Rice", quantity: 1, unitPrice: 50_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" });
    as("sel_01"); await db.acceptRequest(o.id);
    as("usr_buyer_2"); await db.depositFunds(o.id, { deliveryCity: "Lagos", rail: "bank_transfer" });
    as("sel_01"); await db.confirmDeposit(o.id, { deliveryMode: "bike", feePayer: "seller_pays" });
    as("usr_buyer_2"); expect((await db.openDispute(o.id, "Seller never confirmed shipping")).status).toBe("DISPUTED");
    as("sel_01"); expect((await db.listNotifications()).some((n) => n.title === "Dispute opened")).toBe(true);
    expect((await db.listDisputedOrders()).some((x) => x.id === o.id)).toBe(true);
    const res = await db.resolveDispute(o.id, 0, "Refunded in full");
    expect(res.status).toBe("REFUNDED");
    as("usr_buyer_2"); expect((await db.getWallet("NGN")).balances.availableMinor).toBe(5_000_000); // full refund of 50,000 NGN, no fee taken
    expect(await db.ledgerProblems()).toEqual([]);
  });

  it("sourcing: needs available funds, reserves the budget, offers one ranked Sourcer at a time", async () => {
    as("usr_buyer_1");
    const input = { category: "electronics", productType: "Laptop", quantity: 1, attributes: { brand: "Lenovo", model: "T14", condition: "new" }, marketId: "mkt_computer_village", currency: "NGN", maxBudget: 100_000, bargainingMode: "sourcer" as const };
    await rejects(db.createSourcingRequest(input), /enough available funds/);
    await rejects(db.createSourcingRequest({ ...input, attributes: { brand: "Lenovo" } }), /required/);   // category form is validated
    await db.demoTopUp(20_000_000, "NGN");
    const r = await db.createSourcingRequest(input);
    expect(r.sourcersMatched).toBe(2); expect(r.status).toBe("SOURCER_OFFERED");                        // Bako doesn't cover electronics/Lagos
    const w = (await db.getWallet("NGN")).balances; expect(w.availableMinor).toBe(10_000_000); expect(w.reservedMinor).toBe(10_000_000);
    reqId = r.requestId;
    as("usr_sourcer_3"); await rejects(db.respondSourcingOffer(reqId, "accept"), /no longer/);           // not offered to Kemi yet
    as("usr_sourcer_1"); expect((await db.listSourcingRequests()).offeredToMe).toContain(reqId);         // the verified veteran ranks first
  });

  it("a rejection needs a reason and passes the request to the next Sourcer; acceptance fixes who it is", async () => {
    as("usr_sourcer_1"); await rejects(db.respondSourcingOffer(reqId, "reject"), /why/);
    expect(await db.respondSourcingOffer(reqId, "reject", "Out of stock this week")).toBe("SOURCER_OFFERED");
    as("usr_sourcer_3"); expect(await db.respondSourcingOffer(reqId, "accept")).toBe("SOURCER_ACCEPTED");
    as("usr_buyer_2"); expect(await db.getSourcingDetail(reqId)).toBeNull();                              // private to the parties
    as("usr_buyer_1"); expect((await db.getSourcingDetail(reqId))!.request.sourcerName).toBe("Kemi A.");
  });

  it("only the allowed side quotes; approving funds the escrow from the reservation and releases the surplus", async () => {
    as("usr_buyer_1"); await rejects(db.submitSourcingQuote({ requestId: reqId, goodsCostMinor: 1, sourcerFeeMinor: 0, deliveryFeeMinor: 0 }), /let the Sourcer negotiate/);
    as("usr_sourcer_3"); const q = await db.submitSourcingQuote({ requestId: reqId, goodsCostMinor: 8_000_000, sourcerFeeMinor: 500_000, deliveryFeeMinor: 200_000 });
    expect(q.totalMinor).toBe(8_700_000);
    expect((await db.getSourcingDetail(reqId))!.request.status).toBe("QUOTE_READY");
    as("usr_buyer_2"); await rejects(db.approveSourcingQuote(reqId, q.id), /Only the client/);
    as("usr_buyer_1"); await rejects(db.approveSourcingQuote(reqId, "stale-id"), /newer quote/);
    const ok = await db.approveSourcingQuote(reqId, q.id);
    expect(ok.clientTotalMinor).toBe(8_700_000); expect(ok.sourcerOwesExternalSellerMinor).toBe(8_000_000);
    expect((await db.getSourcingDetail(reqId))!.request.status).toBe("FUNDED");
    const w = (await db.getWallet("NGN")).balances; expect(w.reservedMinor).toBe(0); expect(w.availableMinor).toBe(20_000_000 - 8_700_000);
    expect(await db.ledgerProblems()).toEqual([]);
    as("usr_sourcer_3"); expect((await db.listNotifications()).some((n) => n.title === "Quote approved and funded")).toBe(true);
  });

  it("after funding: only the Sourcer buys; the saving returns to the client; ONLY the client can confirm receipt and release money", async () => {
    as("usr_sourcer_1"); await rejects(db.sourcingProgress(reqId, "start_procurement"), /Only the Sourcer on this request/);
    as("usr_sourcer_3"); await rejects(db.sourcingProgress(reqId, "in_transit"), /can't move/);                                  // no skipping steps
    await db.sourcingProgress(reqId, "start_procurement");
    await rejects(db.sourcingProgress(reqId, "record_purchase", { sellerName: "Mr Ade", amountMinor: 8_000_001, paymentMethod: "cash" }), /higher than the approved quote/);
    await rejects(db.sourcingProgress(reqId, "record_purchase", { sellerName: "", amountMinor: 7_500_000, paymentMethod: "cash" }), /who you bought from/);
    await db.sourcingProgress(reqId, "record_purchase", { sellerName: "Mr Ade", amountMinor: 7_500_000, paymentMethod: "cash", receiptNumber: "R-77" });
    const d = (await db.getSourcingDetail(reqId))!.request; expect(d.status).toBe("PURCHASED"); expect(d.savingMinor).toBe(500_000);
    await db.sourcingProgress(reqId, "arrange_delivery"); await db.sourcingProgress(reqId, "in_transit"); await db.sourcingProgress(reqId, "mark_delivered");
    await rejects(db.confirmSourcingReceipt(reqId), /Only the client/);                                                           // the Sourcer can't settle themselves
    as("usr_sourcer_3"); const sourcerBefore = (await db.getWallet("NGN")).balances.availableMinor;
    as("usr_buyer_1"); const buyerBefore = (await db.getWallet("NGN")).balances.availableMinor;
    const res = await db.confirmSourcingReceipt(reqId);
    expect(res.status).toBe("CLOSED"); expect(res.savingMinor).toBe(500_000);
    expect((await db.getWallet("NGN")).balances.availableMinor - buyerBefore).toBe(500_000);                                      // the saving came back
    as("usr_sourcer_3"); expect((await db.getWallet("NGN")).balances.availableMinor - sourcerBefore).toBe(7_500_000 + 500_000 + 200_000); // actual cost + fee + self-delivery
    expect(await db.ledgerProblems()).toEqual([]);
    as("usr_buyer_1"); await rejects(db.confirmSourcingReceipt(reqId), /already settled/);
  });

  it("if the Sourcer can't buy the goods, the whole payment goes back to the client", async () => {
    as("usr_buyer_1"); const before = (await db.getWallet("NGN")).balances.availableMinor;
    const r = await db.createSourcingRequest({ category: "electronics", productType: "Phone", quantity: 1, attributes: { brand: "Tecno", model: "Spark", condition: "new" }, marketId: "mkt_computer_village", currency: "NGN", maxBudget: 50_000, bargainingMode: "sourcer" });
    const first = ["usr_sourcer_1", "usr_sourcer_3"].find(async () => true)!; void first;
    let holder = ""; for (const sId of ["usr_sourcer_1", "usr_sourcer_3"]) { as(sId); if ((await db.listSourcingRequests()).offeredToMe.includes(r.requestId)) holder = sId; }
    as(holder); await db.respondSourcingOffer(r.requestId, "accept");
    const q = await db.submitSourcingQuote({ requestId: r.requestId, goodsCostMinor: 3_000_000, sourcerFeeMinor: 100_000, deliveryFeeMinor: 0 });
    as("usr_buyer_1"); await db.approveSourcingQuote(r.requestId, q.id);
    as(holder); await db.sourcingProgress(r.requestId, "start_procurement");
    await rejects(db.sourcingProgress(r.requestId, "procurement_failed", {}), /why/);
    await db.sourcingProgress(r.requestId, "procurement_failed", { reason: "Out of stock everywhere" });
    as("usr_buyer_1"); expect((await db.getSourcingDetail(r.requestId))!.request.status).toBe("REFUNDED");
    expect((await db.getWallet("NGN")).balances.availableMinor).toBe(before);                                                    // nothing lost
    expect(await db.ledgerProblems()).toEqual([]);
  });

  it("a disputed sourcing request is resolved by an admin: money first, split as decided, ledger still balances", async () => {
    as("usr_buyer_1"); await db.demoTopUp(5_000_000, "NGN");
    const r = await db.createSourcingRequest({ category: "electronics", productType: "Tablet", quantity: 1, attributes: { brand: "Samsung", model: "A9", condition: "new" }, marketId: "mkt_computer_village", currency: "NGN", maxBudget: 40_000, bargainingMode: "sourcer" });
    let holder = ""; for (const sId of ["usr_sourcer_1", "usr_sourcer_3"]) { as(sId); if ((await db.listSourcingRequests()).offeredToMe.includes(r.requestId)) holder = sId; }
    as(holder); await db.respondSourcingOffer(r.requestId, "accept");
    const q = await db.submitSourcingQuote({ requestId: r.requestId, goodsCostMinor: 3_000_000, sourcerFeeMinor: 200_000, deliveryFeeMinor: 0 });
    as("usr_buyer_1"); await db.approveSourcingQuote(r.requestId, q.id);
    as(holder); await db.sourcingProgress(r.requestId, "start_procurement"); await db.sourcingProgress(r.requestId, "record_purchase", { sellerName: "Shop 9", amountMinor: 3_000_000, paymentMethod: "cash", receiptNumber: "R-1" });
    await db.sourcingProgress(r.requestId, "arrange_delivery"); await db.sourcingProgress(r.requestId, "in_transit"); await db.sourcingProgress(r.requestId, "mark_delivered");
    as("usr_buyer_1"); const before = (await db.getWallet("NGN")).balances.availableMinor;
    await rejects(db.confirmSourcingReceipt(r.requestId, { dispute: true }), /what went wrong/);
    await db.confirmSourcingReceipt(r.requestId, { dispute: true, reason: "Screen was cracked" });
    expect((await db.listDisputedSourcing()).some((x) => x.id === r.requestId)).toBe(true);
    // evidence thread (§39): both sides add their side, TES asks the Sourcer for more, outsiders see nothing of it
    as("usr_buyer_1"); await db.addDisputeEntry(r.requestId, { body: "The screen was already cracked when it arrived." });
    as(holder); await db.addDisputeEntry(r.requestId, { body: "It was intact when I handed it to the courier." });
    as("usr_buyer_2"); await rejects(db.addDisputeEntry(r.requestId, { kind: "info_request", askedOf: "agent", body: "Send the courier receipt please." }), /isn't part of this dispute/);
    await db.addDisputeEntry(r.requestId, { kind: "info_request", askedOf: "sourcer", body: "Send the packing photos please." });
    expect((await db.listDisputeEntries(r.requestId)).length).toBe(3);
    as(holder); expect((await db.listNotifications()).some((n) => n.title === "TES needs more information")).toBe(true);
    await rejects(db.resolveSourcingDispute(r.requestId, 50, ""), /note is required/);
    expect(await db.resolveSourcingDispute(r.requestId, 25, "Partial: the screen damage was in transit")).toBe("CLOSED");   // escrow 3,200,000: Sourcer 800,000, client 2,400,000
    as("usr_buyer_1"); expect((await db.getWallet("NGN")).balances.availableMinor - before).toBe(2_400_000);
    as(holder); expect((await db.listNotifications()).some((n) => n.title === "Dispute resolved")).toBe(true);
    await rejects(db.resolveSourcingDispute(r.requestId, 25, "again"), /no open dispute/);
    expect(await db.ledgerProblems()).toEqual([]);
  });

  it("if every eligible Sourcer declines, the request is rejected and the reserved funds come straight back", async () => {
    as("usr_buyer_2"); await db.demoTopUp(5_000_000, "NGN"); const before = (await db.getWallet("NGN")).balances.availableMinor;
    const r = await db.createSourcingRequest({ category: "food", productType: "Yams", quantity: 10, attributes: { productType: "Yam", freshness: "fresh", unit: "kg" }, marketId: "mkt_wuse", currency: "NGN", maxBudget: 20_000, bargainingMode: "both" });
    expect(r.sourcersMatched).toBe(1); expect((await db.getWallet("NGN")).balances.reservedMinor).toBe(2_000_000);
    as("usr_sourcer_2"); await db.respondSourcingOffer(r.requestId, "reject", "Not buying in Wuse this week");
    as("usr_buyer_2"); expect((await db.getSourcingDetail(r.requestId))!.request.status).toBe("REJECTED");
    const w = (await db.getWallet("NGN")).balances; expect(w.reservedMinor).toBe(0); expect(w.availableMinor).toBe(before);   // nothing lost, nothing stuck
    expect(await db.ledgerProblems()).toEqual([]);
  });

  // ---------- delivery-agent selection modes + capabilities ----------
  async function approvedOrder(item: string): Promise<string> {
    as("usr_buyer_1");
    const o = await db.createOrder({ sellerId: "sel_01", itemSummary: item, quantity: 1, unitPrice: 10_000, currency: "NGN", deliveryDeadline: "", rail: "bank_transfer" });
    as("sel_01"); await db.acceptRequest(o.id);
    as("usr_buyer_1"); await db.depositFunds(o.id, { deliveryCity: "Lagos", rail: "bank_transfer" });
    return o.id;
  }
  const holders = async (id: string) => { const r: string[] = []; for (const a of ["usr_agent_1", "usr_agent_2", "usr_agent_3"]) { as(a); if ((await db.listDeliveryOffers()).some((o) => o.orderId === id)) r.push(a); } return r; };

  it("seller_selects offers ONLY the chosen agent; an ineligible pick is refused; a decline lets the seller choose again", async () => {
    const id = await approvedOrder("Selects A");
    as("sel_01"); await rejects(db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays", selectionMode: "seller_selects", selectedAgentId: "usr_agent_3" }), /isn't eligible/); // Abuja van agent
    await rejects(db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays", selectionMode: "seller_selects" }), /Choose a transporter/);
    const r = await db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays", selectionMode: "seller_selects", selectedAgentId: "usr_agent_2" });
    expect(r.order.deliverySelectionMode).toBe("seller_selects"); expect(r.order.selectedDeliveryAgentName).toBe("Amaka O.");
    expect(await holders(id)).toEqual(["usr_agent_2"]);                                         // nobody else is offered the job
    as("usr_agent_2"); expect((await db.declineDelivery(id)).nextAgentOffered).toBe(false);     // no queue behind them
    as("sel_01"); await rejects(db.selectDeliveryAgent(id, { mode: "seller_selects", agentId: "usr_agent_3" }), /isn't eligible/);
    await db.selectDeliveryAgent(id, { mode: "seller_selects", agentId: "usr_agent_1" });
    expect(await holders(id)).toEqual(["usr_agent_1"]);
    as("sel_01"); await rejects(db.selectDeliveryAgent(id, { mode: "tes_auto" }), /currently being offered/);   // live offer: wait
    as("usr_agent_1"); await db.acceptDelivery(id);
    as("sel_01"); await rejects(db.selectDeliveryAgent(id, { mode: "tes_auto" }), /already accepted|before the order is picked up/);
  });

  it("buyer_seller_agree: nothing is offered until BOTH agree; a decline sends it back to the seller", async () => {
    const id = await approvedOrder("Agree B");
    as("sel_01"); const r = await db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays", selectionMode: "buyer_seller_agree", selectedAgentId: "usr_agent_1" });
    expect(r.order.deliveryAgentAgreedBySeller).toBe(true); expect(r.order.deliveryAgentAgreedByBuyer).toBe(false);
    expect(await holders(id)).toEqual([]);                                                       // held until the buyer answers
    as("usr_buyer_2"); await rejects(db.agreeDeliveryAgent(id, true), /Only the buyer/);
    as("usr_buyer_1"); expect((await db.agreeDeliveryAgent(id, false)).outcome).toBe("declined");
    as("sel_01"); expect((await db.getOrder(id))!.selectedDeliveryAgentId).toBeNull();
    await db.selectDeliveryAgent(id, { mode: "buyer_seller_agree", agentId: "usr_agent_2" });
    as("usr_buyer_1"); expect((await db.agreeDeliveryAgent(id, true)).outcome).toBe("offered");
    await rejects(db.agreeDeliveryAgent(id, true), /already agreed|no transporter waiting/);
    expect(await holders(id)).toEqual(["usr_agent_2"]);
    as("usr_buyer_1"); const o = (await db.getOrder(id))!; expect(o.deliveryAgentAgreedByBuyer && o.deliveryAgentAgreedBySeller).toBe(true);
  });

  it("tes_recommended: the seller sees ranked suggestions, can accept one, or allow automatic assignment", async () => {
    const id = await approvedOrder("Recommend C");
    as("sel_01"); await db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays", selectionMode: "tes_auto" });   // funds it first
    as("usr_buyer_1"); await rejects(db.listDeliveryCandidates(id), /Only the seller/);
    as("sel_01"); const cands = await db.listDeliveryCandidates(id);
    expect(cands.map((c) => c.rank)).toEqual([1, 2]); expect(cands[0]!.score).toBeGreaterThan(cands[1]!.score);
    const live = await holders(id); as(live[0]!); await db.declineDelivery(id); as(live[0] === "usr_agent_1" ? "usr_agent_2" : "usr_agent_1"); await db.declineDelivery(id);  // everyone declined
    as("sel_01"); await db.selectDeliveryAgent(id, { mode: "tes_recommended", agentId: cands[1]!.agentId });
    expect(await holders(id)).toEqual([cands[1]!.agentId]);
    as("sel_01"); expect((await db.getOrder(id))!.deliverySelectionMode).toBe("tes_recommended");
  });

  it("agent capabilities: delivery off = no offers and not eligible; deal broker off = can't propose deals; at least one must stay on", async () => {
    as("usr_agent_1"); await rejects(db.setAgentCapabilities([]), /at least one/);
    expect(await db.setAgentCapabilities(["deal_broker"])).toEqual(["deal_broker"]);
    const id = await approvedOrder("Caps D");
    as("sel_01"); const r = await db.confirmDeposit(id, { deliveryMode: "bike", feePayer: "seller_pays", selectionMode: "tes_auto" });
    expect(r.agentsOffered).toBe(1);                                                              // only Amaka is still eligible
    expect(await holders(id)).toEqual(["usr_agent_2"]);
    as("usr_agent_1"); await db.setAgentCapabilities(["delivery"]);
    await rejects(db.createDeal({ buyerEmail: "chidinma@demo.tes", sellerId: "sel_01", itemSummary: "x", estimatedValue: 1000, currency: "NGN", commissionPct: 2 }), /Deal broker/);
    await db.setAgentCapabilities(["deal_broker", "delivery"]);
  });
});
