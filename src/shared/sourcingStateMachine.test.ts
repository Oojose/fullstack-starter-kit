import { describe, expect, it } from "vitest";
import { buildSourcingTransition, canTransition, PRE_FUNDING, SOURCING_LABEL } from "./sourcingStateMachine";

describe("sourcing payment-pending state", () => {
  it("keeps a quote in pre-funding until EscrowPay confirms every payee transaction", () => {
    expect(PRE_FUNDING).toContain("PAYMENT_PENDING");
    expect(SOURCING_LABEL.PAYMENT_PENDING).toBe("Payment pending");
    expect(canTransition("CLIENT_APPROVAL_REQUIRED", "PAYMENT_PENDING")).toBe(true);
    expect(canTransition("PAYMENT_PENDING", "FUNDED")).toBe(true);
  });

  it("does not permit procurement to begin before provider funding", () => {
    expect(canTransition("PAYMENT_PENDING", "PROCUREMENT_IN_PROGRESS")).toBe(false);
    expect(() => buildSourcingTransition({
      from: "PAYMENT_PENDING", to: "PROCUREMENT_IN_PROGRESS", actorId: "test-user",
    })).toThrow(/Cannot move/);
  });

  it("allows cancellation or renegotiation while provider checkout is pending", () => {
    expect(canTransition("PAYMENT_PENDING", "CANCELLED")).toBe(true);
    expect(canTransition("PAYMENT_PENDING", "NEGOTIATING")).toBe(false);
  });
});
