import { describe, it, expect } from "vitest";
import { buildDisputeReceipts, buildSourcingReceipts, buildSourcingRefundReceipts, receiptAddsUp, receiptTotalLabel, type ReceiptDraft } from "../shared/fees";
import { allocateDisputeResolution } from "../shared/settlement";
import { allocateSourcingSettlement, allocateSourcingDispute } from "../shared/sourcingSettlement";

const by = (rs: ReceiptDraft[], role: string) => rs.find((r) => r.role === role);
const parties = { buyerId: "b", sellerId: "s", deliveryAgentId: "a" };

describe("dispute receipts", () => {
  const escrow = 1_000_000, commissionBps = 355;
  const make = (sellerBps: number, agent = true) => {
    const allocation = allocateDisputeResolution({ escrowMinor: escrow, deliveryFeeMinor: agent ? 50_000 : 0, sellerBps, commissionBps });
    return { allocation, receipts: buildDisputeReceipts({ escrowMinor: escrow, allocation, commissionBps, parties: { ...parties, deliveryAgentId: agent ? "a" : null } }) };
  };
  it("a split decision gives each side an itemised receipt that adds up", () => {
    const { allocation: a, receipts } = make(6000);
    for (const r of receipts) expect(receiptAddsUp(r)).toBe(true);
    expect(by(receipts, "buyer")!.totalMinor).toBe(escrow - a.buyerMinor);
    expect(by(receipts, "seller")!.totalMinor).toBe(a.sellerMinor);
    expect(by(receipts, "delivery_agent")!.totalMinor).toBe(a.agentMinor);
  });
  it("what the buyer is out of pocket equals what the others received plus the service charge", () => {
    for (const bps of [0, 1, 2500, 5000, 9999, 10000]) {
      const { allocation: a, receipts } = make(bps);
      const received = receipts.filter((r) => r.role !== "buyer").reduce((s, r) => s + r.totalMinor, 0);
      expect(by(receipts, "buyer")!.totalMinor).toBe(received + a.platformMinor);
    }
  });
  it("a full refund shows the buyer paid and got it all back, with no seller or service-charge line", () => {
    const { receipts } = make(0);
    expect(by(receipts, "buyer")!.totalMinor).toBe(50_000);   // only the delivery fee, which the transporter still earned
    expect(by(receipts, "seller")).toBeUndefined();
  });
  it("no transporter, no transporter receipt", () => expect(by(make(5000, false).receipts, "delivery_agent")).toBeUndefined());
  it("the buyer's bottom line is labelled net cost when something came back", () => expect(by(make(5000).receipts, "buyer")!.totalLabel).toBe("Net cost to you"));
});

describe("sourcing completion receipts", () => {
  const input = { quotedGoodsMinor: 500_000, actualGoodsMinor: 450_000, sourcerFeeMinor: 40_000, deliveryFeeMinor: 30_000, platformFeeMinor: 15_000 };
  for (const hasDeliveryAgent of [true, false]) {
    it(`adds up and matches the settlement (${hasDeliveryAgent ? "transporter" : "Sourcer delivers"})`, () => {
      const a = allocateSourcingSettlement({ ...input, hasDeliveryAgent });
      const rs = buildSourcingReceipts({ actualGoodsMinor: input.actualGoodsMinor, savingMinor: a.savingMinor, sourcerFeeMinor: input.sourcerFeeMinor, deliveryFeeMinor: input.deliveryFeeMinor, platformFeeMinor: input.platformFeeMinor, hasDeliveryAgent, parties: { clientId: "c", sourcerId: "so", deliveryAgentId: "a" } });
      for (const r of rs) expect(receiptAddsUp(r)).toBe(true);
      expect(by(rs, "client")!.totalMinor).toBe(a.escrowMinor - a.savingMinor);
      expect(by(rs, "sourcer")!.totalMinor).toBe(a.lines.find((l) => l.role === "sourcer")!.amountMinor);
      expect(by(rs, "delivery_agent") !== undefined).toBe(hasDeliveryAgent);
    });
  }
  it("shows the saving as information, not as money in or out", () => {
    const rs = buildSourcingReceipts({ ...input, savingMinor: 50_000, hasDeliveryAgent: false, parties: { clientId: "c", sourcerId: "so" } });
    expect(by(rs, "client")!.lines.find((l) => l.key === "saving")!.kind).toBe("info");
  });
});

describe("sourcing dispute and refund receipts", () => {
  it("a decision splits the escrow and both receipts add up", () => {
    const a = allocateSourcingDispute({ escrowMinor: 600_000, sourcerPercent: 35 });
    const rs = buildSourcingRefundReceipts({ escrowMinor: 600_000, sourcerMinor: a.sourcerMinor, clientMinor: a.clientMinor, parties: { clientId: "c", sourcerId: "so" } });
    for (const r of rs) expect(receiptAddsUp(r)).toBe(true);
    expect(by(rs, "client")!.totalMinor).toBe(600_000 - a.clientMinor);
    expect(by(rs, "sourcer")!.totalMinor).toBe(a.sourcerMinor);
  });
  it("a full refund costs the client nothing and the Sourcer gets no receipt", () => {
    const rs = buildSourcingRefundReceipts({ escrowMinor: 600_000, sourcerMinor: 0, clientMinor: 600_000, parties: { clientId: "c", sourcerId: "so" } });
    expect(rs).toHaveLength(1); expect(rs[0]!.totalMinor).toBe(0); expect(receiptAddsUp(rs[0]!)).toBe(true);
  });
});

describe("labels", () => {
  it("unchanged for ordinary receipts", () => { expect(receiptTotalLabel("buyer")).toBe("Total paid"); expect(receiptTotalLabel("seller")).toBe("Paid to your TES balance"); expect(receiptTotalLabel("sourcer")).toBe("Paid to your TES balance"); });
});
