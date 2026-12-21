import { describe, expect, it } from "vitest";
import {
  aggregateProviderOrderState,
  buildDeliveryFeePaymentPlan,
  buildOrderPaymentPlan,
  deliveryFeeSharesFunded,
} from "../../supabase/functions/_shared/escrowpayMultiPayee.ts";

describe("EscrowPay multi-payee order allocation", () => {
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
      { providerLastStatus: "funded" }, { providerLastStatus: "partially_funded" },
    ])).toBe("pending");
    expect(aggregateProviderOrderState([
      { providerLastStatus: "funded" }, { providerLastStatus: "funded" },
    ])).toBe("funded");
  });

  it("requires both buyer and seller shares before delivery can proceed", () => {
    const input = {
      feeMinor: 101, payer: "split" as const, buyerId: "buyer-1", sellerId: "seller-1",
      payments: [
        { payerId: "buyer-1", amount: 0.5, payeeRole: "delivery_agent", providerLastStatus: "funded" },
        { payerId: "seller-1", amount: 0.51, payeeRole: "delivery_agent", providerLastStatus: "partially_funded" },
      ],
    };
    expect(deliveryFeeSharesFunded(input)).toBe(false);
    expect(deliveryFeeSharesFunded({
      ...input,
      payments: input.payments.map((p) => ({ ...p, providerLastStatus: "funded" })),
    })).toBe(true);
  });
});
