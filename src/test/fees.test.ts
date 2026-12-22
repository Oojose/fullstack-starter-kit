import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { allocateContract } from "../shared/allocation";
import { DEFAULT_SERVICE_CHARGE_PCT, buildReceipts, buildSourcingRefundReceipts, receiptAddsUp, serviceChargeSummary, formatPct, type ReceiptInput } from "../shared/fees";
import type { FeePayer } from "../shared/settlement";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const PARTIES = { buyerId: "b", sellerId: "s", deliveryAgentId: "d", dealAgentId: "a" };

function receiptsFor(o: { value: number; fee: number; payer: FeePayer; bps: number; dealAgentBps?: number; waiver?: boolean; hasDeal?: boolean; hasDelivery?: boolean }) {
  const hasDeal = o.hasDeal ?? false, hasDelivery = o.hasDelivery ?? true;
  const allocation = allocateContract({ dealValueMinor: o.value, deliveryFeeMinor: o.fee, feePayer: o.payer, platformBps: o.bps, dealAgentBps: o.dealAgentBps, hasDealAgent: hasDeal, hasDeliveryAgent: hasDelivery });
  const input: ReceiptInput = {
    dealValueMinor: o.value, deliveryFeeMinor: o.fee, feePayer: o.payer, commissionBps: o.bps, dealAgentBps: o.dealAgentBps, feeWaiver: o.waiver ? "first_deal" : null, allocation,
    parties: { ...PARTIES, deliveryAgentId: hasDelivery ? "d" : null, dealAgentId: hasDeal ? "a" : null },
  };
  return { allocation, receipts: buildReceipts(input) };
}

describe("receipts", () => {
  it("itemise a normal order: 5% service charge comes off the seller, the buyer pays no TES fee", () => {
    const { receipts } = receiptsFor({ value: 100_000_00, fee: 2_000_00, payer: "seller_pays", bps: 500 });
    const buyer = receipts.find((r) => r.role === "buyer")!, seller = receipts.find((r) => r.role === "seller")!;
    expect(buyer.totalMinor).toBe(100_000_00);
    expect(buyer.lines.find((l) => l.key === "service_charge")?.kind).toBe("info");
    expect(seller.lines.find((l) => l.key === "service_charge")?.amountMinor).toBe(5_000_00);
    expect(seller.lines.find((l) => l.key === "delivery_share")?.amountMinor).toBe(2_000_00);
    expect(seller.totalMinor).toBe(100_000_00 - 5_000_00 - 2_000_00);
  });

  it("a first deal shows a free service charge and the seller keeps the full amount less delivery", () => {
    const { receipts } = receiptsFor({ value: 50_000_00, fee: 1_000_00, payer: "seller_pays", bps: 0, waiver: true });
    const seller = receipts.find((r) => r.role === "seller")!;
    const line = seller.lines.find((l) => l.key === "service_charge")!;
    expect(line.amountMinor).toBe(0);
    expect(line.note).toContain("first deal");
    expect(seller.totalMinor).toBe(49_000_00);
  });

  it("the buyer's share of delivery is on the buyer's receipt and the total includes it", () => {
    // 1,001.00 split in two: the buyer gets the rounded-down half (500.50), the seller the rest.
    const { receipts } = receiptsFor({ value: 10_000_00, fee: 1_001_00, payer: "split", bps: 500 });
    const buyer = receipts.find((r) => r.role === "buyer")!;
    expect(buyer.lines.find((l) => l.key === "delivery_share")?.amountMinor).toBe(500_50);
    expect(buyer.totalMinor).toBe(10_000_00 + 500_50);
  });

  it("only parties who earn something get a receipt", () => {
    expect(receiptsFor({ value: 10_000_00, fee: 500_00, payer: "seller_pays", bps: 500, hasDelivery: false }).receipts.map((r) => r.role)).toEqual(["buyer", "seller"]);
    expect(receiptsFor({ value: 10_000_00, fee: 500_00, payer: "seller_pays", bps: 500, hasDeal: true, dealAgentBps: 200 }).receipts.map((r) => r.role)).toEqual(["buyer", "seller", "delivery_agent", "deal_agent"]);
  });

  it("every receipt adds up, and the money across all receipts matches the ledger (fuzzed, 3000 orders)", () => {
    let seed = 20261103;
    const rnd = (n: number) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed % n; };
    const payers: FeePayer[] = ["seller_pays", "buyer_pays", "split", "platform_absorbs"];
    for (let n = 0; n < 3000; n++) {
      const value = 1_000 + rnd(500_000_00), fee = rnd(Math.min(value, 5_000_00)), bps = rnd(3) === 0 ? 0 : rnd(1500);
      const hasDeal = rnd(2) === 0, hasDelivery = rnd(4) !== 0;
      let result;
      try { result = receiptsFor({ value, fee, payer: payers[rnd(4)]!, bps, hasDeal, hasDelivery, dealAgentBps: rnd(500), waiver: bps === 0 && rnd(2) === 0 }); }
      catch { continue; } // allocation refuses impossible orders (e.g. fee + commission above the deal value); nothing is issued for those
      for (const r of result.receipts) expect(receiptAddsUp(r)).toBe(true);
      const received = result.receipts.filter((r) => r.role !== "buyer").reduce((s, r) => s + r.totalMinor, 0);
      const platform = result.allocation.lines.filter((l) => l.role === "platform").reduce((s, l) => s + l.amountMinor, 0);
      const buyerPaid = result.receipts.find((r) => r.role === "buyer")!.totalMinor;
      expect(buyerPaid).toBe(result.allocation.escrowMinor);
      expect(received + platform).toBe(result.allocation.escrowMinor);
    }
  });
});

describe("sourcing refund receipts", () => {
  it("accounts for the client refund, Sourcer share and completed transporter fee", () => {
    const receipts = buildSourcingRefundReceipts({
      escrowMinor: 10_000, sourcerMinor: 5_000, deliveryAgentMinor: 2_000, clientMinor: 3_000,
      parties: { clientId: "client", sourcerId: "sourcer", deliveryAgentId: "transporter" },
    });
    expect(receipts.map((r) => r.role)).toEqual(["client", "sourcer", "delivery_agent"]);
    for (const receipt of receipts) expect(receiptAddsUp(receipt)).toBe(true);
    expect(receipts.find((r) => r.role === "client")?.totalMinor).toBe(7_000);
    expect(receipts.find((r) => r.role === "sourcer")?.totalMinor).toBe(5_000);
    expect(receipts.find((r) => r.role === "delivery_agent")?.totalMinor).toBe(2_000);
  });
  it("rejects refund receipt allocations that do not conserve the escrow", () => {
    expect(() => buildSourcingRefundReceipts({
      escrowMinor: 10_000, sourcerMinor: 5_000, deliveryAgentMinor: 2_000, clientMinor: 2_999,
      parties: { clientId: "client", sourcerId: "sourcer", deliveryAgentId: "transporter" },
    })).toThrow(/do not conserve/);
  });
});

describe("service charge wording", () => {
  it("uses a zero-rate fail-safe during the pilot", () => expect(DEFAULT_SERVICE_CHARGE_PCT).toBe(0));
  it("says plainly when it is free and when it is not", () => {
    expect(serviceChargeSummary({ commissionPct: 5, firstDealFree: true })).toContain("first deal is free");
    const paid = serviceChargeSummary({ commissionPct: 2.5, firstDealFree: false });
    expect(paid).toContain("2.5%");
    expect(paid).toContain("only when the deal completes");
  });
  it("formats basis points", () => {
    expect(formatPct(500)).toBe("5%");
    expect(formatPct(250)).toBe("2.5%");
    expect(formatPct(0)).toBe("0%");
  });
});

describe("the first-deal rule in the database", () => {
  const sql = read("../../supabase/migrations/20261103090000_service_charge_and_receipts.sql");
  it("is a BEFORE INSERT trigger, so create-order, accept-deal and claimed broadcasts are all covered", () => {
    expect(sql).toMatch(/create trigger orders_first_deal_waiver before insert on orders/);
  });
  it("serialises per seller and does not count cancelled, rejected or refunded orders as using the waiver", () => {
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("'DRAFT', 'REJECTED', 'CANCELLED', 'REFUNDED'");
  });
  it("receipts are readable only by their owner and writable only by the server", () => {
    expect(sql).toContain("alter table receipts enable row level security");
    expect(sql).toContain("using (user_id = (select auth.uid()))");
    expect(sql).toContain("revoke insert, update, delete on receipts from authenticated");
    expect(sql).toContain("unique (order_id, user_id, role)");
  });
});

describe("money breakdown on the order screen", () => {
  it("explains a free first deal instead of leaving the charge out", async () => {
    const { orderBreakdown } = await import("../lib/breakdown");
    const order = { total: 1000, deliveryFee: 0, feePayer: "seller_pays", platformCommissionPct: 0, feeWaiver: "first_deal", agentId: null, dealAgentId: null } as never;
    const b = orderBreakdown(order)!;
    expect(b.lines.find((l) => l.key === "platform")?.note).toContain("Free");
    expect(b.totalMinor).toBe(100_000);
  });
});

describe("the 3.55% rate", () => {
  it("is exact in basis points and conserves money", () => {
    expect(Math.round(DEFAULT_SERVICE_CHARGE_PCT * 100)).toBe(355);
    const { receipts, allocation } = receiptsFor({ value: 100_000_00, fee: 0, payer: "seller_pays", bps: 355 });
    expect(receipts.find((r) => r.role === "seller")!.lines.find((l) => l.key === "service_charge")!.amountMinor).toBe(3_550_00);
    expect(allocation.lines.find((l) => l.role === "platform")!.amountMinor).toBe(3_550_00);
    expect(formatPct(355)).toBe("3.55%");
  });
});
