import { describe, it, expect } from "vitest";
import { orderBreakdown, orderStage, sourcingBreakdown, sourcingStage } from "../../src/lib/breakdown";

const order = (o: Record<string, unknown> = {}) => ({ id: "o", buyerId: "b", buyerName: "B", sellerId: "s", sellerName: "S", agentId: "a", status: "FUNDED", total: 100_000, currency: "NGN", deliveryDeadline: null, riskState: "normal", itemSummary: "x", createdAt: "2026-10-01", deliveryFee: 1_000, feePayer: "buyer_pays", platformCommissionPct: 5, ...o }) as never;
const sum = (b: { lines: { amountMinor: number }[] }) => b.lines.reduce((t, l) => t + l.amountMinor, 0);

describe("order financial breakdown (spec §44)", () => {
  it("is null until the contract is set (no delivery fee yet)", () => { expect(orderBreakdown(order({ deliveryFee: null }))).toBeNull(); });
  it("shows seller, delivery agent and TES fee, and the lines add up to exactly what the buyer pays in", () => {
    const b = orderBreakdown(order())!; expect(b.lines.map((l) => l.key)).toEqual(["seller", "delivery_agent", "platform"]);
    expect(sum(b)).toBe(b.totalMinor); expect(b.totalMinor).toBe(10_000_000 + 100_000);                        // buyer_pays: deal value + fee
    expect(b.lines.find((l) => l.key === "seller")!.amountMinor).toBe(9_500_000);
  });
  it("includes the deal agent's commission only when there is a deal agent", () => {
    const b = orderBreakdown(order({ dealAgentId: "d", dealCommissionPct: 2 }))!; expect(b.lines.find((l) => l.key === "deal_agent")!.amountMinor).toBe(200_000); expect(sum(b)).toBe(b.totalMinor);
    expect(orderBreakdown(order())!.lines.some((l) => l.key === "deal_agent")).toBe(false);
  });
  it("before a delivery agent accepts, the delivery line says so instead of silently vanishing", () => {
    const b = orderBreakdown(order({ agentId: null }))!; expect(b.lines.find((l) => l.key === "delivery_agent")).toMatchObject({ amountMinor: 0, note: "Assigned when an agent accepts" });
  });
  it("maps the order to the right settlement stage", () => {
    expect(orderStage(order({ status: "SUBMITTED" }))).toBe("awaiting_funding"); expect(orderStage(order({ status: "SHIPPED" }))).toBe("in_escrow");
    expect(orderStage(order({ status: "DELIVERED_PENDING_REVIEW" }))).toBe("awaiting_receipt");
    expect(orderStage(order({ status: "DELIVERED_PENDING_REVIEW", receiptConfirmedAt: "2026-10-02" }))).toBe("settlement_ready");           // no inspection agreed → releases now
    expect(orderStage(order({ status: "DELIVERED_PENDING_REVIEW", receiptConfirmedAt: "x", inspectionBuyerAgreedAt: "x", inspectionSellerAgreedAt: "y" }))).toBe("inspection_period");
    expect(orderStage(order({ status: "SETTLED" }))).toBe("settled"); expect(orderStage(order({ status: "DISPUTED" }))).toBe("disputed"); expect(orderStage(order({ status: "REFUNDED" }))).toBe("refunded");
  });
});
describe("sourcing breakdown", () => {
  const q = { quotedGoodsMinor: 8_000_000, quotedSourcerFeeMinor: 500_000, quotedDeliveryFeeMinor: 200_000, quotedPlatformFeeMinor: 0, actualGoodsMinor: null };
  it("shows the approved total and no refund before anything is bought", () => { const b = sourcingBreakdown(q)!; expect(b.totalMinor).toBe(8_700_000); expect(b.refundableMinor).toBe(0); });
  it("after purchase the saving is shown as refundable and the goods line uses the ACTUAL cost", () => {
    const b = sourcingBreakdown({ ...q, actualGoodsMinor: 7_500_000 })!; expect(b.refundableMinor).toBe(500_000); expect(b.lines[0]!.amountMinor).toBe(7_500_000);
  });
  it("is null before a quote is approved", () => { expect(sourcingBreakdown({ ...q, quotedGoodsMinor: 0, quotedSourcerFeeMinor: 0, quotedDeliveryFeeMinor: 0 })).toBeNull(); });
  it("maps sourcing statuses to stages", () => {
    expect(sourcingStage("FUNDED")).toBe("in_escrow"); expect(sourcingStage("DELIVERED_PENDING_RECEIPT")).toBe("awaiting_receipt");
    expect(sourcingStage("CLOSED")).toBe("settled"); expect(sourcingStage("REFUNDED")).toBe("refunded"); expect(sourcingStage("QUOTE_READY")).toBe("awaiting_funding");
  });
});
