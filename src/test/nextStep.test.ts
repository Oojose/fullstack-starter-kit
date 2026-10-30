import { describe, it, expect } from "vitest";
import { nextStep, needsMyAction, isOpen } from "../features/home/nextStep";

describe("who is holding an order up", () => {
  it("a fresh request needs the seller, not the buyer", () => {
    const o = { status: "SUBMITTED", termsAcceptedAt: null };
    expect(needsMyAction(o, "seller")).toBe(true);
    expect(needsMyAction(o, "buyer")).toBe(false);
    expect(nextStep(o, "buyer").label).toBe("Waiting for the seller to accept");
  });
  it("once the seller accepts, the buyer must pay and the seller waits", () => {
    const o = { status: "SUBMITTED", termsAcceptedAt: "2026-10-30T10:00:00Z" };
    expect(needsMyAction(o, "buyer")).toBe(true);
    expect(needsMyAction(o, "seller")).toBe(false);
  });
  it("after payment the seller confirms it; then prepares and ships", () => {
    expect(needsMyAction({ status: "APPROVED" }, "seller")).toBe(true);
    expect(needsMyAction({ status: "APPROVED" }, "buyer")).toBe(false);
    expect(needsMyAction({ status: "FUNDED" }, "seller")).toBe(true);
    expect(needsMyAction({ status: "IN_FULFILLMENT" }, "seller")).toBe(true);
  });
  it("the transporter acts only when it is time to deliver", () => {
    expect(needsMyAction({ status: "IN_FULFILLMENT" }, "agent")).toBe(false);
    expect(needsMyAction({ status: "SHIPPED" }, "agent")).toBe(true);
    expect(needsMyAction({ status: "SHIPPED" }, "buyer")).toBe(false);
  });
  it("after delivery the buyer confirms or disputes", () => {
    expect(needsMyAction({ status: "DELIVERED_PENDING_REVIEW" }, "buyer")).toBe(true);
    expect(needsMyAction({ status: "DELIVERED_PENDING_REVIEW" }, "seller")).toBe(false);
  });
  it("risk and disputes need everyone involved; finished orders need nobody", () => {
    for (const who of ["buyer", "seller", "agent"] as const) {
      expect(needsMyAction({ status: "DISPUTED" }, who)).toBe(true);
      expect(needsMyAction({ status: "SHIPPED", riskState: "at_risk" }, who)).toBe(true);
      expect(needsMyAction({ status: "SETTLED" }, who)).toBe(false);
      expect(needsMyAction({ status: "CANCELLED", riskState: "at_risk" }, who)).toBe(false);
    }
    expect(isOpen({ status: "REFUNDED" })).toBe(false);
    expect(isOpen({ status: "DRAFT" })).toBe(false);
  });
});
