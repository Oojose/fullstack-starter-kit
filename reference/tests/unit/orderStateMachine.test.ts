import { describe, it, expect } from "vitest";
import { ALLOWED_TRANSITIONS, assertTransition } from "../../supabase/functions/_shared/orderStateMachine";

/** §33 ORDERS: invalid transitions are rejected. This is the actual server-side gate
 *  (supabase/functions/_shared/orderStateMachine.ts), not a reimplementation — a passing
 *  suite here is a real guarantee about what accept-order/mark-order-shipped/etc. will allow. */
describe("order state machine", () => {
  it("rejects SUBMITTED -> IN_FULFILLMENT: an order can never skip the escrow deposit", () => {
    expect(() => assertTransition("SUBMITTED", "IN_FULFILLMENT")).toThrow();
  });

  it("allows SUBMITTED -> REJECTED (seller decline)", () => {
    expect(() => assertTransition("SUBMITTED", "REJECTED")).not.toThrow();
  });

  it("rejects skipping straight from SUBMITTED to SETTLED", () => {
    expect(() => assertTransition("SUBMITTED", "SETTLED")).toThrow(/Cannot move/);
  });

  it("rejects any transition out of a terminal state", () => {
    for (const terminal of ["CLOSED", "REJECTED", "CANCELLED", "REFUNDED"] as const) {
      expect(ALLOWED_TRANSITIONS[terminal]).toEqual([]);
    }
  });

  it("allows the full happy path end to end", () => {
    const path: [string, string][] = [
      ["SUBMITTED", "APPROVED"], ["APPROVED", "FUNDED"], ["FUNDED", "IN_FULFILLMENT"], ["IN_FULFILLMENT", "SHIPPED"],
      ["SHIPPED", "DELIVERED_PENDING_REVIEW"], ["DELIVERED_PENDING_REVIEW", "SETTLED"], ["SETTLED", "CLOSED"],
    ];
    // deno-lint-ignore no-explicit-any
    for (const [from, to] of path) expect(() => assertTransition(from as any, to as any)).not.toThrow();
  });

  it("allows DELIVERED_PENDING_REVIEW -> DISPUTED and DISPUTED -> RESOLVED/SETTLED/REFUNDED", () => {
    expect(() => assertTransition("DELIVERED_PENDING_REVIEW", "DISPUTED")).not.toThrow();
    expect(() => assertTransition("DISPUTED", "RESOLVED")).not.toThrow();
    expect(() => assertTransition("DISPUTED", "SETTLED")).not.toThrow();
    expect(() => assertTransition("DISPUTED", "REFUNDED")).not.toThrow();
  });

  it("rejects a settled order being disputed", () => {
    expect(() => assertTransition("SETTLED", "DISPUTED")).toThrow();
  });
});

describe("settlement gating", () => {
  it("a delivered order is never settleable from SHIPPED or IN_FULFILLMENT", async () => {
    const { ALLOWED_TRANSITIONS: T, SETTLEABLE_FROM } = await import("../../supabase/functions/_shared/orderStateMachine");
    for (const s of ["SHIPPED", "IN_FULFILLMENT", "AT_RISK", "FUNDED"] as const) expect(T[s]).not.toContain("SETTLED");
    expect(SETTLEABLE_FROM).toContain("DELIVERED_PENDING_REVIEW");
  });
});
