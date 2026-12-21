import { describe, expect, it } from "vitest";
import { assertFeeShareSettled, feeShareStatus, feeShares } from "./feeShare";

describe("EscrowPay delivery-fee shares", () => {
  it("requires the seller's separate payment when the seller pays", () => {
    expect(feeShares(1001, "seller_pays")).toEqual({ buyerMinor: 0, sellerMinor: 1001, platformMinor: 0 });
    expect(feeShareStatus({ feeMinor: 1001, payer: "seller_pays", paidAt: null })).toEqual({ dueMinor: 1001, status: "unpaid" });
    expect(() => assertFeeShareSettled({ feeMinor: 1001, payer: "seller_pays", paidAt: null }, "ship")).toThrow(/delivery-fee shares/);
  });

  it("requires the buyer's separate payment when the buyer pays", () => {
    expect(feeShares(1001, "buyer_pays")).toEqual({ buyerMinor: 1001, sellerMinor: 0, platformMinor: 0 });
    expect(feeShareStatus({ feeMinor: 1001, payer: "buyer_pays", paidAt: "2026-12-21T00:00:00.000Z" })).toEqual({ dueMinor: 1001, status: "paid" });
  });

  it("requires both payer transactions for a split fee and conserves odd minor units", () => {
    expect(feeShares(1001, "split")).toEqual({ buyerMinor: 500, sellerMinor: 501, platformMinor: 0 });
    expect(feeShareStatus({ feeMinor: 1001, payer: "split", paidAt: null })).toEqual({ dueMinor: 1001, status: "unpaid" });
  });

  it("fails closed for platform-absorbed delivery until a platform payment is configured", () => {
    expect(feeShares(1001, "platform_absorbs")).toEqual({ buyerMinor: 0, sellerMinor: 0, platformMinor: 1001 });
    expect(feeShareStatus({ feeMinor: 1001, payer: "platform_absorbs", paidAt: null })).toEqual({ dueMinor: 1001, status: "unpaid" });
  });

  it("does not require a fee payment when the delivery fee is zero", () => {
    expect(feeShareStatus({ feeMinor: 0, payer: "seller_pays", paidAt: null })).toEqual({ dueMinor: 0, status: "not_required" });
  });
});
