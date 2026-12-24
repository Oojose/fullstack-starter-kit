import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { buildOrderPaymentPlan, aggregateProviderOrderState, deliveryFeeSharesFunded } from "./escrowpayMultiPayee.ts";
import type { FeePayer } from "./feeShare.ts";
import type { EscrowPayEnvironment } from "./escrowpayEnvironment.ts";

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function isEscrowPayFundingHold(input: {
  paymentStatus?: unknown;
  paymentMetadata?: unknown;
  orderRiskState?: unknown;
  providerStatus?: unknown;
  providerMetadata?: unknown;
}): boolean {
  const paymentMetadata = record(input.paymentMetadata);
  const providerMetadata = record(input.providerMetadata);
  const statuses = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"];
  const flags = ["compliance_hold", "provider_compliance_hold", "administrative_hold", "admin_hold", "hold_active", "funding_review"];
  return String(input.paymentStatus ?? "").toLowerCase() === "funding_review"
    || String(input.orderRiskState ?? "").toLowerCase() === "at_risk"
    || statuses.includes(String(input.providerStatus ?? "").toLowerCase())
    || flags.some((flag) => paymentMetadata[flag] === true || providerMetadata[flag] === true);
}

export async function syncOrderProviderStatus(db: ReturnType<typeof createClient<any>>, orderId: string, providerEnvironment: EscrowPayEnvironment) {
  const [{ data: rows, error: rowsError }, { data: order, error: orderError }] = await Promise.all([
    db.from("payments").select("payer_id,payee_id,amount,status,provider_last_status,provider_settlement_status,refund_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("payment_model", "escrowpay_marketplace"),
    db.from("orders").select("id,status,marketplace_resolution_status,marketplace_resolution_seller_percent,buyer_id,seller_id,total,platform_commission_pct,deal_agent_id")
      .eq("id", orderId).maybeSingle(),
  ]);
  if (rowsError || orderError) throw new Error("Could not load provider payees or order for reconciliation.");
  if (!order || !rows?.length) return "pending";
  let dealAgentCommissionPct = 0;
  if (order.deal_agent_id) {
    const { data: deal, error: dealError } = await db.from("deals").select("commission_pct")
      .eq("order_id", orderId).eq("agent_id", order.deal_agent_id).limit(1).maybeSingle();
    if (dealError) throw new Error("Could not load deal-agent commission for reconciliation.");
    if (!deal) return "pending";
    dealAgentCommissionPct = Number(deal.commission_pct ?? 0);
  }
  let plan: ReturnType<typeof buildOrderPaymentPlan>;
  try {
    plan = buildOrderPaymentPlan({
      buyerId: order.buyer_id, sellerId: order.seller_id, total: Number(order.total),
      platformCommissionPct: Number(order.platform_commission_pct ?? 0),
      dealAgentId: order.deal_agent_id, dealAgentCommissionPct,
    });
  } catch {
    return "pending";
  }
  const mainRows = rows.filter((row) => {
    const metadata = row.provider_metadata && typeof row.provider_metadata === "object"
      ? row.provider_metadata as Record<string, unknown> : {};
    return metadata.payee_role !== "delivery_agent";
  });
  if (mainRows.length !== plan.payments.length) return "pending";
  const matchedRows = [];
  for (const expected of plan.payments) {
    const matches = mainRows.filter((row) => {
      const metadata = row.provider_metadata && typeof row.provider_metadata === "object"
        ? row.provider_metadata as Record<string, unknown> : {};
      return metadata.payee_role === expected.payeeRole
        && metadata.payer_role === expected.payerRole
        && row.payer_id === expected.payerId
        && row.payee_id === expected.payeeId
        && Math.round(Number(row.amount) * 100) === expected.amountMinor;
    });
    if (matches.length !== 1) return "pending";
    matchedRows.push(matches[0]);
  }
  const state = aggregateProviderOrderState(matchedRows.map((row) => ({
    status: row.status, providerLastStatus: row.provider_last_status,
    providerSettlementStatus: row.provider_settlement_status, refundStatus: row.refund_status,
    providerFeePayer: String(record(row.provider_metadata).fee_payer ?? ""),
    amount: Number(row.amount),
    providerFundedAmount: row.provider_funded_amount == null ? null : Number(row.provider_funded_amount),
    providerFundingFeeDeductedAmount: Number((row.provider_metadata as Record<string, unknown> | null)?.funding_fee_deducted_minor ?? 0) / 100,
    providerReleasedAmount: row.provider_released_amount == null ? 0 : Number(row.provider_released_amount),
    providerRefundedAmount: row.provider_refunded_amount == null ? 0 : Number(row.provider_refunded_amount),
  })));
  const disputeDecisionPending = order.status === "DISPUTED" && order.marketplace_resolution_seller_percent != null;
  if (!disputeDecisionPending) {
    if (state === "pending" && order.status === "FUNDED") {
      const { error: riskStatusError } = await db.from("orders").update({ risk_state: "at_risk" }).eq("id", orderId).eq("status", "FUNDED");
      if (riskStatusError) throw new Error("Provider funding changed, but the order risk status could not be updated.");
    }
    if (state === "funded" && ["SUBMITTED", "APPROVED"].includes(order.status)) {
      const { error: fundingStatusError } = await db.from("orders").update({ status: "FUNDED" }).eq("id", orderId).in("status", ["SUBMITTED", "APPROVED"]);
      if (fundingStatusError) throw new Error("All payees are funded, but the order status could not be updated.");
    } else if (state === "settled") {
      const { error: settledStatusError } = await db.from("orders").update({
        status: "SETTLED", settled_at: new Date().toISOString(),
        settlement_reason: order.marketplace_resolution_status === "closed_no_refund" ? "dispute_resolved" : "provider_reconciled_release",
      }).eq("id", orderId).neq("status", "REFUNDED");
      if (settledStatusError) throw new Error("Provider settlement completed, but the order status could not be updated.");
    } else if (state === "refunded" || (state === "mixed_terminal" && order.marketplace_resolution_status === "approved_for_provider_refund")) {
      const { error: refundedStatusError } = await db.from("orders").update({ status: "REFUNDED", marketplace_resolution_status: "provider_refunded" }).eq("id", orderId);
      if (refundedStatusError) throw new Error("Provider refund completed, but the order status could not be updated.");
    } else if (state === "mixed_terminal" && order.marketplace_resolution_status === "closed_no_refund") {
      const { error: disputeStatusError } = await db.from("orders").update({ status: "SETTLED", settled_at: new Date().toISOString(), settlement_reason: "dispute_resolved" }).eq("id", orderId);
      if (disputeStatusError) throw new Error("The dispute settlement completed, but the order status could not be updated.");
    }
  
  }
  return state;
}

export async function syncDeliveryFeePaidAt(db: ReturnType<typeof createClient<any>>, order: Record<string, unknown>, providerEnvironment: EscrowPayEnvironment) {
  const feeMinor = Math.round(Number(order.delivery_fee ?? 0) * 100);
  if (!Number.isSafeInteger(feeMinor) || feeMinor <= 0) return false;
  const { data: rows, error } = await db.from("payments").select("payer_id,payee_id,amount,status,provider_last_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
    .eq("order_id", String(order.id)).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("payment_model", "escrowpay_delivery_fee");
  if (error) throw new Error("Could not load delivery-fee payees for reconciliation.");
  const deliveryRows = (rows ?? []).filter((row) =>
    row.provider_metadata && typeof row.provider_metadata === "object"
      && (row.provider_metadata as Record<string, unknown>).payee_role === "delivery_agent"
  );
  const funded = deliveryFeeSharesFunded({
    feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
    buyerId: String(order.buyer_id), sellerId: String(order.seller_id),
    deliveryAgentId: String(order.selected_delivery_agent_id ?? ""),
    payments: deliveryRows.map((row) => ({
      payerId: String(row.payer_id), payeeId: String(row.payee_id), amount: Number(row.amount),
      payeeRole: String((row.provider_metadata as Record<string, unknown>).payee_role ?? ""), status: row.status,
      providerLastStatus: row.provider_last_status, providerFeePayer: String(record(row.provider_metadata).fee_payer ?? ""), providerFundedAmount: row.provider_funded_amount == null ? null : Number(row.provider_funded_amount),
      providerFundingFeeDeductedAmount: Number((row.provider_metadata as Record<string, unknown> | null)?.funding_fee_deducted_minor ?? 0) / 100,
      providerReleasedAmount: Number(row.provider_released_amount ?? 0), providerRefundedAmount: Number(row.provider_refunded_amount ?? 0),
    })),
  });
  if (funded) {
    const { error: feeUpdateError } = await db.from("orders").update({ fee_share_paid_at: new Date().toISOString() }).eq("id", String(order.id)).is("fee_share_paid_at", null);
    if (feeUpdateError) throw new Error("Could not persist funded delivery-fee status.");
  }
  return funded;
}

