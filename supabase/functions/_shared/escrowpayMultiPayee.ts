import { allocateContract } from "./allocation.ts";
import { feeShares, type FeePayer } from "./feeShare.ts";

export function isEscrowPayFeeConfigurationSafe(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as Record<string, unknown>;
  return config.payer === "payer"
    && Number.isSafeInteger(config.marketplace_commission_bps)
    && config.marketplace_commission_bps === 0;
}

export type OrderPayeeRole = "seller" | "deal_agent" | "platform";
export type DeliveryPayeeRole = "delivery_agent";

export interface PlannedPayment {
  payeeRole: OrderPayeeRole | DeliveryPayeeRole;
  payerRole: "buyer" | "seller";
  payerId: string;
  payeeId: string | null;
  amountMinor: number;
  entryType: string;
}

function toMinor(value: number, field: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${field} must be greater than zero.`);
  const minor = Math.round(value * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0) throw new Error(`${field} is outside the supported range.`);
  return minor;
}

function toBps(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error(`${field} must be between 0 and 100%.`);
  const bps = Math.round(value * 100);
  if (!Number.isSafeInteger(bps)) throw new Error(`${field} is invalid.`);
  return bps;
}

/**
 * The order's main checkout excludes delivery fees. The seller, deal agent and
 * platform are funded as separate EscrowPay transactions; transporter fees are
 * created later, after the seller has selected a transporter and the payer is known.
 */
export function buildOrderPaymentPlan(input: {
  buyerId: string;
  sellerId: string;
  total: number;
  platformCommissionPct: number;
  dealAgentId?: string | null;
  dealAgentCommissionPct?: number | null;
}): { totalMinor: number; payments: PlannedPayment[] } {
  if (!input.buyerId || !input.sellerId) throw new Error("Buyer and seller are required.");
  const totalMinor = toMinor(input.total, "Order total");
  const platformBps = toBps(input.platformCommissionPct, "Platform commission");
  const dealAgentBps = toBps(input.dealAgentCommissionPct ?? 0, "Deal-agent commission");
  const allocation = allocateContract({
    dealValueMinor: totalMinor,
    deliveryFeeMinor: 0,
    feePayer: "seller_pays",
    platformBps,
    dealAgentBps,
    hasDealAgent: Boolean(input.dealAgentId),
    hasDeliveryAgent: false,
  });
  const payments = allocation.lines
    .filter((line) => line.amountMinor > 0)
    .map((line): PlannedPayment => {
      if (line.role === "seller") return { payeeRole: "seller", payerRole: "buyer", payerId: input.buyerId, payeeId: input.sellerId, amountMinor: line.amountMinor, entryType: line.entryType };
      if (line.role === "deal_agent") {
        if (!input.dealAgentId) throw new Error("The deal-agent allocation has no assigned payee.");
        return { payeeRole: "deal_agent", payerRole: "buyer", payerId: input.buyerId, payeeId: input.dealAgentId, amountMinor: line.amountMinor, entryType: line.entryType };
      }
      if (line.role === "platform") return { payeeRole: "platform", payerRole: "buyer", payerId: input.buyerId, payeeId: null, amountMinor: line.amountMinor, entryType: line.entryType };
      throw new Error("Unexpected payee in the order payment plan.");
    });
  if (payments.reduce((sum, row) => sum + row.amountMinor, 0) !== allocation.escrowMinor) {
    throw new Error("Order payee payment plan does not conserve the escrow amount.");
  }
  return { totalMinor: allocation.escrowMinor, payments };
}

/** A delivery fee is a separate transaction after the transporter is selected. */
export function buildDeliveryFeePaymentPlan(input: {
  feeMinor: number;
  payer: FeePayer;
  buyerId: string;
  sellerId: string;
  transporterId: string | null;
}): { totalMinor: number; payments: PlannedPayment[] } {
  if (!Number.isSafeInteger(input.feeMinor) || input.feeMinor < 0) throw new Error("Delivery fee must be a non-negative integer in minor units.");
  if (input.feeMinor === 0) return { totalMinor: 0, payments: [] };
  if (!input.transporterId) throw new Error("Select an on-platform transporter before collecting a delivery fee.");
  const shares = feeShares(input.feeMinor, input.payer);
  if (shares.platformMinor > 0) throw new Error("Platform-funded delivery is not enabled. Choose buyer, seller or split payment.");
  const payments: PlannedPayment[] = [];
  if (shares.buyerMinor > 0) payments.push({
    payeeRole: "delivery_agent", payerRole: "buyer", payerId: input.buyerId,
    payeeId: input.transporterId, amountMinor: shares.buyerMinor, entryType: "delivery_agent_buyer_fee",
  });
  if (shares.sellerMinor > 0) payments.push({
    payeeRole: "delivery_agent", payerRole: "seller", payerId: input.sellerId,
    payeeId: input.transporterId, amountMinor: shares.sellerMinor, entryType: "delivery_agent_seller_fee",
  });
  if (payments.reduce((sum, row) => sum + row.amountMinor, 0) !== input.feeMinor) {
    throw new Error("Delivery-fee payment plan does not conserve the fee.");
  }
  return { totalMinor: input.feeMinor, payments };
}

// A payment is fully funded only while the provider still holds the full amount.
const FUNDED_PROVIDER_STATES = new Set(["funded"]);

export function aggregateProviderOrderState(rows: Array<{
  status?: string | null;
  providerLastStatus?: string | null;
  providerSettlementStatus?: string | null;
  refundStatus?: string | null;
  providerFeePayer?: string | null;
  amount?: number | null;
  providerFundedAmount?: number | null;
  providerFundingFeeDeductedAmount?: number | null;
  providerReleasedAmount?: number | null;
  providerRefundedAmount?: number | null;
}>): "pending" | "funded" | "settled" | "refunded" | "mixed_terminal" {
  if (!rows.length) return "pending";
  const feePayerIsVerified = (row: { amount?: number | null; providerFeePayer?: string | null }) =>
    row.amount == null || row.providerFeePayer === "payer";
  const allRefunded = rows.every((row) => feePayerIsVerified(row)
    && row.status !== "funding_review" && (row.status === "refunded" || row.refundStatus === "succeeded"));
  if (allRefunded) return "refunded";
  const allSettled = rows.every((row) => feePayerIsVerified(row)
    && row.status !== "funding_review" && row.status !== "refunded" && row.refundStatus !== "succeeded"
      && (row.status === "settled" || row.providerSettlementStatus === "settled")
  );
  if (allSettled) return "settled";
  const allFunded = rows.every((row) => {
    const hasBalanceSnapshot = row.amount != null;
    const exactHeldBalance = !hasBalanceSnapshot || (
      row.providerFeePayer === "payer"
      && row.providerFundedAmount != null
      && Math.round(Number(row.providerFundedAmount) * 100) + Math.round(Number(row.providerFundingFeeDeductedAmount ?? 0) * 100) === Math.round(Number(row.amount) * 100)
      && Number(row.providerFundingFeeDeductedAmount ?? 0) === 0
      && Number(row.providerReleasedAmount ?? 0) === 0
      && Number(row.providerRefundedAmount ?? 0) === 0
    );
    return row.status !== "funding_review" && row.status !== "refunded" && row.status !== "settled"
      && Number(row.providerRefundedAmount ?? 0) === 0
      && row.refundStatus !== "succeeded"
      && FUNDED_PROVIDER_STATES.has(String(row.providerLastStatus ?? "").toLowerCase())
      && row.providerSettlementStatus !== "settled"
      && row.refundStatus !== "succeeded"
      && exactHeldBalance;
  });
  if (allFunded) return "funded";
  const allTerminal = rows.every((row) =>
    row.status !== "funding_review" && (row.status === "settled" || row.status === "refunded"
      || row.providerSettlementStatus === "settled" || row.refundStatus === "succeeded")
  );
  return allTerminal ? "mixed_terminal" : "pending";
}

export function deliveryFeeSharesFunded(input: {
  feeMinor: number;
  payer: FeePayer;
  buyerId: string;
  sellerId: string;
  deliveryAgentId: string;
  payments: Array<{
    payerId: string; payeeId: string; amount: number; payeeRole?: string | null; status?: string | null;
    providerLastStatus?: string | null; providerFeePayer?: string | null; providerFundedAmount?: number | null;
    providerFundingFeeDeductedAmount?: number | null; providerReleasedAmount?: number | null; providerRefundedAmount?: number | null;
  }>;
}): boolean {
  if (input.feeMinor === 0) return true;
  if (!input.buyerId || !input.sellerId || !input.deliveryAgentId) return false;
  const shares = feeShares(input.feeMinor, input.payer);
  if (shares.platformMinor > 0) return false;
  const expected = [
    ...(shares.buyerMinor > 0 ? [{ payerId: input.buyerId, payeeId: input.deliveryAgentId, amountMinor: shares.buyerMinor }] : []),
    ...(shares.sellerMinor > 0 ? [{ payerId: input.sellerId, payeeId: input.deliveryAgentId, amountMinor: shares.sellerMinor }] : []),
  ];
  if (input.payments.length !== expected.length) return false;
  return expected.every((share) => {
    const matches = input.payments.filter((payment) => payment.payeeRole === "delivery_agent"
      && payment.payerId === share.payerId
      && payment.payeeId === share.payeeId
      && Math.round(Number(payment.amount) * 100) === share.amountMinor);
    return matches.length === 1 && matches[0].status !== "funding_review"
      && String(matches[0].providerLastStatus ?? "").toLowerCase() === "funded"
      && matches[0].providerFeePayer === "payer"
      && Math.round(Number(matches[0].providerFundedAmount ?? 0) * 100) + Math.round(Number(matches[0].providerFundingFeeDeductedAmount ?? 0) * 100) === Math.round(Number(matches[0].amount) * 100)
      && Number(matches[0].providerFundingFeeDeductedAmount ?? 0) === 0
      && Number(matches[0].providerReleasedAmount ?? 0) === 0
      && Number(matches[0].providerRefundedAmount ?? 0) === 0;
  });
}
