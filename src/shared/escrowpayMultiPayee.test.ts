import { describe, expect, it } from "vitest";
import {
  aggregateProviderOrderState,
  buildDeliveryFeePaymentPlan,
  buildOrderPaymentPlan,
  deliveryFeeSharesFunded,
  isEscrowPayFeeConfigurationSafe,
} from "./escrowpayMultiPayee.ts";

describe("EscrowPay multi-payee order allocation", () => {
  it("requires buyer-borne provider fees and zero provider marketplace commission", () => {
    expect(isEscrowPayFeeConfigurationSafe({ payer: "payer", marketplace_commission_bps: 0 })).toBe(true);
    expect(isEscrowPayFeeConfigurationSafe({ payer: "business", marketplace_commission_bps: 0 })).toBe(false);
    expect(isEscrowPayFeeConfigurationSafe({ payer: "payer", marketplace_commission_bps: 100 })).toBe(false);
    expect(isEscrowPayFeeConfigurationSafe({ payer: "payer" })).toBe(false);
    expect(isEscrowPayFeeConfigurationSafe(null)).toBe(false);
  });

  it("routes the full pilot order amount to the seller when commission is zero", () => {
    const plan = buildOrderPaymentPlan({
      buyerId: "buyer-1", sellerId: "seller-1", total: 1000, platformCommissionPct: 0,
    });
    expect(plan.totalMinor).toBe(100000);
    expect(plan.payments).toEqual([{
      payeeRole: "seller", payerRole: "buyer", payerId: "buyer-1", payeeId: "seller-1",
      amountMinor: 100000, entryType: "seller_payout",
    }]);
  });

  it("tracks seller, deal-agent and platform shares as separate payments", () => {
    const plan = buildOrderPaymentPlan({
      buyerId: "buyer-1", sellerId: "seller-1", total: 1000,
      platformCommissionPct: 3.55, dealAgentId: "agent-1", dealAgentCommissionPct: 2.5,
    });
    expect(plan.payments.map((p) => p.payeeRole)).toEqual(["seller", "deal_agent", "platform"]);
    expect(plan.payments.reduce((sum, p) => sum + p.amountMinor, 0)).toBe(100000);
    expect(plan.payments.find((p) => p.payeeRole === "deal_agent")?.payeeId).toBe("agent-1");
    expect(plan.payments.find((p) => p.payeeRole === "platform")?.payeeId).toBeNull();
  });

  it("splits an odd delivery fee without losing a kobo", () => {
    const plan = buildDeliveryFeePaymentPlan({
      feeMinor: 101, payer: "split", buyerId: "buyer-1", sellerId: "seller-1", transporterId: "transporter-1",
    });
    expect(plan.totalMinor).toBe(101);
    expect(plan.payments.map((p) => [p.payerRole, p.amountMinor])).toEqual([["buyer", 50], ["seller", 51]]);
    expect(plan.payments.every((p) => p.payeeId === "transporter-1")).toBe(true);
  });

  it("fails closed when the platform is expected to absorb a delivery fee", () => {
    expect(() => buildDeliveryFeePaymentPlan({
      feeMinor: 100, payer: "platform_absorbs", buyerId: "buyer-1", sellerId: "seller-1", transporterId: "transporter-1",
    })).toThrow("Platform-funded delivery is not enabled");
  });

  it("does not mark the order funded until every payee transaction is funded", () => {
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer" }, { providerLastStatus: "partially_funded", providerFeePayer: "payer" },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer" }, { providerLastStatus: "funded", providerFeePayer: "payer" },
    ])).toBe("funded");
  });

  it("requires exact provider-held amounts before aggregating order funding", () => {
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 99.99, providerReleasedAmount: 0, providerRefundedAmount: 0 },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 100, providerReleasedAmount: 0, providerRefundedAmount: 0 },
    ])).toBe("funded");
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", amount: 100, providerFundedAmount: 100, providerReleasedAmount: 0, providerRefundedAmount: 0 },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { status: "funding_review", providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 99, providerFundingFeeDeductedAmount: 1, providerReleasedAmount: 0, providerRefundedAmount: 0 },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 99, providerFundingFeeDeductedAmount: 1, providerReleasedAmount: 0, providerRefundedAmount: 0 },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { status: "funding_review", providerLastStatus: "refunded", providerSettlementStatus: "settled", refundStatus: "succeeded" },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 100, providerReleasedAmount: 1, providerRefundedAmount: 0 },
    ])).toBe("pending");
  });

  it("does not accept released, refunded or underfunded delivery-fee transactions", () => {
    const base = {
      feeMinor: 100, payer: "buyer_pays" as const, buyerId: "buyer-1", sellerId: "seller-1", deliveryAgentId: "agent-1",
      payments: [{ payerId: "buyer-1", payeeId: "agent-1", amount: 1, payeeRole: "delivery_agent", status: "funded", providerLastStatus: "funded", providerFeePayer: "payer",
        providerFundedAmount: 1, providerReleasedAmount: 0, providerRefundedAmount: 0 }],
    };
    expect(deliveryFeeSharesFunded(base)).toBe(true);
    expect(deliveryFeeSharesFunded({ ...base, payments: [{ ...base.payments[0], providerLastStatus: "released" }] })).toBe(false);
    expect(deliveryFeeSharesFunded({ ...base, payments: [{ ...base.payments[0], providerRefundedAmount: 1 }] })).toBe(false);
    expect(deliveryFeeSharesFunded({ ...base, payments: [{ ...base.payments[0], providerFundedAmount: 0.5 }] })).toBe(false);
    expect(deliveryFeeSharesFunded({ ...base, payments: [{ ...base.payments[0], providerFundingFeeDeductedAmount: 0.01 }] })).toBe(false);
    expect(deliveryFeeSharesFunded({ ...base, payments: [{ ...base.payments[0], status: "funding_review" }] })).toBe(false);
  });

  it("never treats a refunded or settled row with a stale funded provider status as funded", () => {
    expect(aggregateProviderOrderState([
      { status: "refunded", providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 100, providerRefundedAmount: 100 },
    ])).toBe("refunded");
    expect(aggregateProviderOrderState([
      { status: "settled", providerLastStatus: "funded", providerFeePayer: "payer", providerSettlementStatus: "settled", amount: 100, providerFundedAmount: 100, providerReleasedAmount: 100 },
    ])).toBe("settled");
    expect(aggregateProviderOrderState([
      { status: "settled", providerLastStatus: "funded", providerFeePayer: "payer", providerSettlementStatus: "settled", amount: 100, providerFundedAmount: 100, providerReleasedAmount: 100 },
      { status: "refunded", providerLastStatus: "funded", providerFeePayer: "payer", amount: 100, providerFundedAmount: 100, providerRefundedAmount: 100 },
    ])).toBe("mixed_terminal");
  });

  it("classifies fully refunded and fully released orders separately", () => {
    expect(aggregateProviderOrderState([
      { status: "refunded", providerSettlementStatus: "settled", refundStatus: "succeeded" },
      { status: "refunded", providerSettlementStatus: "settled", refundStatus: "succeeded" },
    ])).toBe("refunded");
    expect(aggregateProviderOrderState([
      { status: "settled", providerSettlementStatus: "settled", refundStatus: "not_requested" },
      { status: "settled", providerSettlementStatus: "settled", refundStatus: "not_requested" },
    ])).toBe("settled");
  });

  it("does not classify a refunded or released payee as fully funded", () => {
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded", providerFeePayer: "payer" }, { status: "refunded", refundStatus: "succeeded" },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { status: "settled", providerSettlementStatus: "settled" }, { status: "refunded", refundStatus: "succeeded" },
    ])).toBe("mixed_terminal");
  });

  it("requires both buyer and seller shares before delivery can proceed", () => {
    const input = {
      feeMinor: 101, payer: "split" as const, buyerId: "buyer-1", sellerId: "seller-1", deliveryAgentId: "agent-1",
      payments: [
        { payerId: "buyer-1", payeeId: "agent-1", amount: 0.5, payeeRole: "delivery_agent", providerLastStatus: "funded", providerFeePayer: "payer", providerFundedAmount: 0.5, providerReleasedAmount: 0, providerRefundedAmount: 0 },
        { payerId: "seller-1", payeeId: "agent-1", amount: 0.51, payeeRole: "delivery_agent", status: "processing", providerLastStatus: "partially_funded", providerFeePayer: "payer", providerFundedAmount: 0.2, providerReleasedAmount: 0, providerRefundedAmount: 0 },
      ],
    };
    expect(deliveryFeeSharesFunded(input)).toBe(false);
    expect(deliveryFeeSharesFunded({
      ...input,
      payments: input.payments.map((p) => ({ ...p, status: "funded", providerLastStatus: "funded", providerFeePayer: "payer", providerFundedAmount: p.amount, providerReleasedAmount: 0, providerRefundedAmount: 0 })),
    })).toBe(true);
  });
});
