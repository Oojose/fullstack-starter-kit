import { describe, it, expect } from "vitest";
import { feeShares, feeShareStatus, assertFeeShareSettled, type FeePayer } from "../../supabase/functions/_shared/feeShare";
import { allocateSettlement } from "../../supabase/functions/_shared/settlement";

describe("delivery-fee share", () => {
  it("only the buyer's share needs a payment step", () => {
    expect(feeShares(5_000, "seller_pays")).toEqual({ buyerMinor: 0, sellerMinor: 5_000, platformMinor: 0 });
    expect(feeShares(5_000, "buyer_pays")).toEqual({ buyerMinor: 5_000, sellerMinor: 0, platformMinor: 0 });
    expect(feeShares(5_001, "split")).toEqual({ buyerMinor: 2_500, sellerMinor: 2_501, platformMinor: 0 });
    expect(feeShares(5_000, "platform_absorbs")).toEqual({ buyerMinor: 0, sellerMinor: 0, platformMinor: 5_000 });
  });
  it("agrees with the settlement engine on every payer mode (no drift)", () => {
    for (const payer of ["seller_pays", "buyer_pays", "split", "platform_absorbs"] as FeePayer[]) for (const fee of [0, 1, 99, 5_000, 12_345]) {
      const a = allocateSettlement({ dealValueMinor: 100_000, deliveryFeeMinor: fee, feePayer: payer, commissionBps: 500 });
      const s = feeShares(fee, payer);
      expect(a.buyerFeeShareMinor).toBe(s.buyerMinor);
      expect(a.sellerFeeShareMinor).toBe(s.sellerMinor);
    }
  });
  it("reports not_required / unpaid / paid", () => {
    expect(feeShareStatus({ feeMinor: 5_000, payer: "seller_pays", paidAt: null }).status).toBe("not_required");
    expect(feeShareStatus({ feeMinor: 5_000, payer: "buyer_pays", paidAt: null })).toEqual({ dueMinor: 5_000, status: "unpaid" });
    expect(feeShareStatus({ feeMinor: 5_000, payer: "split", paidAt: "2026-10-14T10:00:00Z" })).toEqual({ dueMinor: 2_500, status: "paid" });
  });
  it("blocks shipping and settlement while the buyer's share is unpaid, never otherwise", () => {
    expect(() => assertFeeShareSettled({ feeMinor: 5_000, payer: "buyer_pays", paidAt: null }, "ship")).toThrow(/still owes/);
    expect(() => assertFeeShareSettled({ feeMinor: 5_000, payer: "split", paidAt: null }, "settle")).toThrow(/has not been paid/);
    expect(() => assertFeeShareSettled({ feeMinor: 5_000, payer: "buyer_pays", paidAt: "x" }, "ship")).not.toThrow();
    expect(() => assertFeeShareSettled({ feeMinor: 5_000, payer: "seller_pays", paidAt: null }, "ship")).not.toThrow();
  });
  it("rejects non-integer money", () => { expect(() => feeShares(10.5, "split")).toThrow(/integer/); });
});
