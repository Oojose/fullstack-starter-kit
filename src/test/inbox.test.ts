import { describe, it, expect } from "vitest";
import { notificationTarget, dayLabel } from "../features/inbox/target";
const n = (eventType: string, title = "", o: string | null = null, d: string | null = null) => ({ eventType, title, relatedOrderId: o, relatedDealId: d });

describe("where a notification leads", () => {
  it("orders and deals go to themselves, per role", () => {
    expect(notificationTarget(n("order_status_change", "x", "o1"), "buyer")).toBe("/buyer/orders/o1");
    expect(notificationTarget(n("order_status_change", "x", "o1"), "agent")).toBe("/transporter/orders/o1");
    expect(notificationTarget(n("deal", "x", null, "d1"), "agent")).toBe("/transporter/deals/d1");
  });
  it("items without ids go to the matching screen instead of nowhere", () => {
    expect(notificationTarget(n("dispute_opened"), "seller")).toBe("/seller/disputes");
    expect(notificationTarget(n("verification_expiring"), "agent")).toBe("/transporter/verification");
    expect(notificationTarget(n("order_status_change", "Quote received"), "buyer")).toBe("/buyer/sourcing");
    expect(notificationTarget(n("order_status_change", "New request"), "sourcer")).toBe("/sourcer/sourcing");
    expect(notificationTarget(n("order_status_change", "Payout sent"), "seller")).toBe("/seller/wallet");
  });
  it("truly generic notifications have no link, so the UI shows no false 'View'", () => {
    expect(notificationTarget(n("order_status_change", "Welcome"), "buyer")).toBe(null);
  });
});
describe("day groups", () => {
  const now = new Date(2026, 9, 30, 15, 0);
  it("groups by calendar day", () => {
    expect(dayLabel(new Date(2026, 9, 30, 1, 0).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 9, 29, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 9, 26, 12, 0).toISOString(), now)).toBe("This week");
    expect(dayLabel(new Date(2026, 8, 1, 12, 0).toISOString(), now)).toBe("Earlier");
    expect(dayLabel("not a date", now)).toBe("Earlier");
  });
});
