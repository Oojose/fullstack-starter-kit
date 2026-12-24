import { describe, expect, it } from "vitest";
import { deliveryFeeSharesFunded } from "../../supabase/functions/_shared/escrowpayMultiPayee";

const valid = {
  payerId: "seller",
  payeeId: "transporter",
  amount: 100,
  payeeRole: "delivery_agent",
  status: "funded",
  providerLastStatus: "funded",
  providerFeePayer: "payer",
  providerFundedAmount: 100,
  providerFundingFeeDeductedAmount: 0,
  providerReleasedAmount: 0,
  providerRefundedAmount: 0,
};

const input = (payments: typeof valid[]) => ({
  feeMinor: 10_000,
  payer: "seller_pays" as const,
  buyerId: "buyer",
  sellerId: "seller",
  deliveryAgentId: "transporter",
  payments,
});

describe("EscrowPay delivery-fee funding reconciliation", () => {
  it("marks the fee funded only for the exact expected payer/payee share", () => {
    expect(deliveryFeeSharesFunded(input([valid]))).toBe(true);
  });

  it("does not mark missing, duplicate or wrong-beneficiary shares funded", () => {
    expect(deliveryFeeSharesFunded(input([]))).toBe(false);
    expect(deliveryFeeSharesFunded(input([valid, valid]))).toBe(false);
    expect(deliveryFeeSharesFunded(input([{ ...valid, payeeId: "different-transporter" }]))).toBe(false);
  });

  it("requires the payer fee rule and complete provider funding without release/refund", () => {
    expect(deliveryFeeSharesFunded(input([{ ...valid, providerFeePayer: "payee" }]))).toBe(false);
    expect(deliveryFeeSharesFunded(input([{ ...valid, status: "processing" }]))).toBe(false);
    expect(deliveryFeeSharesFunded(input([{ ...valid, providerFundedAmount: 99 }]))).toBe(false);
    expect(deliveryFeeSharesFunded(input([{ ...valid, providerReleasedAmount: 1 }]))).toBe(false);
    expect(deliveryFeeSharesFunded(input([{ ...valid, providerRefundedAmount: 1 }]))).toBe(false);
  });
});
