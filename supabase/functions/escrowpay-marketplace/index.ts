import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { requireServiceRole } from "../_shared/client.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseAdminRequirement } from "../_shared/mfa.ts";
import { createEscrowPayClient, EscrowPayError, unwrapData } from "../_shared/escrowpayClient.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { buildOrderPaymentPlan, buildDeliveryFeePaymentPlan, aggregateProviderOrderState, deliveryFeeSharesFunded, isEscrowPayFeeConfigurationSafe } from "../_shared/escrowpayMultiPayee.ts";
import type { FeePayer } from "../_shared/feeShare.ts";
import { getEscrowPayEnvironment } from "../_shared/escrowpayEnvironment.ts";

const providerEnvironment = getEscrowPayEnvironment(Deno.env.get("ESCROWPAY_ENV"));

const apiKey = () => Deno.env.get("ESCROWPAY_SECRET_KEY") ?? Deno.env.get("ESCROWPAY_API_KEY") ?? "";
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const stableUuid = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32).split("");
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const raw = hex.join("");
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
};
const digest = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
import { identityNameMatches } from "../_shared/identityName.ts";
const minor = (value: unknown) => {
  const n = Number(value);
  const result = Math.round(n * 100);
  if (!Number.isSafeInteger(result) || result < 1) throw new HttpError(409, "Order amount is invalid.");
  return result;
};

type EscrowPayDb = ReturnType<typeof serviceClient>;
type EscrowPayApi = ReturnType<typeof createEscrowPayClient>;

async function createOrReuseCheckout(args: {
  db: EscrowPayDb;
  ep: EscrowPayApi;
  orderId: string;
  payerId: string;
  payerRole: "buyer" | "seller";
  payerPartyId: string;
  payeeId: string | null;
  payeeRole: "seller" | "deal_agent" | "delivery_agent" | "platform";
  payeePartyId: string;
  payoutAccountId: string;
  amountMinor: number;
  description: string;
}) {
  const metadata = { payee_role: args.payeeRole, payer_role: args.payerRole };
  const { data: existingPayment, error: lookupError } = await args.db.from("payments").select("*")
    .eq("order_id", args.orderId).eq("payer_id", args.payerId)
    .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment)
    .eq("payment_model", "escrowpay_marketplace").contains("provider_metadata", metadata).maybeSingle();
  let payment = existingPayment;
  if (lookupError) throw new HttpError(500, "Could not check the existing payee payment.");

  if (payment) {
    if (Math.round(Number(payment.amount) * 100) !== args.amountMinor || payment.payee_id !== args.payeeId) {
      throw new HttpError(409, "The saved payee payment no longer matches the agreed order allocation. Support review is required.");
    }
    const existingMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
      ? payment.provider_metadata as Record<string, unknown> : {};
    if (typeof existingMetadata.payee_party_id === "string" && existingMetadata.payee_party_id !== args.payeePartyId) {
      throw new HttpError(409, "The saved payment is linked to a different EscrowPay payee party. Support review is required.");
    }
    if (payment.provider_transaction_id && !existingMetadata.payee_party_id) {
      throw new HttpError(409, "The existing provider transaction has no recorded beneficiary identity. It cannot be reused safely.");
    }
  } else {
    const { data: inserted, error: insertError } = await args.db.from("payments").insert({
      order_id: args.orderId, payer_id: args.payerId, payee_id: args.payeeId,
      rail: "bank_transfer", amount: args.amountMinor / 100, currency: "NGN",
      provider: "escrowpay", provider_name: "escrowpay", provider_environment: providerEnvironment,
      payment_model: "escrowpay_marketplace", status: "pending",
      provider_settlement_status: "pending", refund_status: "not_requested",
      provider_metadata: { order_reference: args.orderId, ...metadata, allocation_minor: args.amountMinor, fee_payer: "payer", payer_party_id: args.payerPartyId, payee_party_id: args.payeePartyId, payout_account_id: args.payoutAccountId },
    }).select("*").single();
    if (insertError?.code === "23505") {
      const retry = await args.db.from("payments").select("*")
        .eq("order_id", args.orderId).eq("payer_id", args.payerId)
        .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment)
        .eq("payment_model", "escrowpay_marketplace").contains("provider_metadata", metadata).maybeSingle();
      if (retry.error || !retry.data) throw new HttpError(409, "A concurrent payee checkout was created. Refresh and retry.");
      payment = retry.data;
      if (Math.round(Number(payment.amount) * 100) !== args.amountMinor || payment.payee_id !== args.payeeId) {
        throw new HttpError(409, "The saved payee payment does not match the agreed allocation.");
      }
    } else if (insertError || !inserted) {
      throw new HttpError(500, "Could not create the payee payment record.");
    } else payment = inserted;
  }

  let tx: Record<string, unknown> | null = null;
  let transactionId = typeof payment.provider_transaction_id === "string" ? payment.provider_transaction_id : null;
  if (!transactionId) {
    const existingMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
      ? payment.provider_metadata as Record<string, unknown> : {};
    const { error: metadataError } = await args.db.from("payments").update({
      provider_metadata: { ...existingMetadata, ...metadata, allocation_minor: args.amountMinor, fee_payer: "payer", payer_party_id: args.payerPartyId, payee_party_id: args.payeePartyId, payout_account_id: args.payoutAccountId },
    }).eq("id", payment.id);
    if (metadataError) throw new HttpError(500, "Could not save the verified payee identity on the payment record.");
  }
  if (transactionId) {
    tx = unwrapData(await args.ep.transaction(transactionId));
  } else {
    const feeConfiguration = unwrapData(await args.ep.request<Record<string, unknown>>("/fees/configuration"));
    if (!isEscrowPayFeeConfigurationSafe(feeConfiguration)) {
      throw new HttpError(409, "EscrowPay test fee settings must be payer-borne with zero provider marketplace commission. No payee transaction was created.");
    }
    const created = unwrapData(await args.ep.request<Record<string, unknown>>("/transactions", {
      method: "POST",
      idempotencyKey: await stableUuid(`order:${args.orderId}:payee:${args.payeeRole}:${args.payerRole}:create`),
      body: {
        type: "standard", amount_minor: args.amountMinor, currency: "NGN", funding_mode: "exact",
        payer: { party_type: "party", party_id: args.payerPartyId },
        beneficiary: { party_type: "party", party_id: args.payeePartyId },
        payout_account_id: args.payoutAccountId,
        payout_preference: "manual", release_policy: "manual_only", refund_policy: "manual_only",
        marketplace_commission_bps: 0, external_reference: `${args.orderId}:${args.payeeRole}:${args.payerRole}`,
        description: args.description,
        metadata: { tes_order_id: args.orderId, tes_payee_role: args.payeeRole, tes_payer_role: args.payerRole, tes_fee_payer: "payer", tes_payer_party_id: args.payerPartyId, tes_payee_party_id: args.payeePartyId, tes_payout_account_id: args.payoutAccountId },
      },
    }));
    transactionId = typeof created.id === "string" ? created.id : typeof created.transaction_id === "string" ? created.transaction_id : null;
    if (!transactionId) throw new HttpError(502, "EscrowPay did not return a transaction identifier.");
    const { error: saveTransactionError } = await args.db.from("payments").update({
      provider_transaction_id: transactionId, provider_last_status: String(created.status ?? "created"), status: "processing",
    }).eq("id", payment.id);
    if (saveTransactionError) throw new HttpError(500, "EscrowPay created a transaction but TES could not save its identifier. Retry through the same checkout; do not create a manual payment.");
    tx = unwrapData(await args.ep.transaction(transactionId));
  }

  let providerStatus = String(tx.status ?? "").toLowerCase();
  const underReview = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"].includes(providerStatus)
    || tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
  const transactionMetadata = tx.metadata && typeof tx.metadata === "object"
    ? tx.metadata as Record<string, unknown> : {};
  const expectedExternalReference = `${args.orderId}:${args.payeeRole}:${args.payerRole}`;
  if (Number(tx.amount_minor) !== args.amountMinor || String(tx.currency ?? "").toUpperCase() !== "NGN"
      || String(transactionMetadata.tes_order_id ?? "") !== args.orderId
      || String(transactionMetadata.tes_payee_role ?? "") !== args.payeeRole
      || String(transactionMetadata.tes_payer_role ?? "") !== args.payerRole
      || String(transactionMetadata.tes_fee_payer ?? "") !== "payer"
      || String(transactionMetadata.tes_payer_party_id ?? "") !== args.payerPartyId
      || String(transactionMetadata.tes_payee_party_id ?? "") !== args.payeePartyId
      || String(transactionMetadata.tes_payout_account_id ?? "") !== args.payoutAccountId
      || String(tx.external_reference ?? "") !== expectedExternalReference) {
    throw new HttpError(409, "EscrowPay transaction amount, currency, parties or payee reference do not match the saved TES allocation. Manual reconciliation is required.", "reference_mismatch");
  }
  if (underReview) throw new HttpError(409, "EscrowPay has placed this payee transaction under review. No new checkout was opened.", "compliance_hold");
  if (["expired", "cancelled", "failed", "refunded", "overpaid", "partially_refunded"].includes(providerStatus)) {
    throw new HttpError(409, "This payee transaction is not reusable. Support reconciliation is required before another attempt.");
  }

  if (["partially_released", "released", "partially_refunded", "settled"].includes(providerStatus)) {
    throw new HttpError(409, "This payee transaction is already in settlement. It cannot be reused as a funding checkout; support reconciliation is required.");
  }
  if (providerStatus === "funded") {
    const fundedMinor = Number(tx.funded_minor ?? 0);
    const fundingFeeDeductedMinor = Number(tx.funding_fee_deducted_minor ?? record(payment.provider_metadata).funding_fee_deducted_minor ?? 0);
    const releasedMinor = Number(tx.released_minor ?? 0);
    const refundedMinor = Number(tx.refunded_minor ?? 0);
    const heldMinor = Number(tx.escrow_held_minor ?? tx.available_minor ?? fundedMinor - releasedMinor - refundedMinor);
    if (![fundedMinor, fundingFeeDeductedMinor, releasedMinor, refundedMinor, heldMinor].every(Number.isSafeInteger)
        || fundingFeeDeductedMinor < 0 || fundingFeeDeductedMinor !== 0 || fundedMinor + fundingFeeDeductedMinor !== args.amountMinor || releasedMinor !== 0 || refundedMinor !== 0 || heldMinor !== fundedMinor) {
      const { error: reviewError } = await args.db.from("payments").update({
        provider_last_status: providerStatus, provider_funded_amount: fundedMinor / 100,
        provider_metadata: { ...record(payment.provider_metadata), funding_fee_deducted_minor: fundingFeeDeductedMinor },
        status: "funding_review",
      }).eq("id", payment.id);
      if (reviewError) throw new HttpError(500, "Provider funding requires review, but the payment record could not be updated.");
      throw new HttpError(409, "EscrowPay reports a funding fee or held balance that does not match this payee allocation. Manual reconciliation is required.");
    }
    const { error: fundingUpdateError } = await args.db.from("payments").update({
      provider_last_status: providerStatus, provider_funded_amount: fundedMinor / 100,
      provider_released_amount: 0, provider_refunded_amount: 0,
      provider_funded_at: new Date().toISOString(),
      provider_settlement_status: "pending", refund_status: "not_requested", status: "funded",
    }).eq("id", payment.id);
    if (fundingUpdateError) throw new HttpError(500, "Provider funding was confirmed but the payment record could not be updated.");
    return { paymentId: payment.id, transactionId, checkoutUrl: null as string | null, funded: true, status: providerStatus, amountMinor: args.amountMinor };
  }

  if (["created", "draft"].includes(providerStatus)) {
    const version = Number(tx.version);
    if (!Number.isSafeInteger(version) || version < 1) throw new HttpError(502, "EscrowPay transaction version is unavailable; activation was not attempted.");
    await args.ep.request(`/transactions/${encodeURIComponent(transactionId)}/activate`, {
      method: "POST", idempotencyKey: await stableUuid(`order:${args.orderId}:payee:${args.payeeRole}:${args.payerRole}:activate`), body: { version },
    });
    tx = unwrapData(await args.ep.transaction(transactionId));
    providerStatus = String(tx.status ?? "").toLowerCase();
    const activatedUnderReview = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"].includes(providerStatus)
      || tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
    if (activatedUnderReview) throw new HttpError(409, "EscrowPay placed the transaction under review during activation. No checkout session was created.", "compliance_hold");
  }

  let checkoutUrl = typeof payment.provider_checkout_url === "string" ? payment.provider_checkout_url : null;
  let checkoutReference = typeof payment.provider_checkout_reference === "string" ? payment.provider_checkout_reference : null;
  if (!checkoutUrl) {
    const session = unwrapData(await args.ep.request<Record<string, unknown>>(
      `/transactions/${encodeURIComponent(transactionId)}/checkout-sessions`,
      {
        method: "POST",
        idempotencyKey: await stableUuid(`order:${args.orderId}:payee:${args.payeeRole}:${args.payerRole}:checkout`),
        body: { allowed_channels: ["bank_transfer"] },
      },
    ));
    checkoutUrl = typeof session.checkout_url === "string" ? session.checkout_url : null;
    checkoutReference = typeof session.id === "string" ? session.id : null;
  }
  if (!checkoutUrl || !checkoutUrl.startsWith("https://")) {
    throw new HttpError(502, "EscrowPay did not return a valid hosted checkout URL. Do not create another payment.");
  }
  const { error: saveLinkError } = await args.db.from("payments").update({
    provider_transaction_id: transactionId, provider_checkout_reference: checkoutReference,
    provider_checkout_url: checkoutUrl, provider_last_status: providerStatus || "awaiting_funding", status: "processing",
  }).eq("id", payment.id);
  if (saveLinkError) throw new HttpError(500, "Checkout was created but TES could not save the payment link. Retry through the same checkout.");
  return { paymentId: payment.id, transactionId, checkoutUrl, funded: false, status: providerStatus || "awaiting_funding", amountMinor: args.amountMinor };
}

async function syncOrderProviderStatus(db: EscrowPayDb, orderId: string) {
  const [{ data: rows, error: rowsError }, { data: order, error: orderError }] = await Promise.all([
    db.from("payments").select("payer_id,payee_id,amount,status,provider_last_status,provider_settlement_status,refund_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace"),
    db.from("orders").select("id,status,marketplace_resolution_status,marketplace_resolution_seller_percent,buyer_id,seller_id,total,platform_commission_pct,deal_agent_id")
      .eq("id", orderId).maybeSingle(),
  ]);
  if (rowsError || orderError) throw new HttpError(500, "Could not load provider payees or order for reconciliation.");
  if (!order || !rows?.length) return "pending";
  let dealAgentCommissionPct = 0;
  if (order.deal_agent_id) {
    const { data: deal, error: dealError } = await db.from("deals").select("commission_pct")
      .eq("order_id", orderId).eq("agent_id", order.deal_agent_id).limit(1).maybeSingle();
    if (dealError) throw new HttpError(500, "Could not load deal-agent commission for reconciliation.");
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
      if (riskStatusError) throw new HttpError(500, "Provider funding changed, but the order risk status could not be updated.");
    }
    if (state === "funded" && ["SUBMITTED", "APPROVED"].includes(order.status)) {
      const { error: fundingStatusError } = await db.from("orders").update({ status: "FUNDED" }).eq("id", orderId).in("status", ["SUBMITTED", "APPROVED"]);
      if (fundingStatusError) throw new HttpError(500, "All payees are funded, but the order status could not be updated.");
    } else if (state === "settled") {
      const { error: settledStatusError } = await db.from("orders").update({
        status: "SETTLED", settled_at: new Date().toISOString(),
        settlement_reason: order.marketplace_resolution_status === "closed_no_refund" ? "dispute_resolved" : "provider_reconciled_release",
      }).eq("id", orderId).neq("status", "REFUNDED");
      if (settledStatusError) throw new HttpError(500, "Provider settlement completed, but the order status could not be updated.");
    } else if (state === "refunded" || (state === "mixed_terminal" && order.marketplace_resolution_status === "approved_for_provider_refund")) {
      const { error: refundedStatusError } = await db.from("orders").update({ status: "REFUNDED", marketplace_resolution_status: "provider_refunded" }).eq("id", orderId);
      if (refundedStatusError) throw new HttpError(500, "Provider refund completed, but the order status could not be updated.");
    } else if (state === "mixed_terminal" && order.marketplace_resolution_status === "closed_no_refund") {
      const { error: disputeStatusError } = await db.from("orders").update({ status: "SETTLED", settled_at: new Date().toISOString(), settlement_reason: "dispute_resolved" }).eq("id", orderId);
      if (disputeStatusError) throw new HttpError(500, "The dispute settlement completed, but the order status could not be updated.");
    }
  
  }
  return state;
}

async function syncDeliveryFeePaidAt(db: EscrowPayDb, order: Record<string, unknown>) {
  const feeMinor = Math.round(Number(order.delivery_fee ?? 0) * 100);
  if (!Number.isSafeInteger(feeMinor) || feeMinor <= 0) return false;
  const { data: rows, error } = await db.from("payments").select("payer_id,amount,status,provider_last_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
    .eq("order_id", String(order.id)).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace");
  if (error) throw new HttpError(500, "Could not load delivery-fee payees for reconciliation.");
  const deliveryRows = (rows ?? []).filter((row) =>
    row.provider_metadata && typeof row.provider_metadata === "object"
      && (row.provider_metadata as Record<string, unknown>).payee_role === "delivery_agent"
  );
  const funded = deliveryFeeSharesFunded({
    feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
    buyerId: String(order.buyer_id), sellerId: String(order.seller_id),
    payments: deliveryRows.map((row) => ({
      payerId: String(row.payer_id), amount: Number(row.amount),
      payeeRole: String((row.provider_metadata as Record<string, unknown>).payee_role ?? ""), status: row.status,
      providerLastStatus: row.provider_last_status, providerFeePayer: String(record(row.provider_metadata).fee_payer ?? ""), providerFundedAmount: row.provider_funded_amount == null ? null : Number(row.provider_funded_amount),
      providerFundingFeeDeductedAmount: Number((row.provider_metadata as Record<string, unknown> | null)?.funding_fee_deducted_minor ?? 0) / 100,
      providerReleasedAmount: Number(row.provider_released_amount ?? 0), providerRefundedAmount: Number(row.provider_refunded_amount ?? 0),
    })),
  });
  if (funded) {
    const { error: feeUpdateError } = await db.from("orders").update({ fee_share_paid_at: new Date().toISOString() }).eq("id", String(order.id)).is("fee_share_paid_at", null);
    if (feeUpdateError) throw new HttpError(500, "Could not persist funded delivery-fee status.");
  }
  return funded;
}

async function resolvePaymentPayeePartyId(db: EscrowPayDb, payment: Record<string, unknown>) {
  const metadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
    ? payment.provider_metadata as Record<string, unknown> : {};
  const savedPartyId = typeof metadata.payee_party_id === "string" ? metadata.payee_party_id : "";
  const payoutAccountId = typeof metadata.payout_account_id === "string" ? metadata.payout_account_id : "";
  const role = String(metadata.payee_role ?? "");
  if (!savedPartyId || !payoutAccountId || payment.provider_environment !== providerEnvironment) {
    throw new HttpError(409, "The saved payee party, payout destination or test environment is missing. Manual reconciliation is required before release.");
  }

  let participantUserId = "";
  if (typeof payment.payee_id === "string") {
    if (role === "platform") throw new HttpError(409, "The platform payee cannot be linked to a user payout identity.");
    const { data: participant, error } = await db.from("marketplace_provider_participants").select("user_id,party_id,verification_status")
      .eq("user_id", payment.payee_id).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle();
    if (error) throw new HttpError(500, "Could not verify the current EscrowPay payee identity.");
    if (!participant || participant.party_id !== savedPartyId || participant.verification_status !== "verified") {
      throw new HttpError(409, "The payee party no longer matches the verified TES participant.");
    }
    participantUserId = String(participant.user_id);
  } else {
    if (role !== "platform" || Deno.env.get("ESCROWPAY_PLATFORM_PARTY_ID") !== savedPartyId) {
      throw new HttpError(409, "The platform payee party identity could not be verified.");
    }
    const { data: participant, error } = await db.from("marketplace_provider_participants").select("user_id,party_id,verification_status")
      .eq("party_id", savedPartyId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle();
    if (error) throw new HttpError(500, "Could not verify the platform EscrowPay party identity.");
    if (!participant || participant.verification_status !== "verified") {
      throw new HttpError(409, "The platform payee party is not provider-verified.");
    }
    participantUserId = String(participant.user_id);
  }

  const { data: payout, error: payoutError } = await db.from("marketplace_provider_payout_accounts")
    .select("user_id,provider_party_id,verification_status,payout_eligible,account_name_match")
    .eq("payout_account_id", payoutAccountId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle();
  if (payoutError) throw new HttpError(500, "Could not verify the saved EscrowPay payout destination.");
  if (!payout || String(payout.user_id) !== participantUserId || payout.provider_party_id !== savedPartyId
      || payout.verification_status !== "verified" || payout.payout_eligible !== true || payout.account_name_match !== true) {
    throw new HttpError(409, "The saved payee payout destination is no longer verified and eligible for release.");
  }
  return savedPartyId;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const body = await req.json();
    const action = body?.action;
    const systemRelease = action === "system_release";
    const systemRefund = action === "system_refund";
    const adminRelease = action === "admin_release";
    if (systemRelease || systemRefund) requireServiceRole(req, "Automatic EscrowPay operation");
    const userId = systemRelease || systemRefund ? "system" : await getCallerId(req);
    const db = serviceClient();
    const key = apiKey();
    if (!key) throw new HttpError(503, "EscrowPay test credentials are not configured.");
    const ep = createEscrowPayClient(key, fetch, providerEnvironment);

    if (action === "get_setup_status") {
      const [{ data: participant }, { data: payout }] = await Promise.all([
        db.from("marketplace_provider_participants").select("verification_status,subject_type").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
        db.from("marketplace_provider_payout_accounts").select("verification_status,payout_eligible,account_name_match,account_last4,bank_name").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("is_default", true).maybeSingle(),
      ]);
      return jsonResponse({
        participantVerified: participant?.verification_status === "verified",
        participantStatus: participant?.verification_status ?? "not_started",
        subjectType: participant?.subject_type ?? null,
        payoutAccountVerified: payout?.verification_status === "verified" && payout?.payout_eligible === true && payout?.account_name_match === true,
        payoutStatus: payout?.verification_status ?? "not_started",
        accountLast4: payout?.account_last4 ?? null,
        bankName: payout?.bank_name ?? null,
      });
    }

    if (action === "list_banks") {
      await enforceRateLimit(db, userId, "escrowpay:list_banks:minute", { limit: 10, windowMs: 60_000 }, "checking the bank list");
      await enforceRateLimit(db, userId, "escrowpay:list_banks:daily", { limit: 100, windowMs: 86_400_000 }, "checking the bank list today");
      const response = unwrapData(await ep.request<Record<string, unknown>>("/banks"));
      const banks = Array.isArray(response.banks) ? response.banks : Array.isArray(response.items) ? response.items : [];
      return jsonResponse({ banks });
    }

    if (action === "onboard_participant") {
      const { type, identifier, date_of_birth, company_type, consent } = body;
      const providerEmail = type === "business_registration" ? String(body.email ?? "").trim().toLowerCase() : "";
      if (!["nin", "bvn", "business_registration"].includes(type) || typeof identifier !== "string" || !identifier.trim() ||
          consent !== true || typeof body.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(body.idempotencyKey)) {
        throw new HttpError(400, "Valid identity details and explicit consent are required.");
      }
      if (type !== "business_registration" && !/^\d{4}-\d{2}-\d{2}$/.test(String(date_of_birth ?? ""))) {
        throw new HttpError(400, "Date of birth must use YYYY-MM-DD.");
      }
      if (type === "business_registration" && (!["rc", "bn", "it", "lp", "llp"].includes(company_type) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(providerEmail))) {
        throw new HttpError(400, "A valid CAC company type and registry email are required.");
      }
      const consentReference = await stableUuid("consent:" + userId + ":" + body.idempotencyKey);
      const { data: priorConsent, error: priorConsentError } = await db.from("marketplace_provider_consent_records")
        .select("consent_reference").eq("consent_reference", consentReference).maybeSingle();
      if (priorConsentError) throw new HttpError(500, "Could not check the existing identity consent record.");
      if (!priorConsent) {
        await enforceRateLimit(db, userId, "escrowpay:onboard:10m", { limit: 1, windowMs: 600_000 }, "starting identity verification");
        await enforceRateLimit(db, userId, "escrowpay:onboard:daily", { limit: 3, windowMs: 86_400_000 }, "starting identity verification today");
      }
      const [{ data: authUserResult, error: authUserError }, { data: profile }] = await Promise.all([
        db.auth.admin.getUserById(userId),
        db.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
      ]);
      const authUser = authUserResult?.user;
      if (authUserError || !authUser?.email || !authUser.email_confirmed_at) {
        throw new HttpError(409, "Verify the email address on your TES account before identity onboarding.");
      }
      if (!profile?.display_name?.trim()) throw new HttpError(409, "Add your legal name to your TES profile before identity onboarding.");
      const acceptedAt = new Date().toISOString();
      const { error: consentError } = await db.from("marketplace_provider_consent_records").upsert({
        consent_reference: consentReference, user_id: userId, provider_name: "escrowpay",
        consent_scope: "identity_verification", consent_version: "tes-escrowpay-identity-v1",
        identity_type: type, authenticated_email: authUser.email, accepted_at: acceptedAt,
      }, { onConflict: "consent_reference", ignoreDuplicates: true });
      if (consentError) throw new HttpError(500, "The identity-verification consent record could not be saved.");
      const { data: existing } = await db.from("marketplace_provider_participants").select("party_id,verification_status")
        .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("user_id", userId).maybeSingle();
      if (existing?.verification_status === "verified") return jsonResponse({ verified: true, partyId: existing.party_id, reused: true });
      const requestBody = {
        type, identifier: identifier.trim(), email: type === "business_registration" ? providerEmail : authUser.email, external_reference: userId,
        consent: true, consent_reference: consentReference, country_code: "NG",
        ...(type === "business_registration" ? { company_type } : { date_of_birth }),
      };
      const response = await ep.request<Record<string, unknown>>("/parties/onboard", { method: "POST", body: requestBody, idempotencyKey: await stableUuid(`onboard:${userId}:${body.idempotencyKey}`) });
      const data = unwrapData(response);
      const party = (data.party && typeof data.party === "object" ? data.party : data) as Record<string, unknown>;
      let identity = (data.identity && typeof data.identity === "object" ? data.identity : {}) as Record<string, unknown>;
      const partyId = typeof party.id === "string" ? party.id : null;
      if (!partyId) throw new HttpError(502, "EscrowPay did not return a party identifier.");
      if (!identity.verification_details || typeof identity.verification_details !== "object") {
        const reread = unwrapData(await ep.request<Record<string, unknown>>(`/parties/${encodeURIComponent(partyId)}`));
        const rereadIdentity = (reread.identity && typeof reread.identity === "object" ? reread.identity : {}) as Record<string, unknown>;
        if (Object.keys(rereadIdentity).length) identity = rereadIdentity;
      }
      const identityStatus = String(identity.verification_status ?? party.verification_status ?? data.status ?? "").toLowerCase();
      const details = (identity.verification_details && typeof identity.verification_details === "object" ? identity.verification_details : {}) as Record<string, unknown>;
      const providerName = type === "business_registration"
        ? details.company_name
        : details.full_name ?? [details.first_name, details.middle_name, details.last_name].filter(Boolean).join(" ");
      const providerVerified = ["verified", "approved", "active"].includes(identityStatus);
      const verifiedNameMatch = providerVerified && identityNameMatches(profile.display_name, providerName);
      const verified = providerVerified && verifiedNameMatch;
      const checkedAt = new Date().toISOString();
      const verificationStatus = verified ? "verified" : identityStatus === "rejected" || (providerVerified && !verifiedNameMatch) ? "rejected" : "pending";
      const { data: recorded, error } = await db.rpc("record_escrowpay_participant_verification", {
        p_user_id: userId,
        p_expected_profile_name: profile.display_name,
        p_party_id: partyId,
        p_subject_type: type === "business_registration" ? "business" : "individual",
        p_verification_status: verificationStatus,
        p_verified_name_match: verifiedNameMatch,
        p_verified_at: verified ? checkedAt : null,
        p_last_checked_at: checkedAt,
        p_safe_metadata: { masked_identifier: identity.masked_identifier ?? null, verification_reason: providerVerified && !verifiedNameMatch ? "profile_name_mismatch" : identity.verification_reason ?? null },
      });
      if (error?.code === "40001") throw new HttpError(409, "Your profile name changed while identity verification was processing. Review your name and start verification again.");
      if (error) throw new HttpError(500, "Could not save the provider verification outcome.");
      const identityLocked = recorded === true;
      return jsonResponse({ verified: identityLocked, partyId, status: providerVerified && !verifiedNameMatch ? "name_mismatch" : identityStatus });
    }

    if (action === "register_payout_account") {
      await enforceRateLimit(db, userId, "escrowpay:payout-account:hour", { limit: 3, windowMs: 3_600_000 }, "registering payout accounts");
      await enforceRateLimit(db, userId, "escrowpay:payout-account:daily", { limit: 10, windowMs: 86_400_000 }, "registering payout accounts today");
      const { bank_code, account_number } = body;
      if (typeof bank_code !== "string" || !bank_code.trim() || typeof account_number !== "string" || !/^\d{10}$/.test(account_number)) {
        throw new HttpError(400, "Select a bank and enter a valid 10-digit account number.");
      }
      const { data: participant } = await db.from("marketplace_provider_participants").select("party_id,verification_status")
        .eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle();
      if (!participant || participant.verification_status !== "verified" || !participant.party_id) throw new HttpError(409, "Complete EscrowPay participant verification first.");
      const accountFingerprint = (await digest(account_number)).slice(0, 24);
      const created = await ep.request<Record<string, unknown>>("/payout-accounts", {
        method: "POST", idempotencyKey: await stableUuid(`payout:${userId}:${bank_code}:${accountFingerprint}`),
        body: { owner_type: "party", owner_id: participant.party_id, bank_code: bank_code.trim(), account_number, is_default: true },
      });
      const account = unwrapData(created);
      const payoutId = typeof account.id === "string" ? account.id : typeof account.payout_account_id === "string" ? account.payout_account_id : null;
      if (!payoutId) throw new HttpError(502, "EscrowPay did not return a payout account identifier.");
      await ep.request(`/payout-accounts/${encodeURIComponent(payoutId)}/verify`, { method: "POST", idempotencyKey: await stableUuid(`payout-verify:${payoutId}`) });
      const checked = unwrapData(await ep.request<Record<string, unknown>>(`/payout-accounts/${encodeURIComponent(payoutId)}`));
      const eligible = checked.payout_eligible === true || checked.eligible === true;
      const status = String(checked.status ?? checked.verification_status ?? "").toLowerCase();
      const nameMatch = checked.account_name_match === true || checked.name_match === true;
      const verified = eligible && nameMatch && ["verified", "active", "eligible"].includes(status);
      const { error } = await db.from("marketplace_provider_payout_accounts").upsert({
        user_id: userId, provider_name: "escrowpay", provider_environment: providerEnvironment, provider_party_id: participant.party_id,
        payout_account_id: payoutId, bank_code: bank_code.trim(),
        bank_name: typeof checked.bank_name === "string" ? checked.bank_name : null,
        account_last4: account_number.slice(-4), account_name_match: nameMatch,
        verification_status: verified ? "verified" : "pending", payout_eligible: eligible, is_default: true,
        safe_metadata: { status: checked.status ?? checked.verification_status ?? null, name_match_reported: checked.account_name_match ?? checked.name_match ?? null },
        updated_at: new Date().toISOString(),
      }, { onConflict: "provider_name,provider_environment,payout_account_id" });
      if (error) throw new HttpError(500, "Could not save the verified payout account.");
      return jsonResponse({ verified, payoutEligible: eligible, payoutAccountId: payoutId, accountLast4: account_number.slice(-4) });
    }

    if (action === "create_checkout") {
      await enforceRateLimit(db, userId, "escrowpay:checkout:hour", { limit: 5, windowMs: 3_600_000 }, "starting checkouts");
      await enforceRateLimit(db, userId, "escrowpay:checkout:daily", { limit: 20, windowMs: 86_400_000 }, "starting checkouts today");
      const orderId = body.orderId;
      if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
      const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,status,total,currency,fulfillment_type,terms_accepted_at,buyer_purchase_terms_accepted_at,platform_commission_pct,marketplace_resolution_status,marketplace_resolution_seller_percent,delivered_at,receipt_confirmed_at,deal_agent_id").eq("id", orderId).maybeSingle();
      if (!order) throw new HttpError(404, "Order not found.");
      if (order.buyer_id === order.seller_id) throw new HttpError(409, "A buyer cannot purchase their own order.");
      if (!["pickup", "seller_delivery"].includes(String(order.fulfillment_type ?? ""))) throw new HttpError(409, "EscrowPay checkout is available only for orders explicitly agreed as pickup or seller delivery.");
      if (order.buyer_id !== userId) throw new HttpError(403, "Only the buyer can start checkout.");
      if (!["SUBMITTED", "APPROVED"].includes(order.status) || (!order.terms_accepted_at && !order.buyer_purchase_terms_accepted_at)) throw new HttpError(409, "The order and its terms must be accepted before checkout.");
      if (String(order.currency ?? "").toUpperCase() !== "NGN") throw new HttpError(409, "Only NGN orders are supported.");
      if (order.marketplace_resolution_status === "open") throw new HttpError(409, "This order is under dispute.");

      let dealAgentCommissionPct = 0;
      if (order.deal_agent_id) {
        const { data: deal } = await db.from("deals").select("commission_pct")
          .eq("order_id", orderId).eq("agent_id", order.deal_agent_id).limit(1).maybeSingle();
        if (!deal) throw new HttpError(409, "The deal-agent commission could not be verified. Checkout is blocked.");
        dealAgentCommissionPct = Number(deal.commission_pct ?? 0);
      }
      let plan: ReturnType<typeof buildOrderPaymentPlan>;
      try {
        plan = buildOrderPaymentPlan({
          buyerId: order.buyer_id, sellerId: order.seller_id, total: Number(order.total),
          platformCommissionPct: Number(order.platform_commission_pct ?? 0),
          dealAgentId: order.deal_agent_id, dealAgentCommissionPct,
        });
      } catch (error) {
        throw new HttpError(409, error instanceof Error ? error.message : "Order payee allocation is invalid.");
      }

      const { data: legacyRows, error: legacyError } = await db.from("payments")
        .select("id,provider_metadata,provider_transaction_id")
        .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment)
        .eq("payment_model", "escrowpay_marketplace");
      if (legacyError) throw new HttpError(500, "Could not inspect existing EscrowPay payment attempts.");
      if ((legacyRows ?? []).some((row) => !row.provider_metadata || typeof row.provider_metadata !== "object" || !(row.provider_metadata as Record<string, unknown>).payee_role)) {
        throw new HttpError(409, "A single-payee EscrowPay checkout already exists for this order. It cannot be converted after funding has started; support review is required.");
      }

      const userPayeeIds = [...new Set(plan.payments.map((p) => p.payeeId).filter((id): id is string => Boolean(id)))];
      const participantIds = [...new Set([userId, ...userPayeeIds])];
      const [{ data: participants }, { data: payouts }] = await Promise.all([
        db.from("marketplace_provider_participants").select("user_id,party_id,verification_status")
          .in("user_id", participantIds).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment),
        db.from("marketplace_provider_payout_accounts").select("user_id,payout_account_id,provider_party_id,payout_eligible,verification_status,account_name_match")
          .in("user_id", userPayeeIds).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("is_default", true),
      ]);
      const participantByUser = new Map((participants ?? []).map((row) => [row.user_id, row]));
      const payoutByUser = new Map((payouts ?? []).map((row) => [row.user_id, row]));
      const buyer = participantByUser.get(userId);
      if (!buyer || buyer.verification_status !== "verified" || !buyer.party_id) throw new HttpError(409, "The buyer must complete EscrowPay identity verification before checkout.");

      let platformPartyId: string | null = null;
      let platformPayoutId: string | null = null;
      if (plan.payments.some((p) => p.payeeRole === "platform")) {
        platformPartyId = Deno.env.get("ESCROWPAY_PLATFORM_PARTY_ID") ?? null;
        platformPayoutId = Deno.env.get("ESCROWPAY_PLATFORM_PAYOUT_ACCOUNT_ID") ?? null;
        if (!platformPartyId || !platformPayoutId) throw new HttpError(409, "The platform business payout destination is not verified. The current commission cannot be collected until platform KYB and payout setup are complete.");
        const [{ data: platformParticipant, error: platformParticipantError }, { data: platformPayout, error: platformPayoutError }] = await Promise.all([
          db.from("marketplace_provider_participants").select("user_id,party_id,verification_status")
            .eq("party_id", platformPartyId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
          db.from("marketplace_provider_payout_accounts").select("user_id,payout_account_id,provider_party_id,payout_eligible,verification_status,account_name_match")
            .eq("payout_account_id", platformPayoutId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
        ]);
        if (platformParticipantError || platformPayoutError) throw new HttpError(500, "Could not verify the platform EscrowPay party and payout destination.");
        if (!platformParticipant || platformParticipant.verification_status !== "verified" || !platformPayout ||
            String(platformPayout.user_id) !== String(platformParticipant.user_id) ||
            platformPayout.provider_party_id !== platformPartyId || platformPayout.verification_status !== "verified" ||
            !platformPayout.payout_eligible || platformPayout.account_name_match !== true) {
          throw new HttpError(409, "The platform business payout destination is not provider-verified. No checkout was created.");
        }
      }

      const checkoutLinks: Array<{ payeeRole: string; amountMinor: number; checkoutUrl: string; status: string }> = [];
      let fundedCount = 0;
      for (const planned of plan.payments) {
        let payeePartyId: string;
        let payoutAccountId: string;
        if (planned.payeeRole === "platform") {
          if (!platformPartyId || !platformPayoutId) throw new HttpError(409, "Platform payout setup is incomplete.");
          payeePartyId = platformPartyId; payoutAccountId = platformPayoutId;
        } else {
          const participant = planned.payeeId ? participantByUser.get(planned.payeeId) : null;
          const payout = planned.payeeId ? payoutByUser.get(planned.payeeId) : null;
          if (!participant || participant.verification_status !== "verified") throw new HttpError(409, `${planned.payeeRole.replace("_", " ")} must complete EscrowPay identity verification before checkout.`);
          if (!payout || payout.provider_party_id !== participant.party_id || payout.verification_status !== "verified" || !payout.payout_eligible || payout.account_name_match !== true) {
            throw new HttpError(409, `${planned.payeeRole.replace("_", " ")} must have a verified, eligible payout account with a provider-confirmed account-name match.`);
          }
          payeePartyId = participant.party_id; payoutAccountId = payout.payout_account_id;
        }
        const result = await createOrReuseCheckout({
          db, ep, orderId, payerId: userId, payerRole: "buyer", payerPartyId: buyer.party_id,
          payeeId: planned.payeeId, payeeRole: planned.payeeRole, payeePartyId, payoutAccountId,
          amountMinor: planned.amountMinor, description: `TES order ${orderId} — ${planned.payeeRole.replace("_", " ")}`,
        });
        if (result.funded) fundedCount++;
        else if (result.checkoutUrl) checkoutLinks.push({
          payeeRole: planned.payeeRole, amountMinor: planned.amountMinor, checkoutUrl: result.checkoutUrl, status: result.status,
        });
      }
      await syncOrderProviderStatus(db, orderId);
      const allFunded = fundedCount === plan.payments.length;
      return jsonResponse({
        checkoutLinks, checkoutUrl: checkoutLinks.length === 1 ? checkoutLinks[0].checkoutUrl : null,
        paymentCount: plan.payments.length, fundedCount, allFunded, totalMinor: plan.totalMinor, environment: "test",
      });
    }

    if (action === "create_delivery_fee_checkout") {
      await enforceRateLimit(db, userId, "escrowpay:delivery-fee:hour", { limit: 5, windowMs: 3_600_000 }, "starting delivery-fee checkouts");
      await enforceRateLimit(db, userId, "escrowpay:delivery-fee:daily", { limit: 20, windowMs: 86_400_000 }, "starting delivery-fee checkouts today");
      const orderId = body.orderId;
      if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
      const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,status,delivery_fee,fee_payer,agent_id,delivery_selection_mode,delivery_agent_agreed_by_buyer,delivery_agent_agreed_by_seller,fee_share_paid_at")
        .eq("id", orderId).maybeSingle();
      if (!order) throw new HttpError(404, "Order not found.");
      const payerRole = order.buyer_id === userId ? "buyer" : order.seller_id === userId ? "seller" : null;
      if (!payerRole) throw new HttpError(403, "Only the buyer or seller can fund the agreed delivery fee.");
      if (!["FUNDED", "IN_FULFILLMENT"].includes(order.status)) throw new HttpError(409, "The order must be funded before its delivery fee can be collected.");
      const feeMinor = Math.round(Number(order.delivery_fee ?? 0) * 100);
      if (!Number.isSafeInteger(feeMinor) || feeMinor < 0) throw new HttpError(409, "The delivery fee is invalid.");
      if (feeMinor === 0) return jsonResponse({ notRequired: true, amountMinor: 0 });
      if (!order.agent_id) throw new HttpError(409, "The selected transporter must accept the assignment before the delivery fee can be funded.");
      if (order.delivery_selection_mode === "buyer_seller_agree" && !(order.delivery_agent_agreed_by_buyer && order.delivery_agent_agreed_by_seller)) {
        throw new HttpError(409, "Both buyer and seller must agree to the selected transporter before funding the delivery fee.");
      }

      let plan: ReturnType<typeof buildDeliveryFeePaymentPlan>;
      try {
        plan = buildDeliveryFeePaymentPlan({
          feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
          buyerId: order.buyer_id, sellerId: order.seller_id, transporterId: order.agent_id,
        });
      } catch (error) {
        throw new HttpError(409, error instanceof Error ? error.message : "Delivery-fee allocation is invalid.");
      }
      const { data: existingFeeRows, error: existingFeeError } = await db.from("payments")
        .select("payer_id,amount,status,provider_last_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
        .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace");
      if (existingFeeError) throw new HttpError(500, "Could not verify existing delivery-fee transactions.");
      const legacyDeliveryRows = (existingFeeRows ?? []).filter((row) => {
        const metadata = row.provider_metadata && typeof row.provider_metadata === "object" ? row.provider_metadata as Record<string, unknown> : {};
        return !metadata.payee_role;
      });
      if (legacyDeliveryRows.length) throw new HttpError(409, "A legacy single-payee EscrowPay transaction exists for this order. Delivery-fee migration requires manual reconciliation before another checkout.");
      const deliveryRows = (existingFeeRows ?? []).filter((row) =>
        row.provider_metadata && typeof row.provider_metadata === "object"
          && (row.provider_metadata as Record<string, unknown>).payee_role === "delivery_agent"
      );
      const providerFeeFunded = deliveryFeeSharesFunded({
        feeMinor, payer: (order.fee_payer ?? "seller_pays") as FeePayer,
        buyerId: order.buyer_id, sellerId: order.seller_id,
        payments: deliveryRows.map((row) => ({
          payerId: row.payer_id, amount: Number(row.amount),
          payeeRole: String((row.provider_metadata as Record<string, unknown>).payee_role ?? ""),
          providerLastStatus: row.provider_last_status, status: row.status,
          providerFundedAmount: row.provider_funded_amount == null ? null : Number(row.provider_funded_amount),
          providerFundingFeeDeductedAmount: Number((row.provider_metadata as Record<string, unknown>).funding_fee_deducted_minor ?? 0) / 100,
          providerReleasedAmount: Number(row.provider_released_amount ?? 0), providerRefundedAmount: Number(row.provider_refunded_amount ?? 0),
        })),
      });
      if (providerFeeFunded) {
        await syncDeliveryFeePaidAt(db, order as unknown as Record<string, unknown>);
        return jsonResponse({ alreadyFunded: true, amountMinor: feeMinor });
      }
      const planned = plan.payments.find((p) => p.payerId === userId);
      if (!planned) return jsonResponse({ notRequired: true, amountMinor: 0 });

      const [{ data: payer }, { data: transporter }, { data: transporterPayout }] = await Promise.all([
        db.from("marketplace_provider_participants").select("party_id,verification_status")
          .eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
        db.from("marketplace_provider_participants").select("party_id,verification_status")
          .eq("user_id", order.agent_id).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
        db.from("marketplace_provider_payout_accounts").select("payout_account_id,provider_party_id,payout_eligible,verification_status,account_name_match")
          .eq("user_id", order.agent_id).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("is_default", true).maybeSingle(),
      ]);
      if (!payer || payer.verification_status !== "verified" || !payer.party_id) throw new HttpError(409, "Complete EscrowPay identity verification before paying the delivery fee.");
      if (!transporter || transporter.verification_status !== "verified" || !transporter.party_id || !transporterPayout ||
          transporterPayout.provider_party_id !== transporter.party_id || transporterPayout.verification_status !== "verified" || !transporterPayout.payout_eligible || transporterPayout.account_name_match !== true) {
        throw new HttpError(409, "The assigned transporter must be on TES and have a verified EscrowPay payout destination before the delivery fee can be funded.");
      }
      const result = await createOrReuseCheckout({
        db, ep, orderId, payerId: userId, payerRole, payerPartyId: payer.party_id,
        payeeId: order.agent_id, payeeRole: "delivery_agent", payeePartyId: transporter.party_id,
        payoutAccountId: transporterPayout.payout_account_id, amountMinor: planned.amountMinor,
        description: `TES delivery fee for order ${orderId}`,
      });
      await syncDeliveryFeePaidAt(db, order);
      await syncOrderProviderStatus(db, orderId);
      if (result.funded) return jsonResponse({ alreadyFunded: true, amountMinor: planned.amountMinor, transactionId: result.transactionId });
      return jsonResponse({ checkoutUrl: result.checkoutUrl, amountMinor: planned.amountMinor, payerRole, transactionId: result.transactionId, reused: result.status === "awaiting_funding" });
    }

    if (action === "reconcile") {
      await enforceRateLimit(db, userId, "escrowpay:reconcile:hour", { limit: 30, windowMs: 3_600_000 }, "checking payment reconciliation");
      await enforceRateLimit(db, userId, "escrowpay:reconcile:daily", { limit: 120, windowMs: 86_400_000 }, "checking payment reconciliation today");
      const transactionId = body.transactionId;
      if (typeof transactionId !== "string") throw new HttpError(400, "transactionId is required.");
      const { data: payment, error: paymentError } = await db.from("payments")
        .select("id,order_id,payer_id,payee_id,amount,currency,provider_metadata,provider_transaction_id,provider_funded_amount,provider_funded_at")
        .eq("provider_name", "escrowpay").eq("provider_transaction_id", transactionId).maybeSingle();
      if (paymentError) throw new HttpError(500, "Could not load the saved provider payment.");
      if (!payment) throw new HttpError(404, "EscrowPay payment not found.");
      const { data: order, error: orderError } = await db.from("orders").select("*").eq("id", payment.order_id).maybeSingle();
      if (orderError) throw new HttpError(500, "Could not load the order for reconciliation.");
      if (!order) throw new HttpError(404, "The order for this provider payment was not found.");
      const { data: admin, error: adminError } = await db.from("profiles").select("is_platform_admin").eq("id", userId).maybeSingle();
      if (adminError) throw new HttpError(500, "Could not verify administrator access.");
      const isPlatformAdmin = admin?.is_platform_admin === true;
      if (isPlatformAdmin) {
        await requireMfa(req, db, userId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
      } else if (order.buyer_id !== userId && order.seller_id !== userId && order.agent_id !== userId && order.deal_agent_id !== userId) {
        throw new HttpError(403, "Only order participants or an AAL2 platform administrator can view reconciliation.");
      }
      const tx = unwrapData(await ep.transaction(transactionId));
      const transactionMetadata = tx.metadata && typeof tx.metadata === "object"
        ? tx.metadata as Record<string, unknown> : {};
      const savedMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
        ? payment.provider_metadata as Record<string, unknown> : {};
      const transactionOrderId = String(transactionMetadata.tes_order_id ?? String(tx.external_reference ?? "").split(":")[0]);
      const expectedMinor = Math.round(Number(payment.amount) * 100);
      const actualMinor = Number(tx.amount_minor ?? 0);
      if (!Number.isSafeInteger(actualMinor) || actualMinor !== expectedMinor
          || String(tx.currency ?? "").toUpperCase() !== String(payment.currency ?? "").toUpperCase()
          || transactionOrderId !== payment.order_id) {
        throw new HttpError(409, "Provider transaction amount, currency or order reference does not match the saved payment.", "reference_mismatch");
      }
      if (typeof savedMetadata.payee_role === "string") {
        const expectedExternalReference = `${payment.order_id}:${savedMetadata.payee_role}:${String(savedMetadata.payer_role ?? "")}`;
        if (String(transactionMetadata.tes_payee_role ?? "") !== savedMetadata.payee_role
            || String(transactionMetadata.tes_payer_role ?? "") !== String(savedMetadata.payer_role ?? "")
            || String(transactionMetadata.tes_fee_payer ?? "") !== "payer"
            || String(transactionMetadata.tes_payer_party_id ?? "") !== String(savedMetadata.payer_party_id ?? "")
            || String(transactionMetadata.tes_payee_party_id ?? "") !== String(savedMetadata.payee_party_id ?? "")
            || String(transactionMetadata.tes_payout_account_id ?? "") !== String(savedMetadata.payout_account_id ?? "")
            || String(tx.external_reference ?? "") !== expectedExternalReference) {
          throw new HttpError(409, "Provider transaction parties or payee reference do not match the saved payment.", "reference_mismatch");
        }
      }
      const status = String(tx.status ?? "").toLowerCase();
      const hold = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"].includes(status)
        || tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      const fundedMinor = Number(tx.funded_minor ?? 0);
      const fundingFeeDeductedMinor = Number(tx.funding_fee_deducted_minor ?? savedMetadata.funding_fee_deducted_minor ?? 0);
      const releasedMinor = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refundedMinor = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const heldMinor = Number(tx.escrow_held_minor ?? tx.available_minor ?? fundedMinor - releasedMinor - refundedMinor);
      if (![fundedMinor, releasedMinor, refundedMinor, heldMinor].every(Number.isSafeInteger)
          || fundedMinor < 0 || releasedMinor < 0 || refundedMinor < 0 || heldMinor < 0
          || releasedMinor + refundedMinor + heldMinor !== fundedMinor) {
        throw new HttpError(409, "EscrowPay returned inconsistent funding, release or refund balances. Manual reconciliation is required.");
      }
      const fullyRefunded = fundedMinor > 0 && refundedMinor === fundedMinor;
      const fullySettled = fundedMinor > 0 && releasedMinor + refundedMinor === fundedMinor;
      const fundingFeeValid = Number.isSafeInteger(fundingFeeDeductedMinor) && fundingFeeDeductedMinor >= 0;
      const fundingReview = hold || ((status === "funded" || fullyRefunded || fullySettled) && (!fundingFeeValid || fundingFeeDeductedMinor !== 0 || fundedMinor + fundingFeeDeductedMinor !== expectedMinor));
      const fullyFundedAndHeld = status === "funded" && !hold && !fundingReview && releasedMinor === 0 && refundedMinor === 0;
      const { error: updateError } = await db.from("payments").update({
        provider_last_status: status,
        provider_metadata: { ...savedMetadata, fee_payer: "payer", compliance_hold: hold, provider_compliance_hold: hold, funding_fee_deducted_minor: fundingFeeValid ? fundingFeeDeductedMinor : null },
        provider_funded_amount: fundedMinor / 100,
        provider_released_amount: releasedMinor / 100,
        provider_refunded_amount: refundedMinor / 100,
        provider_funded_at: fundedMinor > 0 ? (payment.provider_funded_at ?? new Date().toISOString()) : null,
        provider_released_at: releasedMinor > 0 ? new Date().toISOString() : null,
        provider_refunded_at: refundedMinor > 0 ? new Date().toISOString() : null,
        provider_settlement_status: fullySettled && !fundingReview ? "settled" : "pending",
        refund_status: fullyRefunded ? "succeeded" : refundedMinor > 0 ? "processing" : "not_requested",
        status: hold || fundingReview ? "funding_review" : fullyRefunded ? "refunded" : fullySettled ? "settled" : fullyFundedAndHeld ? "funded" : "processing",
      }).eq("id", payment.id);
      if (updateError) throw new HttpError(500, "Could not save provider status.");
      await syncOrderProviderStatus(db, payment.order_id);
      await syncDeliveryFeePaidAt(db, order as unknown as Record<string, unknown>);
      return jsonResponse({ status, fundedMinor, releasedMinor, refundedMinor, heldMinor, transactionId, providerUpdatedAt: tx.updated_at ?? null });
    }

    if (action === "release" || action === "refund" || action === "system_release" || action === "system_refund" || action === "admin_release") {
      const orderId = body.orderId;
      if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
      let paymentQuery = db.from("payments").select("*")
        .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment)
        .eq("payment_model", "escrowpay_marketplace").eq("order_id", orderId);
      if (typeof body.paymentId === "string") paymentQuery = paymentQuery.eq("id", body.paymentId);
      const { data: payment, error: paymentLookupError } = await paymentQuery.maybeSingle();
      if (paymentLookupError) throw new HttpError(409, "paymentId is required when an order has multiple payee transactions.");
      if (!payment?.provider_transaction_id) throw new HttpError(404, "EscrowPay payee payment was not found.");
      const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
      if (!order) throw new HttpError(404, "Order was not found.");
      if (action === "release" || action === "system_release" || action === "admin_release") {
        if (Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true") {
          throw new HttpError(503, "Provider payout destination has not been verified in sandbox. No release was sent.", "release_destination_unverified");
        }
      }
      if (action === "refund" || action === "system_refund") {
        if (Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true") {
          throw new HttpError(503, "Provider refund-to-original-payer behaviour has not been verified in sandbox. No refund was sent.", "refund_behaviour_unverified");
        }
      }
      const tx = unwrapData(await ep.transaction(payment.provider_transaction_id));
      const txStatus = String(tx.status ?? "").toLowerCase();
      const txMetadata = record(tx.metadata);
      const savedPaymentMetadata = record(payment.provider_metadata);
      const expectedExternalReference = `${payment.order_id}:${String(savedPaymentMetadata.payee_role ?? "")}:${String(savedPaymentMetadata.payer_role ?? "")}`;
      if (String(txMetadata.tes_order_id ?? "") !== String(payment.order_id)
          || String(txMetadata.tes_payee_role ?? "") !== String(savedPaymentMetadata.payee_role ?? "")
          || String(txMetadata.tes_payer_role ?? "") !== String(savedPaymentMetadata.payer_role ?? "")
          || String(txMetadata.tes_fee_payer ?? "") !== "payer"
          || String(txMetadata.tes_payer_party_id ?? "") !== String(savedPaymentMetadata.payer_party_id ?? "")
          || String(txMetadata.tes_payee_party_id ?? "") !== String(savedPaymentMetadata.payee_party_id ?? "")
          || String(txMetadata.tes_payout_account_id ?? "") !== String(savedPaymentMetadata.payout_account_id ?? "")
          || String(tx.external_reference ?? "") !== expectedExternalReference) {
        throw new HttpError(409, "Provider transaction identity or fee configuration does not match the saved payee allocation. No funds operation was sent.", "reference_mismatch");
      }
      const underReview = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"].includes(txStatus) ||
        tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      if (underReview) throw new HttpError(409, "EscrowPay has placed this transaction under review. No funds operation was sent.", "compliance_hold");
      const releaseOperation = ["release", "system_release", "admin_release"].includes(action);
      const fundedMinor = Number(tx.funded_minor ?? 0);
      const fundingFeeDeductedMinor = Number(tx.funding_fee_deducted_minor ?? record(payment.provider_metadata).funding_fee_deducted_minor ?? 0);
      const expectedMinor = Math.round(Number(payment.amount) * 100);
      if (!Number.isSafeInteger(fundingFeeDeductedMinor) || fundingFeeDeductedMinor < 0
          || fundingFeeDeductedMinor !== 0 || fundedMinor + fundingFeeDeductedMinor !== expectedMinor) {
        throw new HttpError(409, "Provider-held funds do not match the agreed payee allocation after funding fees. No release or refund was sent.", "funding_review");
      }
      const releasedMinor = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refundedMinor = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const alreadyReleased = releaseOperation && fundedMinor > 0 && releasedMinor > 0 && releasedMinor >= fundedMinor - refundedMinor;
      const alreadyRefunded = !releaseOperation && fundedMinor > 0 && releasedMinor === 0 && refundedMinor >= fundedMinor;
      const allowedStatuses = releaseOperation ? ["funded", "partially_released"] : ["funded", "partially_refunded"];
      if (!alreadyReleased && !alreadyRefunded && !allowedStatuses.includes(txStatus)) {
        throw new HttpError(409, "Provider status is not eligible for this funds operation. Reconcile the transaction before moving funds.", "funding_not_final");
      }
      const availableMinor = Number(tx.escrow_held_minor ?? tx.available_minor ?? (fundedMinor - releasedMinor - refundedMinor));
      if (![fundedMinor, releasedMinor, refundedMinor, availableMinor].every(Number.isSafeInteger) ||
          fundedMinor <= 0 || releasedMinor < 0 || refundedMinor < 0 ||
          (!alreadyReleased && !alreadyRefunded && availableMinor <= 0) ||
          availableMinor > fundedMinor - releasedMinor - refundedMinor) {
        throw new HttpError(409, "EscrowPay did not return a consistent held-funds balance. No funds operation was sent.", "provider_balance_unverified");
      }

      if (action === "release" || action === "system_release" || action === "admin_release") {
        if (adminRelease) {
          const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", userId).maybeSingle();
          if (!admin?.is_platform_admin) throw new HttpError(403, "Only a platform administrator can execute a dispute release.");
          await requireMfa(req, db, userId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
          const role = String(savedPaymentMetadata.payee_role ?? "");
          const sellerPercent = Number(order.marketplace_resolution_seller_percent);
          const resolutionStatus = String(order.marketplace_resolution_status ?? "");
          const deliveryCompleted = Boolean(order.delivered_at || order.receipt_confirmed_at);
          const releaseAuthorized =
            (sellerPercent === 100 && resolutionStatus === "closed_no_refund" && (role !== "delivery_agent" || deliveryCompleted))
            || (sellerPercent === 0 && ["approved_for_provider_refund", "provider_refunded"].includes(resolutionStatus) && role === "delivery_agent" && deliveryCompleted);
          if (!releaseAuthorized) throw new HttpError(409, "This payee is not eligible for release under the immutable dispute decision.");
          if (!alreadyReleased && order.status !== "DISPUTED") {
            throw new HttpError(409, "Dispute release requires an open dispute with a recorded admin decision.");
          }
          if (alreadyReleased && !["SETTLED", "REFUNDED", "DISPUTED", "CLOSED"].includes(order.status)) {
            throw new HttpError(409, "The order is not in a state that can confirm this completed release.");
          }
        } else {
          if (!systemRelease && order.buyer_id !== userId) throw new HttpError(403, "Only the buyer can authorize an early or scheduled release.");
          if (!alreadyReleased && (order.status !== "DELIVERED_PENDING_REVIEW" ||
              (!systemRelease && !order.receipt_confirmed_at) || order.marketplace_resolution_status === "open")) {
            throw new HttpError(409, "Release requires a valid delivery-review state and no open dispute.");
          }
        }
        if (alreadyReleased) {
          const { error: paymentUpdateError } = await db.from("payments").update({
            provider_released_amount: releasedMinor / 100, provider_released_at: new Date().toISOString(),
            provider_last_status: txStatus, provider_settlement_status: "settled", status: "settled", settled_at: new Date().toISOString(),
          }).eq("id", payment.id);
          if (paymentUpdateError) throw new HttpError(500, "EscrowPay confirms the release, but TES could not persist the payee settlement.");
          await syncOrderProviderStatus(db, orderId);
          return jsonResponse({ ok: true, reused: true, fully_released: true, released_minor: releasedMinor });
        }
        const early = !systemRelease && !adminRelease && body.early === true;
        const inspectionEnd = order.inspection_ends_at ? new Date(order.inspection_ends_at).getTime() : 0;
        if (!early && !systemRelease && !adminRelease && inspectionEnd > Date.now()) throw new HttpError(409, "The inspection period has not ended.");
        if (body.amountMinor !== undefined) throw new HttpError(400, "Release amount is calculated from the provider-confirmed held balance; client-supplied amounts are not accepted.");
        const amountMinor = availableMinor;
        if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new HttpError(400, "Release amount must be a positive integer in minor units.");
        const operation = amountMinor === availableMinor ? "release" : "partial_release";
        const idempotencyKey = await stableUuid(`tes:${operation}:${orderId}:${payment.id}:${amountMinor}`);
        const fingerprint = await digest(`${payment.provider_transaction_id}:${operation}:${amountMinor}:NGN`);
        const { data: prior, error: priorError } = await db.from("marketplace_provider_operations").select("id,status,response_summary")
          .eq("idempotency_key", idempotencyKey).maybeSingle();
        if (priorError) throw new HttpError(500, "Could not check the prior release operation before retrying.");
        
        const priorSummary = prior?.response_summary && typeof prior.response_summary === "object" ? prior.response_summary as Record<string, unknown> : {};
        const baselineReleased = Number(priorSummary.baseline_released_minor ?? releasedMinor);
        if (prior && releasedMinor >= baselineReleased + amountMinor) {
          const summary = { ...priorSummary, reconciled_released_minor: releasedMinor, fully_released: releasedMinor >= fundedMinor - refundedMinor };
          const { error: operationUpdateError } = await db.from("marketplace_provider_operations").update({ status: "succeeded", response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", prior.id);
          if (operationUpdateError) throw new HttpError(500, "Provider release was confirmed, but its operation journal could not be updated.");
          return jsonResponse({ ok: true, reused: true, operation: summary });
        }
        if (prior && ["processing", "under_review"].includes(prior.status)) throw new HttpError(409, "A previous release attempt is unresolved. Reconcile provider status before retrying.");
        if (amountMinor > availableMinor) throw new HttpError(400, "Release amount exceeds provider-confirmed held funds.");
        const { data: lockAcquired, error: lockError } = await db.rpc("claim_marketplace_provider_operation_lock", {
          p_order_id: orderId, p_lock_id: idempotencyKey, p_operation: operation,
        });
        if (lockError || lockAcquired !== true) throw new HttpError(409, "Another funds operation is already active for this order. Reconcile it before trying again.", "order_operation_locked");
        if (prior?.status === "unknown") {
          const { error: priorUpdateError } = await db.from("marketplace_provider_operations").update({ status: "processing", updated_at: new Date().toISOString() }).eq("id", prior.id);
          if (priorUpdateError) {
            await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
            throw new HttpError(500, "Could not resume the unresolved release operation.");
          }
        }
        if (!prior) {
          const { error: journalError } = await db.from("marketplace_provider_operations").insert({
            order_id: orderId, payment_id: payment.id, provider_name: "escrowpay", operation,
            idempotency_key: idempotencyKey, request_fingerprint: fingerprint, status: "processing",
            amount_minor: amountMinor, currency: "NGN", requested_by: systemRelease ? null : userId,
            response_summary: { baseline_released_minor: releasedMinor, baseline_refunded_minor: refundedMinor },
          });
          if (journalError) {
            await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
            throw new HttpError(409, "A concurrent release operation exists. Reconcile before retrying.");
          }
        }
        let unlockOperation = false;
        try {
          const result = unwrapData(await ep.request<Record<string, unknown>>(
            `/transactions/${encodeURIComponent(payment.provider_transaction_id)}/releases`,
            { method: "POST", idempotencyKey, body: { amount_minor: amountMinor, beneficiary_party_id: await resolvePaymentPayeePartyId(db, payment), reason: early ? "Buyer confirmed receipt and authorized early release" : "Inspection period ended without a dispute" } },
          ));
          const confirmed = unwrapData(await ep.transaction(payment.provider_transaction_id));
          const nowReleased = Number(confirmed.released_minor ?? confirmed.released_amount_minor ?? 0);
          if (!Number.isSafeInteger(nowReleased) || nowReleased < releasedMinor + amountMinor) {
            await db.from("marketplace_provider_operations").update({ status: "unknown", response_summary: { provider_response_received: true, reconciliation_required: true }, updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
            throw new HttpError(503, "Release was accepted but provider reconciliation has not confirmed it. Do not retry manually.");
          }
          const totalReleased = nowReleased / 100;
          const allReleased = nowReleased >= fundedMinor - refundedMinor;
          const { error: paymentUpdateError } = await db.from("payments").update({
            provider_released_amount: totalReleased, provider_released_at: allReleased ? new Date().toISOString() : null,
            provider_last_status: String(confirmed.status ?? txStatus), provider_settlement_status: allReleased ? "settled" : "pending",
            status: allReleased ? "settled" : "processing", settled_at: allReleased ? new Date().toISOString() : null,
          }).eq("id", payment.id);
          if (paymentUpdateError) throw new HttpError(500, "EscrowPay confirmed the release, but TES could not persist the payee settlement.");
          if (allReleased) await syncOrderProviderStatus(db, orderId);
          const summary = { provider_release_id: result.id ?? result.release_id ?? null, released_minor: nowReleased, fully_released: allReleased };
          const { error: operationUpdateError } = await db.from("marketplace_provider_operations").update({ status: "succeeded", provider_operation_id: String(summary.provider_release_id ?? ""), response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
          if (operationUpdateError) throw new HttpError(500, "EscrowPay confirmed the release, but TES could not update the operation journal.");
          unlockOperation = true;
          return jsonResponse({ ok: true, ...summary });
        } catch (e) {
          const definiteRejection = e instanceof EscrowPayError && e.status < 500;
          const { error: failureJournalError } = await db.from("marketplace_provider_operations").update({
            status: definiteRejection ? "failed" : "unknown",
            response_summary: { outcome: "reconciliation_required" }, updated_at: new Date().toISOString(),
          }).eq("idempotency_key", idempotencyKey);
          // A definite provider rejection may release the lock only after the failed state is durable.
          unlockOperation = definiteRejection && !failureJournalError;
          throw e;
        } finally {
          if (unlockOperation) {
            const { error: unlockError } = await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
            if (unlockError) console.error("EscrowPay release operation remains locked; lock cleanup failed.");
          }
        }
      }

      if (!systemRefund) {
        const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", userId).maybeSingle();
        if (!admin?.is_platform_admin) throw new HttpError(403, "Only an authorized platform administrator can execute an approved provider refund.");
        await requireMfa(req, db, userId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
      }
      const paymentMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
        ? payment.provider_metadata as Record<string, unknown> : {};
      const role = String(paymentMetadata.payee_role ?? "");
      const sellerPercent = Number(order.marketplace_resolution_seller_percent);
      const resolutionStatus = String(order.marketplace_resolution_status ?? "");
      const deliveryCompleted = Boolean(order.delivered_at || order.receipt_confirmed_at);
      const buyerRefundDecision = sellerPercent === 0 && ["approved_for_provider_refund", "provider_refunded"].includes(resolutionStatus);
      const deliveryFeeRefund = role === "delivery_agent" && sellerPercent === 100
        && resolutionStatus === "closed_no_refund" && !deliveryCompleted;
      const refundApproved = (buyerRefundDecision && (role !== "delivery_agent" || !deliveryCompleted)) || deliveryFeeRefund;
      if (!refundApproved || !["DISPUTED", "CANCELLED", "SETTLED", "REFUNDED", "CLOSED"].includes(order.status)) {
        throw new HttpError(409, "Refund requires the matching immutable dispute decision for this payee payment.");
      }
      if (alreadyRefunded) {
        const { error: paymentUpdateError } = await db.from("payments").update({
          provider_refunded_amount: refundedMinor / 100, provider_refunded_at: new Date().toISOString(),
          provider_last_status: txStatus, refund_status: "succeeded", provider_settlement_status: "settled", status: "refunded",
        }).eq("id", payment.id);
        if (paymentUpdateError) throw new HttpError(500, "EscrowPay confirms the refund, but TES could not persist the payee refund.");
        const { error: requestUpdateError } = await db.from("marketplace_refund_requests").update({
          status: "refunded", completed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        }).eq("payment_id", payment.id).in("status", ["approved_for_provider_refund", "provider_pending", "provider_failed"]);
        if (requestUpdateError) throw new HttpError(500, "EscrowPay confirms the refund, but TES could not update the refund request.");
        await syncOrderProviderStatus(db, orderId);
        return jsonResponse({ ok: true, reused: true, fully_refunded: true, refunded_minor: refundedMinor });
      }
      const { data: refundRequest, error: refundRequestError } = await db.from("marketplace_refund_requests").select("id,reason,status")
        .eq("order_id", orderId).eq("payment_id", payment.id).in("status", ["approved_for_provider_refund", "provider_pending", "provider_failed", "refunded"])
        .order("requested_at", { ascending: false }).limit(1).maybeSingle();
      if (refundRequestError) throw new HttpError(500, "Could not load the approved payee refund request.");
      if (!refundRequest) throw new HttpError(409, "No approved refund request exists for this order.");
      if (refundRequest.status === "refunded") throw new HttpError(409, "The refund request says refunded, but EscrowPay does not confirm the full provider refund. Manual reconciliation is required.");
      const amountMinor = Number(body.amountMinor ?? availableMinor);
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new HttpError(400, "Refund amount must be a positive integer in minor units.");
      const idempotencyKey = await stableUuid(`tes:refund:${orderId}:${payment.id}:${amountMinor}`);
      const fingerprint = await digest(`${payment.provider_transaction_id}:refund:${amountMinor}:escrow_held:NGN`);
      const { data: prior, error: priorError } = await db.from("marketplace_provider_operations").select("id,status,response_summary")
        .eq("idempotency_key", idempotencyKey).maybeSingle();
      if (priorError) throw new HttpError(500, "Could not check the prior refund operation before retrying.");
      const priorSummary = prior?.response_summary && typeof prior.response_summary === "object" ? prior.response_summary as Record<string, unknown> : {};
      if (releasedMinor !== 0) throw new HttpError(409, "Refunds are prohibited after any amount has been released.");
      const baselineRefunded = Number(priorSummary.baseline_refunded_minor ?? refundedMinor);
      if (prior && refundedMinor >= baselineRefunded + amountMinor) {
        const summary = { ...priorSummary, reconciled_refunded_minor: refundedMinor, fully_refunded: refundedMinor >= fundedMinor - releasedMinor };
        const { error: operationUpdateError } = await db.from("marketplace_provider_operations").update({ status: "succeeded", response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", prior.id);
        if (operationUpdateError) throw new HttpError(500, "Provider refund was confirmed, but its operation journal could not be updated.");
        return jsonResponse({ ok: true, reused: true, operation: summary });
      }
      if (prior && ["processing", "under_review"].includes(prior.status)) throw new HttpError(409, "A previous refund attempt is unresolved. Reconcile provider status before retrying.");
      if (amountMinor > availableMinor) throw new HttpError(400, "Refund amount exceeds provider-confirmed held funds.");
      const { data: lockAcquired, error: lockError } = await db.rpc("claim_marketplace_provider_operation_lock", {
        p_order_id: orderId, p_lock_id: idempotencyKey, p_operation: "refund",
      });
      if (lockError || lockAcquired !== true) throw new HttpError(409, "Another funds operation is already active for this order. Reconcile it before trying again.", "order_operation_locked");
      if (prior?.status === "unknown") {
        const { error: priorUpdateError } = await db.from("marketplace_provider_operations").update({ status: "processing", updated_at: new Date().toISOString() }).eq("id", prior.id);
        if (priorUpdateError) {
          await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
          throw new HttpError(500, "Could not resume the unresolved refund operation.");
        }
      }
      if (!prior) {
        const { error: journalError } = await db.from("marketplace_provider_operations").insert({
          order_id: orderId, payment_id: payment.id, provider_name: "escrowpay", operation: "refund",
          idempotency_key: idempotencyKey, request_fingerprint: fingerprint, status: "processing",
          amount_minor: amountMinor, currency: "NGN", requested_by: systemRefund ? null : userId,
          response_summary: { baseline_released_minor: releasedMinor, baseline_refunded_minor: refundedMinor },
        });
        if (journalError) {
          await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
          throw new HttpError(409, "A concurrent refund operation exists. Reconcile before retrying.");
        }
      }
      try {
        // EscrowPay's multi-seller refund beneficiary identifies the payee share being reversed;
        // EscrowPay routes that share back to the original payer.
        let unlockOperation = false;
        const result = unwrapData(await ep.request<Record<string, unknown>>(
          `/transactions/${encodeURIComponent(payment.provider_transaction_id)}/refunds`,
          { method: "POST", idempotencyKey, body: { amount_minor: amountMinor, source: "escrow_held", beneficiary_party_id: String(savedPaymentMetadata.payee_party_id ?? ""), reason: String(refundRequest.reason ?? "TES approved refund") } },
        ));
        const confirmed = unwrapData(await ep.transaction(payment.provider_transaction_id));
        const nowRefunded = Number(confirmed.refunded_minor ?? confirmed.refunded_amount_minor ?? 0);
        if (!Number.isSafeInteger(nowRefunded) || nowRefunded < refundedMinor + amountMinor) {
          await db.from("marketplace_provider_operations").update({ status: "unknown", response_summary: { provider_response_received: true, reconciliation_required: true }, updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
          throw new HttpError(503, "Refund was accepted but provider reconciliation has not confirmed it. Do not retry manually.");
        }
        const allRefunded = nowRefunded >= fundedMinor - releasedMinor;

        const { error: paymentUpdateError } = await db.from("payments").update({
          provider_refunded_amount: nowRefunded / 100, provider_refunded_at: allRefunded ? new Date().toISOString() : null,
          provider_last_status: String(confirmed.status ?? txStatus), refund_status: allRefunded ? "succeeded" : "processing",
          provider_settlement_status: allRefunded ? "settled" : "pending",
          status: allRefunded ? "refunded" : "processing",
        }).eq("id", payment.id);
        if (paymentUpdateError) throw new HttpError(500, "EscrowPay confirmed the refund, but TES could not persist the payee refund.");
        if (allRefunded) await syncOrderProviderStatus(db, orderId);
        const { error: requestUpdateError } = await db.from("marketplace_refund_requests").update({
          status: allRefunded ? "refunded" : "provider_pending", provider_reference: payment.provider_transaction_id,
          provider_refund_id: String(result.id ?? result.refund_id ?? ""), provider_response: { status: confirmed.status ?? null, refunded_minor: nowRefunded },
          completed_at: allRefunded ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
        }).eq("id", refundRequest.id);
        if (requestUpdateError) throw new HttpError(500, "EscrowPay confirmed the refund, but TES could not update the refund request.");
        const summary = { provider_refund_id: result.id ?? result.refund_id ?? null, refunded_minor: nowRefunded, fully_refunded: allRefunded, destination: "original_payer" };
        const { error: operationUpdateError } = await db.from("marketplace_provider_operations").update({ status: "succeeded", provider_operation_id: String(summary.provider_refund_id ?? ""), response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
        if (operationUpdateError) throw new HttpError(500, "EscrowPay confirmed the refund, but TES could not update the operation journal.");
        unlockOperation = true;
        return jsonResponse({ ok: true, ...summary });
      } catch (e) {
        const definiteRejection = e instanceof EscrowPayError && e.status < 500;
        const { error: failureJournalError } = await db.from("marketplace_provider_operations").update({
          status: definiteRejection ? "failed" : "unknown",
          response_summary: { outcome: "reconciliation_required" }, updated_at: new Date().toISOString(),
        }).eq("idempotency_key", idempotencyKey);
        unlockOperation = definiteRejection && !failureJournalError;
        throw e;
      } finally {
        if (unlockOperation) {
          const { error: unlockError } = await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
          if (unlockError) console.error("EscrowPay refund operation remains locked; lock cleanup failed.");
        }
      }
    }

    throw new HttpError(400, "Unknown action.");
  } catch (e) {
    if (e instanceof EscrowPayError) return errorResponse(new HttpError(e.status, e.message, e.code));
    return errorResponse(e);
  }
});
