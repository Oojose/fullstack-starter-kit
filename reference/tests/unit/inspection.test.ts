import { describe, it, expect } from "vitest";
import {
  recordInspectionAgreement, withdrawInspectionAgreement, isInspectionActive, contractSettlementClause,
  decideOnReceipt, evaluateRelease, canRaiseDispute, INSPECTION_HOURS,
} from "../../supabase/functions/_shared/inspection";

const T0 = new Date("2026-10-14T10:00:00Z");
const none = { buyerAgreedAt: null, sellerAgreedAt: null };

describe("inspection agreement (spec §4)", () => {
  it("is off by default and one party's agreement is not enough", () => {
    expect(isInspectionActive(none)).toBe(false);
    const a = recordInspectionAgreement(none, "buyer", "SUBMITTED", T0);
    expect(isInspectionActive(a)).toBe(false);
  });
  it("is on only when BOTH agreed, in either order", () => {
    const a = recordInspectionAgreement(recordInspectionAgreement(none, "seller", "SUBMITTED", T0), "buyer", "APPROVED", T0);
    expect(isInspectionActive(a)).toBe(true);
    const b = recordInspectionAgreement(recordInspectionAgreement(none, "buyer", "SUBMITTED", T0), "seller", "SUBMITTED", T0);
    expect(isInspectionActive(b)).toBe(true);
  });
  it("cannot be agreed twice by the same party", () => {
    const a = recordInspectionAgreement(none, "buyer", "SUBMITTED", T0);
    expect(() => recordInspectionAgreement(a, "buyer", "SUBMITTED", T0)).toThrow(/already agreed/);
  });
  it("is immutable once the order is funded (contract lock)", () => {
    for (const s of ["FUNDED", "IN_FULFILLMENT", "SHIPPED", "DELIVERED_PENDING_REVIEW", "SETTLED"]) {
      expect(() => recordInspectionAgreement(none, "buyer", s, T0)).toThrow(/locked/);
      expect(() => withdrawInspectionAgreement(none, "buyer", s)).toThrow(/locked/);
    }
  });
  it("either party can take their agreement back before funding, which switches it off", () => {
    const both = recordInspectionAgreement(recordInspectionAgreement(none, "buyer", "SUBMITTED", T0), "seller", "SUBMITTED", T0);
    expect(isInspectionActive(withdrawInspectionAgreement(both, "seller", "APPROVED"))).toBe(false);
  });
  it("states the contract clause verbatim for each mode", () => {
    expect(contractSettlementClause(false).title).toBe("Immediate Settlement");
    expect(contractSettlementClause(true).title).toBe("24-Hour Inspection Period");
    expect(contractSettlementClause(true).body).toContain("24 hours after valid receipt confirmation");
  });
});

describe("receipt and release (spec §3, §5, §12)", () => {
  it("no inspection: receipt confirmation settles immediately", () => {
    expect(decideOnReceipt({ inspectionActive: false, receiptAt: T0 })).toEqual({ action: "settle_now" });
  });
  it("inspection: the window is exactly 24h from the RECEIPT confirmation", () => {
    const d = decideOnReceipt({ inspectionActive: true, receiptAt: T0 });
    expect(d.action).toBe("start_inspection");
    if (d.action === "start_inspection") expect(d.endsAt.getTime() - T0.getTime()).toBe(INSPECTION_HOURS * 3_600_000);
  });
  const base = { status: "DELIVERED_PENDING_REVIEW", receiptConfirmedAt: null as Date | null, inspectionActive: false, inspectionEndsAt: null as Date | null, buyerReleasedEarly: false, now: T0 };
  it("silence never releases: delivered without a receipt confirmation holds forever", () => {
    const later = new Date(T0.getTime() + 90 * 24 * 3_600_000);
    expect(evaluateRelease({ ...base, now: later })).toBeNull();
    expect(evaluateRelease({ ...base, inspectionActive: true, inspectionEndsAt: T0, now: later })).toBeNull();
  });
  it("receipt confirmed + no inspection releases", () => {
    expect(evaluateRelease({ ...base, receiptConfirmedAt: T0 })).toBe("receipt_confirmed");
  });
  it("inspection: not before the end, yes at the exact end, by the clock alone", () => {
    const ends = new Date(T0.getTime() + 24 * 3_600_000);
    const f = { ...base, receiptConfirmedAt: T0, inspectionActive: true, inspectionEndsAt: ends };
    expect(evaluateRelease({ ...f, now: new Date(ends.getTime() - 1) })).toBeNull();
    expect(evaluateRelease({ ...f, now: ends })).toBe("window_expired");
  });
  it("inspection: the buyer may release early; the reason says so", () => {
    const ends = new Date(T0.getTime() + 24 * 3_600_000);
    expect(evaluateRelease({ ...base, receiptConfirmedAt: T0, inspectionActive: true, inspectionEndsAt: ends, buyerReleasedEarly: true })).toBe("buyer_agreed");
  });
  it("never releases an order that is not awaiting review (disputed / settled / shipped)", () => {
    for (const status of ["DISPUTED", "SETTLED", "SHIPPED", "REFUNDED"]) expect(evaluateRelease({ ...base, status, receiptConfirmedAt: T0 })).toBeNull();
  });
  it("dispute: allowed before receipt and strictly inside the window, never at/after the end", () => {
    const ends = new Date(T0.getTime() + 24 * 3_600_000);
    expect(canRaiseDispute({ ...base })).toBe(true);
    const f = { ...base, receiptConfirmedAt: T0, inspectionActive: true, inspectionEndsAt: ends };
    expect(canRaiseDispute({ ...f, now: new Date(ends.getTime() - 1) })).toBe(true);
    expect(canRaiseDispute({ ...f, now: ends })).toBe(false);
    expect(canRaiseDispute({ ...base, receiptConfirmedAt: T0 })).toBe(false); // immediate settlement: nothing left to dispute
  });
  it("release and dispute never both apply, and never neither, at any instant of the window", () => {
    const ends = new Date(T0.getTime() + 24 * 3_600_000);
    const f = { ...base, receiptConfirmedAt: T0, inspectionActive: true, inspectionEndsAt: ends };
    for (let m = 0; m <= 24 * 60 + 5; m += 7) {
      const now = new Date(T0.getTime() + m * 60_000);
      const release = evaluateRelease({ ...f, now }) !== null, dispute = canRaiseDispute({ ...f, now });
      expect(release !== dispute).toBe(true);
    }
  });
});
