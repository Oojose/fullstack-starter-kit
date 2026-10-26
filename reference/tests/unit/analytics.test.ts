import { describe, it, expect } from "vitest";
import { summarizeOrders, summarizeSourcing } from "../../src/lib/analytics";

const o = (over: Record<string, unknown>) => ({ id: "x", buyerId: "b", buyerName: "Buyer Co", sellerId: "s", sellerName: "Seller Co", agentId: null, status: "SETTLED", total: 100_000, currency: "NGN", deliveryDeadline: null, riskState: "normal", itemSummary: "i", createdAt: "2026-10-05", ...over }) as never;
const now = new Date("2026-10-15T00:00:00Z");

describe("summarizeOrders", () => {
  const orders = [o({ total: 100_000 }), o({ total: 300_000, createdAt: "2026-09-12", sellerName: "Big Farm" }), o({ status: "DISPUTED", total: 50_000 }), o({ status: "REFUNDED", total: 20_000 }), o({ status: "CANCELLED", total: 999_999 }), o({ status: "SHIPPED", total: 70_000 })];
  it("buckets orders by what actually happened to them", () => {
    const s = summarizeOrders(orders, "buyer", now);
    expect(s).toMatchObject({ total: 6, settled: 2, disputed: 1, refunded: 1, cancelled: 1, open: 1, valueSettled: 400_000, avgSettledValue: 200_000 });
  });
  it("dispute rate counts only orders that have finished, never open ones", () => { expect(summarizeOrders(orders, "buyer", now).disputeRate).toBeCloseTo(0.5, 5); });
  it("returns null (not 0%) when nothing has finished yet", () => { expect(summarizeOrders([o({ status: "SHIPPED" })], "buyer", now).disputeRate).toBeNull(); });
  it("builds a fixed 6-month series ending this month; cancelled orders never count", () => {
    const m = summarizeOrders(orders, "buyer", now).months; expect(m).toHaveLength(6); expect(m[5]!.key).toBe("2026-10"); expect(m[4]!.key).toBe("2026-09");
    expect(m[5]!.count).toBe(4); expect(m[4]!.value).toBe(300_000);
  });
  it("a seller's counterparties are buyers; a buyer's are sellers; ranked by value", () => {
    expect(summarizeOrders(orders, "buyer", now).counterparties[0]).toMatchObject({ name: "Big Farm", value: 300_000 });
    expect(summarizeOrders(orders, "seller", now).counterparties[0]!.name).toBe("Buyer Co");
  });
  it("an agent's numbers are their delivery fees, not the goods' value", () => {
    const s = summarizeOrders([o({ deliveryFee: 1_500 }), o({ deliveryFee: 2_500 })], "agent", now); expect(s.valueSettled).toBe(4_000);
  });
  it("never adds different currencies together — it uses the most common and reports the rest", () => {
    const s = summarizeOrders([o({}), o({}), o({ currency: "USD", total: 5_000_000 })], "buyer", now);
    expect(s.currency).toBe("NGN"); expect(s.otherCurrencyOrders).toBe(1); expect(s.valueSettled).toBe(200_000);
  });
  it("handles no orders at all", () => { expect(summarizeOrders([], "buyer", now)).toMatchObject({ total: 0, valueSettled: 0, avgSettledValue: 0, disputeRate: null }); });
});
describe("summarizeSourcing", () => {
  it("completion rate is completed ÷ (completed + refunded); declined requests don't count against anyone", () => {
    const s = summarizeSourcing([{ status: "CLOSED" }, { status: "CLOSED" }, { status: "REFUNDED" }, { status: "REJECTED" }, { status: "FUNDED" }]);
    expect(s).toMatchObject({ total: 5, completed: 2, refunded: 1, declined: 1, active: 1 }); expect(s.completionRate).toBeCloseTo(2 / 3, 5);
  });
});
