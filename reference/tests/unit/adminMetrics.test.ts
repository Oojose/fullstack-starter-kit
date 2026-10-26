import { describe, it, expect } from "vitest";
import { periodRange, previousRange, computeOverview, computeLeaderboard, computeSeries, defaultBucket, changePct, type MData } from "../../src/lib/adminMetrics";

const iso = (s: string) => new Date(s).toISOString();
const NOW = new Date("2026-10-22T12:00:00");
const data = (): MData => ({
  users: [
    { id: "b1", name: "Alice", role: "buyer", createdAt: iso("2026-10-21T09:00:00"), verification: "unverified" },
    { id: "s1", name: "Bob Farms", role: "seller", createdAt: iso("2026-09-01T09:00:00"), verification: "verified" },
    { id: "t1", name: "Dee", role: "agent", createdAt: iso("2026-09-01T09:00:00"), verification: "pending" },
    { id: "z1", name: "Zed", role: "sourcer", createdAt: iso("2026-09-01T09:00:00"), verification: "suspended" },
  ],
  orders: [
    { id: "o1", buyerId: "b1", sellerId: "s1", agentId: "t1", status: "SETTLED", total: 100, currency: "NGN", createdAt: iso("2026-10-22T08:00:00"), deliveredAt: iso("2026-10-22T10:00:00"), deliveryFee: 10 },
    { id: "o2", buyerId: "b1", sellerId: "s1", agentId: null, status: "SETTLED", total: 300, currency: "NGN", createdAt: iso("2026-10-22T09:00:00") },
    { id: "o3", buyerId: "b1", sellerId: "s1", agentId: null, status: "CANCELLED", total: 50, currency: "NGN", createdAt: iso("2026-10-22T09:30:00") },
    { id: "o4", buyerId: "b1", sellerId: "s1", agentId: null, status: "DISPUTED", total: 70, currency: "NGN", createdAt: iso("2026-10-22T10:00:00") },
    { id: "o5", buyerId: "b1", sellerId: "s1", agentId: null, status: "FUNDED", total: 20, currency: "USD", createdAt: iso("2026-10-22T10:30:00") },
  ],
  sourcing: [{ id: "r1", clientId: "b1", sourcerId: "z1", status: "SETTLED", createdAt: iso("2026-10-22T08:00:00"), updatedAt: iso("2026-10-22T09:00:00"), currency: "NGN", quotedSourcerFeeMinor: 5000 }],
  ledger: [
    { account: "platform_revenue", entryType: "platform_fee", direction: "credit", amountMinor: 500, currency: "NGN", createdAt: iso("2026-10-22T10:00:00") },
    { account: "escrow:o4", entryType: "buyer_funding", direction: "credit", amountMinor: 7000, currency: "NGN", createdAt: iso("2026-10-22T10:00:00") },
  ],
  withdrawals: [{ userId: "s1", amountMinor: 1000, currency: "NGN", status: "processing", requestedAt: iso("2026-10-20T10:00:00") }],
  activity: [{ userId: "b1", at: iso("2026-10-22T08:00:00") }, { userId: "s1", at: iso("2026-10-20T08:00:00") }, { userId: "t1", at: iso("2026-09-30T08:00:00") }],
  openAccountRequests: 2,
});

describe("periods", () => {
  it("today / yesterday / this week (Monday start) / quarter", () => {
    expect(periodRange("today", NOW).from.getDate()).toBe(22);
    expect(periodRange("yesterday", NOW).to.getDate()).toBe(22);
    expect(periodRange("week", NOW).from.getDate()).toBe(19);              // Mon 19 Oct 2026
    expect(periodRange("quarter", NOW).from.getMonth()).toBe(9);
    expect(periodRange("last7", NOW).from.getDate()).toBe(16);
  });
  it("custom ranges include the last day and are validated", () => {
    const r = periodRange("custom", NOW, { from: "2026-10-01", to: "2026-10-03" });
    expect((r.to.getTime() - r.from.getTime()) / 86_400_000).toBe(3);
    expect(() => periodRange("custom", NOW, { from: "2026-10-05", to: "2026-10-01" })).toThrow();
    expect(() => periodRange("custom", NOW)).toThrow();
  });
  it("previous range has equal length and abuts the current one", () => {
    const r = periodRange("last7", NOW); const p = previousRange(r);
    expect(p.to.getTime()).toBe(r.from.getTime()); expect(r.to.getTime() - r.from.getTime()).toBe(p.to.getTime() - p.from.getTime());
  });
});

describe("overview", () => {
  const o = computeOverview(data(), periodRange("today", NOW), NOW);
  it("counts orders by outcome", () => { expect(o.orders).toMatchObject({ total: 5, completed: 2, cancelled: 1, disputed: 1, pending: 1 }); });
  it("GMV excludes cancelled/unfunded orders and never mixes currencies", () => {
    expect(o.orders.gmvMinor).toEqual({ NGN: 47000, USD: 2000 }); expect(o.orders.avgValueMinor.NGN).toBe(15667);
  });
  it("revenue is what the platform kept (ledger), not GMV", () => { expect(o.money.platformRevenueMinor).toEqual({ NGN: 500 }); });
  it("escrow, payouts and delivery time come from real records", () => {
    expect(o.money.heldInEscrowMinor).toEqual({ NGN: 7000 });
    expect(o.money.outstandingPayoutsMinor).toEqual({ NGN: 1000 }); expect(o.orders.avgDeliveryHours).toBe(2);
  });
  it("active users use meaningful events and DAU ⊂ WAU ⊂ MAU", () => {
    expect(o.users.dau).toBe(1); expect(o.users.wau).toBe(2); expect(o.users.mau).toBe(3); expect(o.users.activeInPeriod).toBe(1);
    expect(o.users.dau).toBeLessThanOrEqual(o.users.wau); expect(o.users.wau).toBeLessThanOrEqual(o.users.mau);
  });
  it("users are not 'active' just by registering", () => { expect(o.users.registered).toBe(4); expect(o.users.newInPeriod).toBe(0); expect(o.users.activeInPeriod).toBeLessThan(o.users.registered); });
  it("verification, suspension and review queue", () => {
    expect(o.users.verifiedByRole).toEqual({ seller: 1 }); expect(o.users.suspended).toBe(1); expect(o.attention.accountsAwaitingReview).toBe(1); expect(o.attention.openAccountRequests).toBe(2);
  });
  it("sourcing counts", () => { expect(o.sourcing).toMatchObject({ total: 1, accepted: 1, completed: 1 }); });
});

describe("leaderboards state what they rank by", () => {
  const r = periodRange("today", NOW);
  it("buyers rank by completed spending, per currency", () => {
    const rows = computeLeaderboard("buyer", data(), r);
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ userId: "b1", currency: "NGN", rankValue: 40000 });
    expect(rows[0]!.rankMetric).toContain("completed spending"); expect(rows[0]!.stats.completedOrders).toBe(2); expect(rows[0]!.stats.conversionPct).toBe(50);
  });
  it("sellers need completed sales; transporters rank by delivery fees on delivered orders", () => {
    expect(computeLeaderboard("seller", data(), r)[0]!.stats.cancelled).toBe(1);
    const t = computeLeaderboard("agent", data(), r)[0]!; expect(t.rankValue).toBe(1000); expect(t.stats.delivered).toBe(1);
  });
  it("sourcers rank by agreed fees on COMPLETED requests only", () => {
    const rows = computeLeaderboard("sourcer", data(), r); expect(rows[0]).toMatchObject({ userId: "z1", rankValue: 5000 }); expect(rows[0]!.stats.successPct).toBe(100);
  });
  it("respects the limit and the period", () => { expect(computeLeaderboard("buyer", data(), periodRange("yesterday", NOW))).toHaveLength(0); });
});

describe("series", () => {
  it("buckets by day and keeps money in one currency", () => {
    const r = periodRange("last7", NOW);
    expect(computeSeries("orders", data(), r, "day")).toEqual([{ bucket: expect.any(String), value: 5 }]);
    expect(computeSeries("gmv", data(), r, "day", "USD")[0]!.value).toBe(2000);
    expect(computeSeries("gmv", data(), r, "day", "NGN")[0]!.value).toBe(47000);
  });
  it("picks a sensible default bucket", () => { expect(defaultBucket(periodRange("last30", NOW))).toBe("day"); expect(defaultBucket(periodRange("year", NOW))).toBe("month"); });
  it("change percentage", () => { expect(changePct(150, 100)).toBe(50); expect(changePct(5, 0)).toBeNull(); });
});
