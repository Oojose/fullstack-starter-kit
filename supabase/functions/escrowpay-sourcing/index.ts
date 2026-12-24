import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError, requireServiceRole } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { createEscrowPayClient, EscrowPayError, unwrapData } from "../_shared/escrowpayClient.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseAdminRequirement } from "../_shared/mfa.ts";
import { allocateSourcing } from "../_shared/allocation.ts";
import { allocateSourcingSettlement } from "../_shared/sourcingSettlement.ts";
import { isEscrowPayFeeConfigurationSafe } from "../_shared/escrowpayMultiPayee.ts";
import { transitionSourcing } from "../_shared/sourcingEngine.ts";
import { issueSourcingReceipts, issueSourcingRefundReceipts } from "../_shared/receipts.ts";
import { getEscrowPayEnvironment } from "../_shared/escrowpayEnvironment.ts";

const providerEnvironment = getEscrowPayEnvironment(Deno.env.get("ESCROWPAY_ENV"));
const apiKey = () => Deno.env.get("ESCROWPAY_SECRET_KEY") ?? Deno.env.get("ESCROWPAY_API_KEY") ?? "";
const FUNDED = ["funded"];
const SETTLED_PROVIDER_STATES = ["partially_released", "released", "partially_refunded", "refunded", "settled"];
const TERMINAL_FAILURE = ["expired", "cancelled", "failed", "overpaid", "refunded"];
const stableUuid = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32).split("");
  hex[12] = "4"; hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const raw = hex.join("");
  return raw.slice(0, 8) + "-" + raw.slice(8, 12) + "-" + raw.slice(12, 16) + "-" + raw.slice(16, 20) + "-" + raw.slice(20);
};
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const providerStatus = (tx: Record<string, unknown>) => String(tx.status ?? "").toLowerCase();
const providerOnHold = (tx: Record<string, unknown>) =>
  tx.compliance_hold === true || tx.administrative_hold === true
  || ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"].includes(providerStatus(tx));
const txId = (tx: Record<string, unknown>) => String(tx.id ?? tx.transaction_id ?? "");
const fundedMinor = (tx: Record<string, unknown>) => Number(tx.funded_minor ?? 0);
const releasedMinor = (tx: Record<string, unknown>) => Number(tx.released_minor ?? 0);
const refundedMinor = (tx: Record<string, unknown>) => Number(tx.refunded_minor ?? 0);
const heldMinor = (tx: Record<string, unknown>) => Number(tx.escrow_held_minor ?? (fundedMinor(tx) - releasedMinor(tx) - refundedMinor(tx)));
const exactProviderFunding = (payment: Record<string, unknown>) => {
  const metadata = record(payment.provider_metadata);
  const fee = Number(metadata.funding_fee_deducted_minor ?? 0);
  return payment.status !== "funding_review" && metadata.provider_compliance_hold !== true
    && metadata.fee_payer === "payer"
    && Number.isSafeInteger(fee) && fee === 0
    && Number(payment.provider_funded_minor ?? 0) + fee === Number(payment.amount_minor);
};

type Db = ReturnType<typeof serviceClient>;
type Api = ReturnType<typeof createEscrowPayClient>;

async function getVerifiedParticipant(db: Db, userId: string) {
  const { data, error } = await db.from("marketplace_provider_participants").select("party_id,verification_status")
    .eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle();
  if (error) throw new HttpError(500, "Could not verify the EscrowPay identity record.");
  if (!data || data.verification_status !== "verified" || !data.party_id) {
    throw new HttpError(409, "Every sourcing payer and payee must complete EscrowPay identity verification before checkout.");
  }
  return String(data.party_id);
}

async function getVerifiedPayout(db: Db, userId: string, partyId: string) {
  const { data, error } = await db.from("marketplace_provider_payout_accounts")
    .select("payout_account_id,provider_party_id,payout_eligible,verification_status,account_name_match")
    .eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).eq("is_default", true).maybeSingle();
  if (error) throw new HttpError(500, "Could not verify the EscrowPay payout destination.");
  if (!data || data.provider_party_id !== partyId || data.verification_status !== "verified" || !data.payout_eligible || data.account_name_match !== true || !data.payout_account_id) {
    throw new HttpError(409, "The sourcing payee needs a verified EscrowPay payout account matching their verified party.");
  }
  return String(data.payout_account_id);
}

function sourcingPlan(quote: Record<string, unknown>, hasTransporter: boolean) {
  const allocation = allocateSourcing({
    goodsCostMinor: Number(quote.goods_cost_minor),
    sourcerFeeMinor: Number(quote.sourcer_fee_minor),
    deliveryFeeMinor: Number(quote.delivery_fee_minor ?? 0),
    platformFeeMinor: Number(quote.platform_fee_minor ?? 0),
    chargesMinor: Number(quote.charges_minor ?? 0),
  });
  const amountFor = (role: string) => allocation.lines.find((line) => line.role === role)?.amountMinor ?? 0;
  const sourcerMinor = amountFor("sourcer") + (hasTransporter ? 0 : amountFor("delivery_agent"));
  const deliveryAgentMinor = hasTransporter ? amountFor("delivery_agent") : 0;
  const platformMinor = amountFor("platform");
  const payees = [
    { role: "sourcer", amountMinor: sourcerMinor },
    ...(deliveryAgentMinor > 0 ? [{ role: "delivery_agent", amountMinor: deliveryAgentMinor }] : []),
    ...(platformMinor > 0 ? [{ role: "platform", amountMinor: platformMinor }] : []),
  ].filter((p) => p.amountMinor > 0);
  return { allocation, payees, totalMinor: allocation.clientTotalMinor };
}

function assertSourcingPaymentRows(
  request: Record<string, unknown>,
  quote: Record<string, unknown>,
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  const plan = sourcingPlan(quote, Boolean(request.transporter_id));
  if (!request.client_id || !request.sourcer_id || rows.length !== plan.payees.length) {
    throw new HttpError(409, "The sourcing payee rows do not match the approved request allocation.");
  }
  const expected = plan.payees.map((payee) => {
    const payeeId = payee.role === "sourcer" ? request.sourcer_id
      : payee.role === "delivery_agent" ? request.transporter_id : null;
    return rows.find((row) =>
      row.payee_role === payee.role
      && Number(row.amount_minor) === payee.amountMinor
      && row.payer_id === request.client_id
      && (payee.role === "platform" ? row.payee_id == null : row.payee_id === payeeId)
    );
  });
  if (expected.some((row) => !row)) {
    throw new HttpError(409, "A sourcing provider transaction is assigned to a different payee or payer. Manual reconciliation is required.");
  }
  return expected as Record<string, unknown>[];
}

async function updatePaymentFromTransaction(db: Db, payment: Record<string, unknown>, tx: Record<string, unknown>): Promise<Record<string, unknown>> {
  const status = providerStatus(tx);
  const funded = fundedMinor(tx), released = releasedMinor(tx), refunded = refundedMinor(tx);
  const amount = Number(payment.amount_minor ?? 0);
  const actualAmount = Number(tx.amount_minor ?? 0);
  const savedMetadata = record(payment.provider_metadata);
  const fundingFeeDeducted = Number(tx.funding_fee_deducted_minor ?? savedMetadata.funding_fee_deducted_minor ?? 0);
  const transactionMetadata = record(tx.metadata);
  const externalReference = "SRC-" + String(payment.request_id).slice(0, 8) + "-" + String(payment.quote_id).slice(0, 8) + "-" + String(payment.payee_role);
  if (String(transactionMetadata.tes_sourcing_request_id ?? "") !== String(payment.request_id)
      || String(transactionMetadata.tes_quote_id ?? "") !== String(payment.quote_id)
      || String(transactionMetadata.tes_payee_role ?? "") !== String(payment.payee_role)
      || String(transactionMetadata.tes_payer_role ?? "") !== "client"
      || String(transactionMetadata.tes_fee_payer ?? "") !== "payer"
      || String(transactionMetadata.tes_payer_party_id ?? "") !== String(savedMetadata.payer_party_id ?? "")
      || String(transactionMetadata.tes_payee_party_id ?? "") !== String(payment.provider_party_id ?? "")
      || String(transactionMetadata.tes_payout_account_id ?? "") !== String(payment.provider_payout_account_id ?? "")
      || String(tx.external_reference ?? "") !== externalReference) {
    throw new HttpError(409, "EscrowPay sourcing transaction parties or reference do not match the saved payee payment.");
  }
  const held = heldMinor(tx);
  if (![funded, released, refunded, held, actualAmount].every(Number.isSafeInteger)
      || funded < 0 || released < 0 || refunded < 0 || held < 0
      || released + refunded + held !== funded
      || actualAmount !== amount
      || String(tx.currency ?? "NGN").toUpperCase() !== String(payment.currency ?? "NGN").toUpperCase()) {
    throw new HttpError(409, "EscrowPay transaction amount, currency or balance fields do not match the saved sourcing payment.");
  }
  const fundingFeeValid = Number.isSafeInteger(fundingFeeDeducted) && fundingFeeDeducted >= 0;
  const fundingAmountMismatch = !fundingFeeValid || fundingFeeDeducted !== 0 || funded + fundingFeeDeducted !== amount;
  const onHold = providerOnHold(tx);
  const isFullySettled = funded > 0 && released + refunded === funded;
  const isFullyRefunded = refunded === funded && released === 0 && funded > 0;
  const fundingReview = onHold || ((FUNDED.includes(status) || isFullyRefunded || isFullySettled)
    && (fundingAmountMismatch || savedMetadata.fee_payer !== "payer"));
  const savedMeta = record(payment.provider_metadata);
  const updateMeta = {
    ...savedMeta,
    fee_payer: "payer",
    funding_fee_deducted_minor: fundingFeeDeducted,
    provider_transaction_status: status,
    provider_compliance_hold: onHold,
  };
  const update = {
    provider_last_status: status,
    provider_funded_minor: funded,
    provider_released_minor: released,
    provider_refunded_minor: refunded,
    provider_settlement_status: isFullySettled ? "settled" : "pending",
    settled_at: isFullySettled ? (payment.settled_at ?? new Date().toISOString()) : payment.settled_at ?? null,
    refund_status: isFullyRefunded ? "succeeded" : refunded > 0 ? "partial" : "not_requested",
    status: fundingReview ? "funding_review" : isFullyRefunded ? "refunded" : isFullySettled ? "settled" : FUNDED.includes(status) ? "funded" : TERMINAL_FAILURE.includes(status) ? "failed" : "processing",
    provider_metadata: updateMeta,
    updated_at: new Date().toISOString(),
  };
  const { error } = await db.from("sourcing_provider_payments").update(update).eq("id", payment.id);
  if (error) throw new HttpError(500, "Could not save the EscrowPay sourcing transaction status.");
  return { ...payment, ...update };
}

async function createOrReuseSourcingCheckout(db: Db, ep: Api, args: {
  requestId: string; quoteId: string; payerId: string; payerPartyId: string;
  payeeId: string | null; payeeRole: string; payeePartyId: string; payoutAccountId: string;
  amountMinor: number; currency: string; productType: string;
}) {
  const { data: existing, error: lookupError } = await db.from("sourcing_provider_payments").select("*")
    .eq("request_id", args.requestId).eq("quote_id", args.quoteId).eq("payee_role", args.payeeRole).maybeSingle();
  if (lookupError) throw new HttpError(500, "Could not check the saved sourcing payee payment.");
  let payment = existing;
  let transactionId = "";
  let active: Record<string, unknown> | null = null;
  if (payment) {
    if (Number(payment.amount_minor) !== args.amountMinor || payment.payee_id !== args.payeeId ||
        payment.provider_party_id !== args.payeePartyId || payment.provider_payout_account_id !== args.payoutAccountId) {
      throw new HttpError(409, "The saved sourcing payee allocation or verified destination changed. Support review is required.");
    }
    if (payment.provider_transaction_id) {
      transactionId = String(payment.provider_transaction_id);
      active = unwrapData(await ep.transaction(transactionId));
      const txMetadata = record(active.metadata);
      if (String(txMetadata.tes_sourcing_request_id ?? "") !== args.requestId || String(txMetadata.tes_quote_id ?? "") !== args.quoteId) {
        throw new HttpError(409, "The saved EscrowPay transaction metadata does not match this sourcing quote.");
      }
      const updated = await updatePaymentFromTransaction(db, payment, active);
      const status = providerStatus(active);
      if (updated.status === "funding_review" || providerOnHold(active)) throw new HttpError(409, "EscrowPay has placed this sourcing payee transaction under review. No checkout or procurement action is available until provider review is cleared.");
      if (FUNDED.includes(status) && (updated.status !== "funded" || releasedMinor(active) !== 0 || refundedMinor(active) !== 0)) {
        throw new HttpError(409, "EscrowPay reports a funded transaction with a lower held amount than the agreed payee allocation. Procurement is blocked for reconciliation.");
      }
      if (TERMINAL_FAILURE.includes(status) || SETTLED_PROVIDER_STATES.includes(status)) {
        throw new HttpError(409, "This provider checkout is terminal or already settled and cannot be reused. Support reconciliation is required.");
      }
      if (FUNDED.includes(status)) return { payment: updated, checkoutUrl: null, funded: true };
      if (updated.provider_checkout_url) return { payment: updated, checkoutUrl: String(updated.provider_checkout_url), funded: false };
      payment = updated;
    }
  } else {
    const { data: inserted, error } = await db.from("sourcing_provider_payments").insert({
      request_id: args.requestId, quote_id: args.quoteId, payer_id: args.payerId, payee_id: args.payeeId,
      payee_role: args.payeeRole, amount_minor: args.amountMinor, currency: args.currency,
      provider_name: "escrowpay", provider_environment: providerEnvironment, provider_party_id: args.payeePartyId,
      provider_payout_account_id: args.payoutAccountId, status: "pending",
      provider_metadata: {
        tes_sourcing_request_id: args.requestId, tes_quote_id: args.quoteId, payee_role: args.payeeRole,
        payer_role: "client", fee_payer: "payer", payer_party_id: args.payerPartyId, payee_party_id: args.payeePartyId, payout_account_id: args.payoutAccountId,
        allocation_minor: args.amountMinor,
      },
    }).select("*").single();
    if (error || !inserted) throw new HttpError(409, "Could not create the sourcing payee payment. Refresh and try again.");
    payment = inserted;
  }

  const metadata = record(payment.provider_metadata);
  const externalReference = "SRC-" + args.requestId.slice(0, 8) + "-" + args.quoteId.slice(0, 8) + "-" + args.payeeRole;
  if (!transactionId) {
    const feeConfiguration = unwrapData(await ep.request<Record<string, unknown>>("/fees/configuration"));
    if (!isEscrowPayFeeConfigurationSafe(feeConfiguration)) {
      throw new HttpError(409, "EscrowPay test fee settings must be payer-borne with zero provider marketplace commission. No sourcing payee transaction was created.");
    }
    const created = unwrapData(await ep.request<Record<string, unknown>>("/transactions", {
      method: "POST",
      idempotencyKey: await stableUuid("tes:sourcing:" + args.requestId + ":" + args.quoteId + ":" + args.payeeRole),
      body: {
        type: "standard", amount_minor: args.amountMinor, currency: args.currency, funding_mode: "exact",
        payer: { party_type: "party", party_id: args.payerPartyId },
        beneficiary: { party_type: "party", party_id: args.payeePartyId },
        payout_account_id: args.payoutAccountId, payout_preference: "manual",
        release_policy: "manual_only", refund_policy: "manual_only", marketplace_commission_bps: 0,
        external_reference: externalReference,
        description: "TES sourcing — " + args.productType + " — " + args.payeeRole,
        metadata: {
          tes_sourcing_request_id: args.requestId, tes_quote_id: args.quoteId,
          tes_payee_role: args.payeeRole, payer_role: "client", tes_fee_payer: "payer", tes_payer_party_id: args.payerPartyId,
          tes_payee_party_id: args.payeePartyId, tes_payout_account_id: args.payoutAccountId,
        },
      },
    }));
    transactionId = txId(created);
    if (!transactionId) throw new HttpError(502, "EscrowPay did not return a sourcing transaction ID.");
    active = created;
  }
  if (!active) active = unwrapData(await ep.transaction(transactionId));
  if (providerStatus(active) === "draft") {
    const version = Number(active.version);
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new HttpError(502, "EscrowPay did not return a valid draft version for transaction activation.");
    }
    active = unwrapData(await ep.request<Record<string, unknown>>("/transactions/" + transactionId + "/activate", {
      method: "POST", idempotencyKey: await stableUuid("tes:sourcing-activate:" + args.requestId + ":" + args.quoteId + ":" + args.payeeRole),
      body: { version },
    }));
  }
  active = unwrapData(await ep.transaction(transactionId));
  const activeMetadata = record(active.metadata);
  const activeStatus = providerStatus(active);
  if (providerOnHold(active)) throw new HttpError(409, "EscrowPay has placed this sourcing payee transaction under review. No checkout was opened.");
  if (TERMINAL_FAILURE.includes(activeStatus) || SETTLED_PROVIDER_STATES.includes(activeStatus)) {
    throw new HttpError(409, "EscrowPay returned a terminal sourcing transaction state. Support reconciliation is required before another checkout.");
  }
  if (FUNDED.includes(activeStatus)) {
    const updated = await updatePaymentFromTransaction(db, payment, active);
    if (updated.status !== "funded") throw new HttpError(409, "The provider-funded sourcing amount is not eligible for procurement. Manual reconciliation is required.");
    return { payment: updated, checkoutUrl: null, funded: true };
  }
  if (!["created", "funding_started", "partially_funded"].includes(activeStatus)) {
    throw new HttpError(409, "EscrowPay returned an unsupported sourcing transaction state. No checkout was opened.");
  }
  if (Number(active.amount_minor) !== args.amountMinor || String(active.currency ?? "").toUpperCase() !== args.currency.toUpperCase()
      || String(activeMetadata.tes_sourcing_request_id ?? "") !== args.requestId
      || String(activeMetadata.tes_quote_id ?? "") !== args.quoteId
      || String(activeMetadata.tes_payee_role ?? "") !== args.payeeRole
      || String(activeMetadata.tes_payer_role ?? "") !== "client"
      || String(activeMetadata.tes_fee_payer ?? "") !== "payer"
      || String(activeMetadata.tes_payer_party_id ?? "") !== args.payerPartyId
      || String(activeMetadata.tes_payee_party_id ?? "") !== args.payeePartyId
      || String(activeMetadata.tes_payout_account_id ?? "") !== args.payoutAccountId
      || String(active.external_reference ?? "") !== externalReference) {
    throw new HttpError(409, "EscrowPay did not preserve the exact sourcing payee transaction allocation. No checkout was opened.");
  }
  payment = await updatePaymentFromTransaction(db, payment, active);
  if (payment.status === "funding_review") {
    throw new HttpError(409, "EscrowPay has flagged this sourcing payee transaction for review. No checkout was opened.");
  }
  const session = unwrapData(await ep.request<Record<string, unknown>>("/transactions/" + transactionId + "/checkout-sessions", {
    method: "POST", idempotencyKey: await stableUuid("tes:sourcing-checkout:" + args.requestId + ":" + args.quoteId + ":" + args.payeeRole),
    body: { allowed_channels: ["bank_transfer"] },
  }));
  const checkoutUrl = String(session.checkout_url ?? session.url ?? session.payment_url ?? "");
  if (!checkoutUrl || !checkoutUrl.startsWith("https://")) throw new HttpError(502, "EscrowPay did not return a valid hosted checkout URL for a sourcing payee.");
  const { data: saved, error: saveError } = await db.from("sourcing_provider_payments").update({
    provider_transaction_id: transactionId,
    provider_checkout_session_id: String(session.id ?? session.session_id ?? ""),
    provider_checkout_url: checkoutUrl,
    provider_last_status: providerStatus(active),
    status: "processing",
    provider_metadata: {
      ...metadata, external_reference: externalReference, payee_party_id: args.payeePartyId,
      payer_party_id: args.payerPartyId, payout_account_id: args.payoutAccountId, allocation_minor: args.amountMinor,
    },
    updated_at: new Date().toISOString(),
  }).eq("id", payment.id).select("*").single();
  if (saveError || !saved) throw new HttpError(500, "The provider checkout was created but could not be saved. Reconcile before retrying.");
  return { payment: saved, checkoutUrl, funded: false };
}

async function syncSourcingFunding(db: Db, requestId: string) {
  const { data: request, error: requestError } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  if (requestError) throw new HttpError(500, "Could not load the sourcing request for funding reconciliation.");
  if (!request) throw new HttpError(404, "Sourcing request not found.");
  const { data: rows, error: rowsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (rowsError) throw new HttpError(500, "Could not load sourcing payee payments for funding reconciliation.");
  if (!rows?.length) return { allFunded: false, fundedCount: 0, paymentCount: 0, needsReview: false };
  const quoteIds = [...new Set(rows.map((row) => String(row.quote_id)))];
  if (quoteIds.length !== 1) throw new HttpError(409, "Multiple sourcing quotes have provider payments. Manual reconciliation is required.");
  const quoteId = quoteIds[0];
  const { data: quote, error: quoteError } = await db.from("sourcing_quotes").select("*").eq("id", quoteId).eq("request_id", requestId).eq("provider_environment", providerEnvironment).maybeSingle();
  if (quoteError || !quote) throw new HttpError(409, "The approved sourcing quote is missing or could not be verified.");
  const plan = sourcingPlan(quote, Boolean(request.transporter_id));
  const expected = assertSourcingPaymentRows(request, quote, rows);
  const underfunded = expected.some((row) => row && (
    row.status === "funding_review" || record(row.provider_metadata).provider_compliance_hold === true
    || (["refunded", "settled"].includes(String(row.status ?? "")) && !exactProviderFunding(row))
    || (String(row.provider_last_status ?? "") === "funded" && !exactProviderFunding(row))
  ));
  if (underfunded) {
    for (const row of expected) {
      if (row && (row.status === "funding_review" || record(row.provider_metadata).provider_compliance_hold === true || (["refunded", "settled"].includes(String(row.status ?? "")) && !exactProviderFunding(row)) || (String(row.provider_last_status ?? "") === "funded" && !exactProviderFunding(row)))) {
        const { error: reviewUpdateError } = await db.from("sourcing_provider_payments")
          .update({ status: "funding_review", updated_at: new Date().toISOString() }).eq("id", row.id);
        if (reviewUpdateError) throw new HttpError(500, "A sourcing payee needs funding review, but the review state could not be saved.");
      }
    }
    const fundedCount = expected.filter((row) => row && exactProviderFunding(row) && String(row.provider_last_status ?? "") === "funded" && Number(row.provider_released_minor ?? 0) === 0 && Number(row.provider_refunded_minor ?? 0) === 0).length;
    return { allFunded: false, fundedCount, paymentCount: plan.payees.length, needsReview: true };
  }
  const allFunded = rows.length === plan.payees.length && expected.every((row) =>
    row && exactProviderFunding(row) && FUNDED.includes(String(row.provider_last_status ?? ""))
    && Number(row.provider_released_minor ?? 0) === 0
    && Number(row.provider_refunded_minor ?? 0) === 0
  );
  const fundedCount = expected.filter((row) => row && exactProviderFunding(row) && FUNDED.includes(String(row.provider_last_status ?? "")) && Number(row.provider_released_minor ?? 0) === 0 && Number(row.provider_refunded_minor ?? 0) === 0).length;
  if (!allFunded) return { allFunded: false, fundedCount, paymentCount: plan.payees.length, needsReview: false };
  const totalFunded = expected.reduce((sum, row) => sum + Number(row?.provider_funded_minor ?? 0), 0);
  if (totalFunded !== plan.totalMinor) throw new HttpError(409, "Provider-held sourcing funds do not match the approved allocation. Procurement is blocked for reconciliation.");
  if (request.status === "PAYMENT_PENDING") {
    const expectedReservationReference = "escrowpay:" + requestId + ":" + quoteId;
    const { data: existingReservation, error: reservationLookupError } = await db.from("wallet_reservations")
      .select("reservation_source,provider_reference,status").eq("sourcing_request_id", requestId).maybeSingle();
    if (reservationLookupError) throw new HttpError(500, "Could not verify the existing sourcing reservation.");
    if (existingReservation && (existingReservation.reservation_source !== "escrowpay"
        || existingReservation.provider_reference !== expectedReservationReference || existingReservation.status !== "consumed")) {
      throw new HttpError(409, "An existing wallet reservation belongs to a different funding path. Manual reconciliation is required.");
    }
    const { error: ledgerError } = await db.rpc("ledger_post_transfer", {
      p_from: "escrowpay_clearing:" + requestId, p_to: "escrow:" + requestId, p_amount: totalFunded,
      p_currency: request.currency, p_type: "escrowpay_sourcing_funding",
      p_key: "escrowpay-sourcing-fund:" + requestId + ":" + quoteId, p_sourcing: requestId,
    });
    if (ledgerError) throw new HttpError(409, "Provider funding is confirmed but the internal escrow mirror could not be posted. Reconciliation is required.");
    const reservation = {
      user_id: request.client_id, amount_minor: totalFunded, currency: request.currency,
      purpose: "sourcing_request", sourcing_request_id: requestId, status: "consumed",
      reservation_source: "escrowpay", provider_reference: "escrowpay:" + requestId + ":" + quoteId,
      provider_payment_count: plan.payees.length, funded_at: new Date().toISOString(), closed_at: new Date().toISOString(),
    };
    const { error: reservationError } = await db.from("wallet_reservations").upsert(reservation, { onConflict: "sourcing_request_id" });
    if (reservationError) throw new HttpError(409, "Provider funding is confirmed but the internal reservation record could not be saved.");
    await transitionSourcing(db, request, "FUNDED", null, undefined, { provider: "escrowpay", payment_count: plan.payees.length }, {
      reserved_minor: totalFunded, escrow_minor: totalFunded, provider_funded_minor: totalFunded, provider_funded_at: new Date().toISOString(),
      quoted_goods_minor: Number(quote.goods_cost_minor), quoted_sourcer_fee_minor: Number(quote.sourcer_fee_minor),
      quoted_delivery_fee_minor: Number(quote.delivery_fee_minor ?? 0),
      quoted_platform_fee_minor: Number(quote.platform_fee_minor ?? 0) + Number(quote.charges_minor ?? 0),
    });
  }
  return { allFunded: true, fundedCount: plan.payees.length, paymentCount: plan.payees.length, needsReview: false };
}

async function resolvePayeeParty(db: Db, payment: Record<string, unknown>) {
  const saved = String(payment.provider_party_id ?? "");
  const payoutId = String(payment.provider_payout_account_id ?? "");
  if (!saved || !payoutId) throw new HttpError(409, "Sourcing payee party or payout identity is missing. Manual provider reconciliation is required.");
  const participantQuery = db.from("marketplace_provider_participants").select("user_id,party_id,verification_status")
    .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment);
  const { data: participant } = typeof payment.payee_id === "string"
    ? await participantQuery.eq("user_id", payment.payee_id).maybeSingle()
    : await participantQuery.eq("party_id", saved).maybeSingle();
  if (!participant || participant.party_id !== saved || participant.verification_status !== "verified"
      || !participant.user_id || (typeof payment.payee_id === "string" && participant.user_id !== payment.payee_id)) {
    throw new HttpError(409, "Sourcing payee party no longer matches the verified TES participant.");
  }
  const { data: payout } = await db.from("marketplace_provider_payout_accounts")
    .select("user_id,provider_party_id,payout_eligible,verification_status,account_name_match")
    .eq("payout_account_id", payoutId).eq("user_id", participant.user_id)
    .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle();
  if (!payout || payout.user_id !== participant.user_id || payout.provider_party_id !== saved
      || payout.verification_status !== "verified" || !payout.payout_eligible || payout.account_name_match !== true) {
    throw new HttpError(409, "The saved sourcing payout destination is no longer verified and eligible for release.");
  }
  return saved;
}

async function refreshProviderPayment(db: Db, ep: Api, payment: Record<string, unknown>) {
  if (!payment.provider_transaction_id) return payment;
  const tx = unwrapData(await ep.transaction(String(payment.provider_transaction_id)));
  const meta = record(payment.provider_metadata);
  const requestId = String(meta.tes_sourcing_request_id ?? "");
  const quoteId = String(meta.tes_quote_id ?? "");
  if (requestId !== String(payment.request_id) || quoteId !== String(payment.quote_id)) {
    throw new HttpError(409, "EscrowPay transaction metadata does not match the saved sourcing payee record.");
  }
  return await updatePaymentFromTransaction(db, payment, tx);
}

async function applyTargets(db: Db, ep: Api, payments: Record<string, unknown>[], reason: string): Promise<{ blocked: boolean }> {
  if (!payments.length) throw new HttpError(409, "No sourcing payee payments are available for settlement.");

  // Do not execute any provider instruction until every payee has the same complete,
  // conservation-checked decision recorded. This prevents a partial DB write from
  // making a missing target look like an intentional zero release/refund.
  const settlementTypes = payments.map((payment) => String(record(payment.provider_metadata).settlement_type ?? ""));
  if (settlementTypes.some((type) => !type) || new Set(settlementTypes).size !== 1
      || !["receipt", "procurement_failed", "dispute"].includes(settlementTypes[0])) {
    throw new HttpError(409, "Sourcing settlement instructions are incomplete or inconsistent. No provider action was sent.");
  }
  const targets = payments.map((payment) => {
    const metadata = record(payment.provider_metadata);
    const release = Number(metadata.settlement_release_minor);
    const refund = Number(metadata.settlement_refund_minor);
    const amount = Number(payment.amount_minor);
    if (![release, refund, amount].every(Number.isSafeInteger)
        || release < 0 || refund < 0 || amount <= 0 || release + refund !== amount) {
      throw new HttpError(409, "Every sourcing payee must have complete release and refund targets that match its saved amount.");
    }
    return { payment, release, refund };
  });
  const needsRelease = targets.some((target) => target.release > 0);
  const needsRefund = targets.some((target) => target.refund > 0);
  if ((needsRelease && Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true")
      || (needsRefund && Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true")) {
    return { blocked: true };
  }

  for (const target of targets) {
    const payment = target.payment;
    const paymentId = String(payment.id ?? "");
    const transactionId = String(payment.provider_transaction_id ?? "");
    const savedPartyId = String(payment.provider_party_id ?? "");
    if (!paymentId || !transactionId || !savedPartyId) {
      throw new HttpError(409, "A sourcing payee is missing its saved provider transaction or party identity.");
    }

    let tx = unwrapData(await ep.transaction(transactionId));
    const txMetadata = record(tx.metadata);
    if (String(txMetadata.tes_sourcing_request_id ?? "") !== String(payment.request_id)
        || String(txMetadata.tes_quote_id ?? "") !== String(payment.quote_id)
        || String(txMetadata.tes_payee_party_id ?? "") !== savedPartyId) {
      throw new HttpError(409, "EscrowPay beneficiary transaction metadata does not match this sourcing request.");
    }
    let updated = await updatePaymentFromTransaction(db, payment, tx);
    if (updated.status === "funding_review" || providerOnHold(tx)) {
      throw new HttpError(409, "EscrowPay has placed a sourcing payee transaction under review. No settlement action can continue until provider review is cleared.");
    }

    let currentReleased = releasedMinor(tx);
    let currentRefunded = refundedMinor(tx);
    if (![currentReleased, currentRefunded].every(Number.isSafeInteger)
        || currentReleased < 0 || currentRefunded < 0
        || currentReleased > target.release || currentRefunded > target.refund) {
      throw new HttpError(409, "EscrowPay has already settled more than the recorded sourcing decision. Manual reconciliation is required.");
    }
    const releaseDelta = target.release - currentReleased;
    let refundDelta = target.refund - currentRefunded;
    if (releaseDelta + refundDelta > heldMinor(tx)) {
      throw new HttpError(409, "EscrowPay-held funds are insufficient for the approved sourcing settlement. Manual reconciliation is required.");
    }

    // A bank destination is required only when releasing to a payee. Refunds return
    // to the original payer and must remain possible even if the payee's bank details
    // later become ineligible.
    const beneficiaryPartyId = releaseDelta > 0
      ? await resolvePayeeParty(db, payment)
      : savedPartyId;

    if (releaseDelta > 0) {
      await ep.request("/transactions/" + transactionId + "/releases", {
        method: "POST",
        idempotencyKey: await stableUuid("tes:sourcing:release:" + paymentId + ":" + target.release),
        body: { amount_minor: releaseDelta, beneficiary_party_id: beneficiaryPartyId, reason },
      });
      tx = unwrapData(await ep.transaction(transactionId));
      updated = await updatePaymentFromTransaction(db, updated, tx);
      if (updated.status === "funding_review" || providerOnHold(tx)) {
        throw new HttpError(409, "EscrowPay placed the sourcing release under review. Reconciliation is required.");
      }
    }

    currentReleased = releasedMinor(tx);
    currentRefunded = refundedMinor(tx);
    if (currentReleased > target.release || currentRefunded > target.refund) {
      throw new HttpError(409, "EscrowPay settlement exceeds the recorded sourcing decision. Manual reconciliation is required.");
    }
    if (currentReleased < target.release) {
      throw new HttpError(409, "EscrowPay release is still processing. The related refund will wait until the payee release is confirmed.");
    }
    refundDelta = target.refund - currentRefunded;
    if (refundDelta > heldMinor(tx)) {
      throw new HttpError(409, "EscrowPay-held funds are insufficient for the approved sourcing refund. Manual reconciliation is required.");
    }
    if (refundDelta > 0) {
      await ep.request("/transactions/" + transactionId + "/refunds", {
        method: "POST",
        idempotencyKey: await stableUuid("tes:sourcing:refund:" + paymentId + ":" + target.refund),
        body: { amount_minor: refundDelta, source: "escrow_held", beneficiary_party_id: savedPartyId, reason },
      });
      tx = unwrapData(await ep.transaction(transactionId));
    }
    await updatePaymentFromTransaction(db, updated, tx);
  }
  return { blocked: false };
}

async function syncSourcingSettlement(db: Db, requestId: string) {
  const { data: request, error: requestError } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  const { data: payments, error: paymentsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (requestError || paymentsError) throw new HttpError(500, "Could not load the saved sourcing settlement records.");
  if (!request || !payments?.length) return { settled: false, pending: true };
  const quoteIds = [...new Set(payments.map((p) => String(p.quote_id)))];
  if (quoteIds.length !== 1) throw new HttpError(409, "Multiple sourcing quotes have provider settlement records.");
  const { data: approvedQuote, error: quoteError } = await db.from("sourcing_quotes").select("*")
    .eq("id", quoteIds[0]).eq("request_id", requestId).eq("provider_environment", providerEnvironment).maybeSingle();
  if (quoteError || !approvedQuote) throw new HttpError(409, "The approved sourcing quote is missing during settlement.");
  assertSourcingPaymentRows(request, approvedQuote, payments);
  const metadata = payments.map((p) => record(p.provider_metadata));
  const settlementTypes = metadata.map((m) => String(m.settlement_type ?? ""));
  if (settlementTypes.every((type) => !type)) return { settled: false, pending: true };
  if (settlementTypes.some((type) => !type) || new Set(settlementTypes).size !== 1
      || !["receipt", "procurement_failed", "dispute"].includes(settlementTypes[0])) {
    throw new HttpError(409, "Sourcing settlement instructions are incomplete or inconsistent. The internal ledger remains unchanged.");
  }
  const settlementType = settlementTypes[0];
  const complete = payments.every((p, index) => {
    const m = metadata[index];
    const released = Number(p.provider_released_minor ?? 0);
    const refunded = Number(p.provider_refunded_minor ?? 0);
    const targetRelease = Number(m.settlement_release_minor);
    const targetRefund = Number(m.settlement_refund_minor);
    const amount = Number(p.amount_minor);
    if (![released, refunded, targetRelease, targetRefund, amount].every(Number.isSafeInteger)
        || released < 0 || refunded < 0 || targetRelease < 0 || targetRefund < 0 || amount <= 0
        || targetRelease + targetRefund !== amount
        || released > targetRelease || refunded > targetRefund
        || released + refunded > amount) {
      throw new HttpError(409, "Provider settlement balances exceed or do not match the recorded sourcing decision. Manual reconciliation is required.");
    }
    return released === targetRelease && refunded === targetRefund;
  });
  if (!complete) return { settled: false, pending: true };
  const alreadyClosed = request.status === "CLOSED";
  if (alreadyClosed) return { settled: true, pending: false, settlementType, alreadySettled: true };

  const lines: Array<{ from: string; to: string; amount: number; currency: string; type: string; key: string; sourcing: string }> = [];
  const add = (to: string, amount: number, type: string, key: string) => {
    if (amount > 0) lines.push({ from: "escrow:" + requestId, to, amount, currency: request.currency, type, key, sourcing: requestId });
  };
  let sourcerMinor = 0, deliveryAgentMinor = 0, clientMinor = 0, platformMinor = 0;
  if (settlementType === "receipt") {
    const quote = approvedQuote;
    const a = allocateSourcingSettlement({
      quotedGoodsMinor: Number(quote.goods_cost_minor), actualGoodsMinor: Number(request.actual_goods_minor ?? quote.goods_cost_minor),
      sourcerFeeMinor: Number(quote.sourcer_fee_minor), deliveryFeeMinor: Number(quote.delivery_fee_minor ?? 0),
      platformFeeMinor: Number(quote.platform_fee_minor ?? 0) + Number(quote.charges_minor ?? 0),
      hasDeliveryAgent: Boolean(request.transporter_id),
    });
    const amountFor = (role: string) => a.lines.find((line) => line.role === role)?.amountMinor ?? 0;
    sourcerMinor = amountFor("sourcer");
    deliveryAgentMinor = amountFor("delivery_agent");
    clientMinor = amountFor("client_refund");
    platformMinor = amountFor("platform");
    add("user_available:" + request.sourcer_id, sourcerMinor, "sourcer_service_fee", "sourcing-settle:" + requestId + ":sourcer");
    if (deliveryAgentMinor > 0 && request.transporter_id) add("user_available:" + request.transporter_id, deliveryAgentMinor, "delivery_fee", "sourcing-settle:" + requestId + ":delivery_agent");
    if (platformMinor > 0) add("platform_revenue", platformMinor, "platform_fee", "sourcing-settle:" + requestId + ":platform");
    if (clientMinor > 0) add("user_available:" + request.client_id, clientMinor, "refund", "sourcing-settle:" + requestId + ":client");
    const { error } = await db.rpc("ledger_post_batch", { p_transfers: lines });
    if (error) throw new HttpError(409, "Provider settlement is complete but the internal ledger mirror could not be posted.");
    const { error: reservationError } = await db.from("wallet_reservations").update({ status: "consumed", closed_at: new Date().toISOString() }).eq("sourcing_request_id", requestId);
    if (reservationError) throw new HttpError(409, "Provider settlement is complete but the internal sourcing reservation could not be closed.");
    const { error: requestUpdateError } = await db.from("sourcing_requests").update({ reserved_minor: 0, provider_refunded_at: clientMinor > 0 ? new Date().toISOString() : null }).eq("id", requestId);
    if (requestUpdateError) throw new HttpError(409, "Provider settlement is complete but the sourcing request balance could not be updated.");
    if (request.status === "SETTLEMENT_READY") {
      await transitionSourcing(db, request, "SETTLED", null);
      await transitionSourcing(db, request, "CLOSED", null);
    }
    await issueSourcingReceipts(db, request, {
      actualGoodsMinor: Number(request.actual_goods_minor ?? quote.goods_cost_minor), savingMinor: a.savingMinor,
      sourcerFeeMinor: Number(quote.sourcer_fee_minor), deliveryFeeMinor: Number(quote.delivery_fee_minor ?? 0),
      platformFeeMinor: Number(quote.platform_fee_minor ?? 0) + Number(quote.charges_minor ?? 0), hasDeliveryAgent: Boolean(request.transporter_id),
    });
    await db.from("notifications").insert([
      { user_id: request.sourcer_id, event_type: "payment_settled", title: "Funds released", body: request.product_type + ": " + (sourcerMinor / 100) + " " + request.currency + " has been released to your TES balance." },
      ...(clientMinor > 0 ? [{ user_id: request.client_id, event_type: "payment_settled", title: "You saved money", body: request.product_type + ": " + (clientMinor / 100) + " " + request.currency + " was returned to your TES balance." }] : []),
      ...(deliveryAgentMinor > 0 && request.transporter_id ? [{ user_id: request.transporter_id, event_type: "payment_settled", title: "Delivery fee released", body: request.product_type + ": " + (deliveryAgentMinor / 100) + " " + request.currency + " was released to your TES balance." }] : []),
    ]);
  } else {
    if (settlementType === "dispute") {
      sourcerMinor = Number(metadata.find((m) => m.sourcer_settlement_minor != null)?.sourcer_settlement_minor ?? 0);
      deliveryAgentMinor = Number(metadata.find((m) => m.delivery_settlement_minor != null)?.delivery_settlement_minor ?? 0);
    }
    const totalFunded = payments.reduce((sum, p) => sum + Number(p.provider_funded_minor ?? 0), 0);
    clientMinor = totalFunded - sourcerMinor - deliveryAgentMinor;
    add("user_available:" + request.sourcer_id, sourcerMinor, "sourcer_service_fee", "sourcing-dispute:" + requestId + ":sourcer");
    if (deliveryAgentMinor > 0 && request.transporter_id) add("user_available:" + request.transporter_id, deliveryAgentMinor, "delivery_fee", "sourcing-dispute:" + requestId + ":delivery_agent");
    if (clientMinor > 0) add("user_available:" + request.client_id, clientMinor, "refund", "sourcing-dispute:" + requestId + ":client");
    const { error } = await db.rpc("ledger_post_batch", { p_transfers: lines });
    if (error) throw new HttpError(409, "Provider dispute settlement is complete but the internal ledger mirror could not be posted.");
    const { error: reservationError } = await db.from("wallet_reservations").update({ status: settlementType === "procurement_failed" || sourcerMinor + deliveryAgentMinor === 0 ? "released" : "consumed", closed_at: new Date().toISOString() }).eq("sourcing_request_id", requestId);
    if (reservationError) throw new HttpError(409, "Provider settlement is complete but the internal sourcing reservation could not be closed.");
    const { error: requestUpdateError } = await db.from("sourcing_requests").update({ reserved_minor: 0, provider_refunded_at: clientMinor > 0 ? new Date().toISOString() : null }).eq("id", requestId);
    if (requestUpdateError) throw new HttpError(409, "Provider settlement is complete but the sourcing request balance could not be updated.");
    if (settlementType === "procurement_failed") {
      if (request.status === "PROCUREMENT_FAILED") await transitionSourcing(db, request, "REFUNDED", null, "EscrowPay confirmed the full client refund after procurement failed.");
      if (request.status === "REFUNDED") await transitionSourcing(db, request, "CLOSED", null);
      await issueSourcingRefundReceipts(db, request, totalFunded, 0, clientMinor);
    } else if (settlementType === "dispute") {
      if (request.status === "DISPUTED") await transitionSourcing(db, request, "RESOLVED", null, String(metadata.find((m) => m.resolution_note)?.resolution_note ?? "Admin resolution recorded."));
      const totalReleased = sourcerMinor + deliveryAgentMinor;
      if (request.status === "RESOLVED") await transitionSourcing(db, request, totalReleased > 0 ? "SETTLED" : "REFUNDED", null, totalReleased > 0 ? undefined : "EscrowPay confirmed the client refund after dispute resolution.");
      if (request.status === "SETTLED" || request.status === "REFUNDED") await transitionSourcing(db, request, "CLOSED", null);
      await issueSourcingRefundReceipts(db, request, totalFunded, sourcerMinor, clientMinor, deliveryAgentMinor, request.transporter_id);
    }
    await db.from("notifications").insert([
      { user_id: request.client_id, event_type: "sourcing_settlement", title: "Sourcing funds reconciled", body: request.product_type + ": provider settlement is complete." },
      { user_id: request.sourcer_id, event_type: "sourcing_settlement", title: "Sourcing funds reconciled", body: request.product_type + ": provider settlement is complete." },
      ...(deliveryAgentMinor > 0 && request.transporter_id ? [{ user_id: request.transporter_id, event_type: "sourcing_settlement", title: "Sourcing delivery payment reconciled", body: request.product_type + ": provider settlement is complete." }] : []),
    ]);
  }
  return { settled: true, pending: false, settlementType, sourcerMinor, deliveryAgentMinor, clientMinor, platformMinor };
}

async function setSettlementTargets(db: Db, requestId: string, type: string, targets: Array<{ id: string; release: number; refund: number }>, extra: Record<string, unknown> = {}) {
  for (const target of targets) {
    const { data: payment } = await db.from("sourcing_provider_payments").select("amount_minor,provider_metadata").eq("id", target.id).eq("request_id", requestId).eq("provider_environment", providerEnvironment).eq("provider_environment", providerEnvironment).maybeSingle();
    if (!payment) throw new HttpError(404, "Sourcing payee payment not found while recording settlement instructions.");
    const metadata = record(payment.provider_metadata);
    if (!Number.isSafeInteger(target.release) || !Number.isSafeInteger(target.refund)
        || target.release < 0 || target.refund < 0
        || target.release + target.refund !== Number(payment.amount_minor)) {
      throw new HttpError(409, "Sourcing settlement targets must conserve each saved payee amount.");
    }
    if (metadata.settlement_type && metadata.settlement_type !== type) {
      throw new HttpError(409, "A different sourcing settlement decision is already recorded.");
    }
    if (metadata.settlement_type && (
      Number(metadata.settlement_release_minor ?? 0) !== target.release
      || Number(metadata.settlement_refund_minor ?? 0) !== target.refund
    )) {
      throw new HttpError(409, "The saved sourcing settlement amounts cannot be changed after provider instructions are recorded.");
    }
    for (const [key, value] of Object.entries(extra)) {
      if (metadata[key] != null && String(metadata[key]) !== String(value)) {
        throw new HttpError(409, "The saved sourcing settlement decision metadata cannot be changed.");
      }
    }
    const nextMetadata = {
      ...metadata, settlement_type: type, settlement_release_minor: target.release,
      settlement_refund_minor: target.refund, ...extra,
    };
    const { error } = await db.from("sourcing_provider_payments").update({
      provider_metadata: nextMetadata, updated_at: new Date().toISOString(),
    }).eq("id", target.id).eq("request_id", requestId).eq("provider_environment", providerEnvironment);
    if (error) throw new HttpError(500, "Could not save the sourcing settlement instructions.");
  }
}

async function preflightSourcingCheckout(
  db: Db,
  ep: Api,
  userId: string,
  request: Record<string, unknown>,
  quote: Record<string, unknown>,
) {
  if (request.client_id !== userId) throw new HttpError(403, "Only the client can approve and fund this sourcing quote.");
  if (!request.sourcer_id) throw new HttpError(409, "A Sourcer must accept the request before quote payment can begin.");
  const hasTransporter = Boolean(request.transporter_id);
  const plan = sourcingPlan(quote, hasTransporter);
  const budgetMinor = Number(request.max_budget_minor ?? request.budget_minor ?? 0);
  if (!Number.isSafeInteger(plan.totalMinor) || plan.totalMinor <= 0
      || !Number.isSafeInteger(budgetMinor) || budgetMinor <= 0 || plan.totalMinor > budgetMinor) {
    throw new HttpError(409, "The quote total does not match its allocation or exceeds the approved budget ceiling.");
  }

  const { data: priorRows, error: priorRowsError } = await db.from("sourcing_provider_payments")
    .select("quote_id,payee_role,payee_id,amount_minor,provider_party_id,provider_payout_account_id,provider_transaction_id")
    .eq("request_id", String(request.id));
  if (priorRowsError) throw new HttpError(500, "Could not check existing sourcing provider payments.");
  if ((priorRows ?? []).some((row) => row.quote_id !== quote.id)) {
    throw new HttpError(409, "A different quote already has provider transactions. Reconcile those transactions before changing the quote.");
  }

  const payerPartyId = await getVerifiedParticipant(db, userId);
  const sourcerPartyId = await getVerifiedParticipant(db, String(request.sourcer_id));
  const sourcerPayoutId = await getVerifiedPayout(db, String(request.sourcer_id), sourcerPartyId);
  const payeeConfigs: Array<{ role: string; payeeId: string | null; partyId: string; payoutId: string; amountMinor: number }> = [
    { role: "sourcer", payeeId: String(request.sourcer_id), partyId: sourcerPartyId, payoutId: sourcerPayoutId, amountMinor: plan.payees.find((p) => p.role === "sourcer")?.amountMinor ?? 0 },
  ];

  if (hasTransporter) {
    const { data: agentProfile, error: agentProfileError } = await db.from("agent_profiles")
      .select("managed,claimed_at").eq("user_id", String(request.transporter_id)).maybeSingle();
    if (agentProfileError) throw new HttpError(500, "Could not verify the selected transporter account.");
    if (!agentProfile || (agentProfile.managed && !agentProfile.claimed_at)) {
      throw new HttpError(409, "The selected transporter must have an active TES account before their fee can be funded.");
    }
    const transporterPartyId = await getVerifiedParticipant(db, String(request.transporter_id));
    const transporterPayoutId = await getVerifiedPayout(db, String(request.transporter_id), transporterPartyId);
    payeeConfigs.push({ role: "delivery_agent", payeeId: String(request.transporter_id), partyId: transporterPartyId, payoutId: transporterPayoutId, amountMinor: plan.payees.find((p) => p.role === "delivery_agent")?.amountMinor ?? 0 });
  }

  const platformAmount = plan.payees.find((p) => p.role === "platform")?.amountMinor ?? 0;
  if (platformAmount > 0) {
    const platformPartyId = Deno.env.get("ESCROWPAY_PLATFORM_PARTY_ID") ?? "";
    const platformPayoutId = Deno.env.get("ESCROWPAY_PLATFORM_PAYOUT_ACCOUNT_ID") ?? "";
    if (!platformPartyId || !platformPayoutId) throw new HttpError(503, "The platform payee is not configured for EscrowPay.");
    const [{ data: platformParticipant, error: participantError }, { data: platformPayout, error: payoutError }] = await Promise.all([
      db.from("marketplace_provider_participants").select("user_id,party_id,verification_status")
        .eq("party_id", platformPartyId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
      db.from("marketplace_provider_payout_accounts").select("user_id,provider_party_id,payout_eligible,verification_status,account_name_match")
        .eq("payout_account_id", platformPayoutId).eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment).maybeSingle(),
    ]);
    if (participantError || payoutError) throw new HttpError(500, "Could not verify the platform EscrowPay payout destination.");
    if (!platformParticipant || !platformParticipant.user_id || platformParticipant.verification_status !== "verified" || !platformPayout
        || platformPayout.user_id !== platformParticipant.user_id || platformPayout.provider_party_id !== platformPartyId || platformPayout.verification_status !== "verified"
        || !platformPayout.payout_eligible || platformPayout.account_name_match !== true) {
      throw new HttpError(409, "The platform payee does not have a verified EscrowPay payout destination.");
    }
    payeeConfigs.push({ role: "platform", payeeId: null, partyId: platformPartyId, payoutId: platformPayoutId, amountMinor: platformAmount });
  }

  for (const row of priorRows ?? []) {
    const expected = payeeConfigs.find((payee) => payee.role === row.payee_role);
    if (!expected || Number(row.amount_minor) !== expected.amountMinor || row.payee_id !== expected.payeeId
        || row.provider_party_id !== expected.partyId || row.provider_payout_account_id !== expected.payoutId) {
      throw new HttpError(409, "A saved sourcing payee payment no longer matches the verified quote allocation. Manual reconciliation is required.");
    }
  }

  const needsNewTransaction = plan.payees.some((payee) =>
    !(priorRows ?? []).some((row) => row.payee_role === payee.role && Boolean(row.provider_transaction_id))
  );
  if (needsNewTransaction) {
    const feeConfiguration = unwrapData(await ep.request<Record<string, unknown>>("/fees/configuration"));
    if (!isEscrowPayFeeConfigurationSafe(feeConfiguration)) {
      throw new HttpError(409, "EscrowPay test fee settings must be payer-borne with zero provider marketplace commission. No sourcing checkout was started.");
    }
  }
  return { plan, payerPartyId, payeeConfigs };
}

async function createCheckout(db: Db, ep: Api, userId: string, requestId: string, quoteId: string) {
  const { data: initialRequest, error: requestError } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  if (requestError) throw new HttpError(500, "Could not load the sourcing request.");
  if (!initialRequest || initialRequest.client_id !== userId) throw new HttpError(403, "Only the client can approve and fund this sourcing quote.");
  const { data: candidateQuote, error: quoteError } = await db.from("sourcing_quotes").select("*")
    .eq("id", quoteId).eq("request_id", requestId).eq("provider_environment", providerEnvironment).maybeSingle();
  if (quoteError) throw new HttpError(500, "Could not load the selected sourcing quote.");
  if (!candidateQuote) throw new HttpError(404, "The selected sourcing quote was not found.");

  // Validate every party, payout destination and provider fee rule before the
  // database RPC locks the approved quote and transporter assignment.
  const preflight = await preflightSourcingCheckout(db, ep, userId, initialRequest, candidateQuote);

  // This RPC locks the request row, verifies the latest quote and expected transporter,
  // snapshots the allocation, and moves the request to PAYMENT_PENDING atomically.
  const { data: claimedRequest, error: claimError } = await db.rpc("claim_sourcing_quote_for_payment", {
    p_request_id: requestId,
    p_quote_id: quoteId,
    p_client_id: userId,
    p_expected_transporter_id: initialRequest.transporter_id ?? null,
  });
  if (claimError || !claimedRequest || typeof claimedRequest !== "object") {
    throw new HttpError(409, "The quote or transporter assignment changed before checkout could be locked. Refresh and try again.");
  }
  const request = record(claimedRequest) as typeof initialRequest;
  if (String(request.id ?? "") !== requestId || String(request.client_id ?? "") !== userId
      || String(request.status ?? "") !== "PAYMENT_PENDING"
      || request.sourcer_id !== initialRequest.sourcer_id
      || request.transporter_id !== initialRequest.transporter_id
      || request.currency !== initialRequest.currency) {
    throw new HttpError(409, "The sourcing request changed before checkout could be locked. No new provider transaction was created.");
  }
  const { data: quote, error: approvedQuoteError } = await db.from("sourcing_quotes").select("*")
    .eq("id", quoteId).eq("request_id", requestId).eq("provider_environment", providerEnvironment).maybeSingle();
  if (approvedQuoteError || !quote) throw new HttpError(409, "The locked approved quote could not be reloaded.");
  const plan = sourcingPlan(quote, Boolean(request.transporter_id));
  const samePlan = plan.totalMinor === preflight.plan.totalMinor
    && plan.payees.length === preflight.plan.payees.length
    && plan.payees.every((payee, index) => payee.role === preflight.plan.payees[index]?.role
      && payee.amountMinor === preflight.plan.payees[index]?.amountMinor);
  if (!samePlan) throw new HttpError(409, "The approved quote allocation changed during checkout preflight. Refresh before trying again.");

  const checkoutLinks = [];
  for (const payee of preflight.payeeConfigs) {
    if (payee.amountMinor <= 0) continue;
    const result = await createOrReuseSourcingCheckout(db, ep, {
      requestId, quoteId, payerId: userId, payerPartyId: preflight.payerPartyId, payeeId: payee.payeeId,
      payeeRole: payee.role, payeePartyId: payee.partyId, payoutAccountId: payee.payoutId,
      amountMinor: payee.amountMinor, currency: String(request.currency), productType: String(request.product_type),
    });
    checkoutLinks.push({
      payeeRole: payee.role, amountMinor: payee.amountMinor, checkoutUrl: result.checkoutUrl ?? "",
      status: result.funded ? "funded" : "pending",
    });
  }
  const funding = await syncSourcingFunding(db, requestId);
  return {
    ok: true, checkoutLinks: checkoutLinks.filter((x) => x.checkoutUrl),
    paymentCount: funding.paymentCount, fundedCount: funding.fundedCount, allFunded: funding.allFunded,
    needsReview: funding.needsReview,
  };
}

async function reconcileRequest(db: Db, ep: Api, requestId: string) {
  const { data: rows, error: rowsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (rowsError) throw new HttpError(500, "Could not load sourcing provider payments for reconciliation.");
  for (const payment of rows ?? []) await refreshProviderPayment(db, ep, payment);

  const funding = await syncSourcingFunding(db, requestId);
  const { data: refreshedRows, error: refreshedRowsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (refreshedRowsError) throw new HttpError(500, "Could not reload sourcing provider payments after reconciliation.");
  const { data: request, error: requestError } = await db.from("sourcing_requests").select("id,client_id,status").eq("id", requestId).maybeSingle();
  if (requestError || !request) throw new HttpError(404, "The sourcing request could not be loaded for reconciliation.");

  const receiptTargetsComplete = Boolean(refreshedRows?.length) && refreshedRows.every((payment) => {
    const metadata = record(payment.provider_metadata);
    const release = Number(metadata.settlement_release_minor);
    const refund = Number(metadata.settlement_refund_minor);
    return metadata.settlement_type === "receipt"
      && Number.isSafeInteger(release) && Number.isSafeInteger(refund)
      && release >= 0 && refund >= 0 && release + refund === Number(payment.amount_minor);
  });
  if (request.status === "SETTLEMENT_READY" && !receiptTargetsComplete) {
    // Receipt was already confirmed before this state was reached. Replaying the
    // client-confirmed decision repairs any interrupted target writes safely.
    const settlement = await confirmReceipt(db, ep, String(request.client_id), requestId);
    return { ...funding, settlement, blocked: settlement.blocked };
  }

  const hasSettlement = (refreshedRows ?? []).some((payment) => Boolean(record(payment.provider_metadata).settlement_type));
  const applied = hasSettlement
    ? await applyTargets(db, ep, refreshedRows ?? [], "Retrying the previously recorded sourcing settlement.")
    : { blocked: false };
  const settlement = await syncSourcingSettlement(db, requestId);
  return { ...funding, settlement, blocked: applied.blocked };
}

async function openDispute(db: Db, userId: string, requestId: string, reason: string) {
  if (typeof reason !== "string" || !reason.trim()) throw new HttpError(400, "Tell us what went wrong before opening a dispute.");
  const { data: request, error } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  if (error) throw new HttpError(500, "Could not load the sourcing request.");
  if (!request || request.client_id !== userId) throw new HttpError(403, "Only the client can open a sourcing dispute.");
  if (!["DELIVERED_PENDING_RECEIPT", "INSPECTION_PERIOD_ACTIVE"].includes(request.status)) {
    throw new HttpError(409, "This sourcing request is not at a stage where a receipt dispute can be opened.");
  }
  const { data: payments, error: paymentsError } = await db.from("sourcing_provider_payments").select("id,status,provider_metadata,provider_last_status,provider_funded_minor,amount_minor,provider_released_minor,provider_refunded_minor").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (paymentsError) throw new HttpError(500, "Could not verify the held sourcing payments.");
  if (!payments?.length || payments.some((p) => !exactProviderFunding(p) || String(p.provider_last_status ?? "") !== "funded"
      || Number(p.provider_released_minor ?? 0) !== 0 || Number(p.provider_refunded_minor ?? 0) !== 0)) {
    throw new HttpError(409, "A dispute can only be opened while every sourcing payee amount remains fully held by EscrowPay.");
  }
  await transitionSourcing(db, request, "DISPUTED", userId, reason.trim().slice(0, 2000));
  const { error: notifyError } = await db.from("notifications").insert({
    user_id: request.sourcer_id, event_type: "dispute_opened", title: "Sourcing dispute opened",
    body: request.product_type + ": the client reported a problem. EscrowPay funds remain held pending review.",
  });
  return { ok: true, status: "DISPUTED", notificationPending: Boolean(notifyError) };
}

async function confirmReceipt(db: Db, ep: Api, userId: string, requestId: string) {
  const { data: request } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  if (!request || request.client_id !== userId) throw new HttpError(403, "Only the client can confirm receipt.");
  if (!["DELIVERED_PENDING_RECEIPT", "RECEIPT_CONFIRMED", "SETTLEMENT_READY"].includes(request.status)) {
    throw new HttpError(409, "This sourcing request is not awaiting receipt confirmation or settlement retry.");
  }
  const { data: payments, error: paymentsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (paymentsError) throw new HttpError(500, "Could not load sourcing provider payments.");
  if (!payments?.length) throw new HttpError(409, "No provider payee transactions exist for this sourcing request.");
  const quoteIds = [...new Set(payments.map((payment) => String(payment.quote_id)))];
  if (quoteIds.length !== 1) throw new HttpError(409, "Multiple sourcing quotes have provider payments. Manual reconciliation is required.");
  const existingSettlementType = payments.map((payment) => String(record(payment.provider_metadata).settlement_type ?? "")).find(Boolean);
  if (existingSettlementType && existingSettlementType !== "receipt") {
    throw new HttpError(409, "A different sourcing settlement decision is already recorded.");
  }
  const settlementRetry = existingSettlementType === "receipt";
  const plan = sourcingPlan({
    goods_cost_minor: request.quoted_goods_minor, sourcer_fee_minor: request.quoted_sourcer_fee_minor,
    delivery_fee_minor: request.quoted_delivery_fee_minor, platform_fee_minor: request.quoted_platform_fee_minor, charges_minor: 0,
  }, Boolean(request.transporter_id));
  const expected = assertSourcingPaymentRows(request, {
    goods_cost_minor: request.quoted_goods_minor, sourcer_fee_minor: request.quoted_sourcer_fee_minor,
    delivery_fee_minor: request.quoted_delivery_fee_minor, platform_fee_minor: request.quoted_platform_fee_minor, charges_minor: 0,
  }, payments);
  const allFunded = expected.length === plan.payees.length && expected.every((payment) => {
    if (!payment || !exactProviderFunding(payment)) return false;
    const released = Number(payment.provider_released_minor ?? 0);
    const refunded = Number(payment.provider_refunded_minor ?? 0);
    if (released < 0 || refunded < 0 || released + refunded > Number(payment.amount_minor)) return false;
    if (!settlementRetry) return String(payment.provider_last_status ?? "") === "funded" && released === 0 && refunded === 0;
    return ["funded", ...SETTLED_PROVIDER_STATES, "refunded"].includes(String(payment.provider_last_status ?? ""));
  });
  if (!allFunded) throw new HttpError(409, "Every sourcing payee transaction must be fully funded by EscrowPay before receipt settlement can continue.");
  const quote = {
    goods_cost_minor: request.quoted_goods_minor, sourcer_fee_minor: request.quoted_sourcer_fee_minor,
    delivery_fee_minor: request.quoted_delivery_fee_minor, platform_fee_minor: request.quoted_platform_fee_minor, charges_minor: 0,
  };
  const a = allocateSourcingSettlement({
    quotedGoodsMinor: Number(quote.goods_cost_minor), actualGoodsMinor: Number(request.actual_goods_minor ?? quote.goods_cost_minor),
    sourcerFeeMinor: Number(quote.sourcer_fee_minor), deliveryFeeMinor: Number(quote.delivery_fee_minor ?? 0),
    platformFeeMinor: Number(quote.platform_fee_minor ?? 0), hasDeliveryAgent: Boolean(request.transporter_id),
  });
  if (a.escrowMinor !== Number(request.escrow_minor)) throw new HttpError(409, "The internal escrow does not match the provider-funded quote. Manual reconciliation is required.");
  let currentRequest = request;
  if (currentRequest.status === "DELIVERED_PENDING_RECEIPT") {
    await transitionSourcing(db, currentRequest, "RECEIPT_CONFIRMED", userId, undefined, {}, { receipt_confirmed_at: new Date().toISOString() });
    currentRequest = { ...currentRequest, status: "RECEIPT_CONFIRMED" };
  }
  if (currentRequest.status === "RECEIPT_CONFIRMED") {
    await transitionSourcing(db, currentRequest, "SETTLEMENT_READY", null);
    currentRequest = { ...currentRequest, status: "SETTLEMENT_READY" };
  }
  const amountFor = (role: string) => a.lines.find((line) => line.role === role)?.amountMinor ?? 0;
  const targets = expected.map((payment) => {
    if (!payment) throw new HttpError(409, "An approved sourcing payee payment is missing.");
    const paymentId = String(payment.id ?? "");
    if (!paymentId) throw new HttpError(409, "A sourcing payee payment is missing its internal identity.");
    const role = String(payment.payee_role ?? "");
    const release = amountFor(role);
    const amount = Number(payment.amount_minor);
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(release) || release < 0 || release > amount) {
      throw new HttpError(409, "The approved sourcing settlement does not conserve the payee allocation.");
    }
    return { id: paymentId, release, refund: amount - release };
  });
  await setSettlementTargets(db, requestId, "receipt", targets, { settlement_saving_minor: a.savingMinor });
  const applied = await applyTargets(db, ep, expected.filter(Boolean) as Record<string, unknown>[], "Sourcing receipt confirmed by the client.");
  const result = await syncSourcingSettlement(db, requestId);
  return { ...result, savingMinor: a.savingMinor, blocked: applied.blocked };
}

async function refundAll(db: Db, ep: Api, userId: string, requestId: string) {
  const { data: request } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  if (!request || request.sourcer_id !== userId || request.status !== "PROCUREMENT_FAILED") {
    throw new HttpError(403, "Only the assigned Sourcer can request a refund after procurement fails.");
  }
  const { data: payments, error: paymentsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (paymentsError) throw new HttpError(500, "Could not load sourcing provider payments for refund.");
  if (!payments?.length) throw new HttpError(409, "No EscrowPay sourcing transactions exist to refund.");
  const refundQuoteIds = [...new Set(payments.map((payment) => String(payment.quote_id)))];
  if (refundQuoteIds.length !== 1) throw new HttpError(409, "Multiple sourcing quotes have provider payments. Manual reconciliation is required.");
  const { data: refundQuote, error: refundQuoteError } = await db.from("sourcing_quotes").select("*")
    .eq("id", refundQuoteIds[0]).eq("request_id", requestId).eq("provider_environment", providerEnvironment).maybeSingle();
  if (refundQuoteError || !refundQuote) throw new HttpError(409, "The approved sourcing quote is missing for refund.");
  assertSourcingPaymentRows(request, refundQuote, payments);
  const existingType = payments.map((p) => String(record(p.provider_metadata).settlement_type ?? "")).find(Boolean);
  if (existingType && existingType !== "procurement_failed") throw new HttpError(409, "A different sourcing settlement decision is already recorded.");
  const settlementRetry = existingType === "procurement_failed";
  if (payments.some((p) =>
    !exactProviderFunding(p)
    || Number(p.provider_released_minor ?? 0) !== 0
    || Number(p.provider_refunded_minor ?? 0) > Number(p.amount_minor)
    || (!settlementRetry && String(p.provider_last_status ?? "") !== "funded")
  )) throw new HttpError(409, "Every sourcing payee transaction must be fully funded and within its saved refund target before procurement refund can continue.");
  await setSettlementTargets(db, requestId, "procurement_failed", payments.map((p) => ({ id: p.id, release: 0, refund: Number(p.amount_minor) })));
  const applied = await applyTargets(db, ep, payments, "Procurement failed; return all held sourcing funds to the client.");
  return { ...(await syncSourcingSettlement(db, requestId)), blocked: applied.blocked };
}

async function resolveDispute(db: Db, ep: Api, req: Request, adminId: string, requestId: string, sourcerPercent: number, note: string) {
  if (!Number.isInteger(sourcerPercent) || sourcerPercent < 0 || sourcerPercent > 100) throw new HttpError(400, "Sourcer share must be between 0 and 100 percent.");
  if (!note.trim()) throw new HttpError(400, "A written dispute resolution note is required.");
  const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", adminId).single();
  if (!admin?.is_platform_admin) throw new HttpError(403, "Only platform admins can resolve sourcing disputes.");
  await requireMfa(req, db, adminId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
  const { data: request } = await db.from("sourcing_requests").select("*").eq("id", requestId).maybeSingle();
  if (!request || request.status !== "DISPUTED") throw new HttpError(409, "This sourcing request has no open dispute.");
  const { data: payments, error: paymentsError } = await db.from("sourcing_provider_payments").select("*").eq("request_id", requestId).eq("provider_environment", providerEnvironment);
  if (paymentsError) throw new HttpError(500, "Could not load sourcing provider payments for dispute resolution.");
  if (!payments?.length) throw new HttpError(409, "No EscrowPay payee transactions exist for this sourcing dispute.");
  const quoteIds = [...new Set(payments.map((payment) => String(payment.quote_id)))];
  if (quoteIds.length !== 1) throw new HttpError(409, "Multiple sourcing quotes have provider payments. Manual reconciliation is required.");
  const { data: disputeQuote, error: disputeQuoteError } = await db.from("sourcing_quotes").select("*")
    .eq("id", quoteIds[0]).eq("request_id", requestId).eq("provider_environment", providerEnvironment).maybeSingle();
  if (disputeQuoteError || !disputeQuote) throw new HttpError(409, "The approved sourcing quote is missing for dispute resolution.");
  assertSourcingPaymentRows(request, disputeQuote, payments);
  const deliveryCompleted = Boolean(request.delivered_at || request.receipt_confirmed_at);
  const sourcerPayment = payments.find((p) => p.payee_role === "sourcer" && p.payee_id === request.sourcer_id);
  if (!sourcerPayment) throw new HttpError(409, "The Sourcer payee transaction is missing.");
  const sourcerRelease = Math.floor(Number(sourcerPayment.amount_minor) * sourcerPercent / 100);
  const deliveryPayment = payments.find((p) => p.payee_role === "delivery_agent" && p.payee_id === request.transporter_id);
  const deliveryRelease = deliveryPayment && deliveryCompleted ? Number(deliveryPayment.amount_minor) : 0;
  const targets = payments.map((p) => {
    const release = p.payee_role === "sourcer" ? sourcerRelease : p.payee_role === "delivery_agent" ? deliveryRelease : 0;
    return { id: p.id, release, refund: Math.max(0, Number(p.amount_minor) - release) };
  });
  const existingDecision = payments.map((p) => record(p.provider_metadata)).find((m) => m.settlement_type === "dispute");
  if (existingDecision && (Number(existingDecision.sourcer_percent) !== sourcerPercent || String(existingDecision.resolution_note ?? "") !== note.trim().slice(0, 2000))) {
    throw new HttpError(409, "A different dispute decision has already been recorded. Reconcile the existing decision before any change.");
  }
  const existingSettlementType = payments.map((p) => String(record(p.provider_metadata).settlement_type ?? "")).find(Boolean);
  if (existingSettlementType && existingSettlementType !== "dispute") throw new HttpError(409, "A different sourcing settlement decision is already recorded.");
  const settlementRetry = Boolean(existingDecision);
  if (payments.some((payment) => {
    const target = targets.find((item) => item.id === payment.id);
    const released = Number(payment.provider_released_minor ?? 0);
    const refunded = Number(payment.provider_refunded_minor ?? 0);
    return !target || !exactProviderFunding(payment) || released < 0 || refunded < 0
      || released > target.release || refunded > target.refund
      || (!settlementRetry && (String(payment.provider_last_status ?? "") !== "funded" || released !== 0 || refunded !== 0));
  })) throw new HttpError(409, "Every sourcing payee transaction must be fully funded and within its saved dispute settlement target.");
  await setSettlementTargets(db, requestId, "dispute", targets, {
    sourcer_settlement_minor: sourcerRelease, delivery_settlement_minor: deliveryRelease,
    resolution_note: note.trim().slice(0, 2000), sourcer_percent: sourcerPercent,
  });
  const { data: auditEntry, error: auditLookupError } = await db.from("audit_log").select("id")
    .eq("actor_user_id", adminId).eq("action", "SOURCING_DISPUTE_RESOLUTION_RECORDED")
    .eq("entity_type", "sourcing_request").eq("entity_id", requestId).limit(1).maybeSingle();
  if (auditLookupError) throw new HttpError(500, "Could not verify the sourcing dispute audit record.");
  if (!auditEntry) {
    const { error: auditInsertError } = await db.from("audit_log").insert({
      actor_user_id: adminId, action: "SOURCING_DISPUTE_RESOLUTION_RECORDED", entity_type: "sourcing_request", entity_id: requestId,
      after_state: { sourcerPercent, note: note.trim(), sourcerRelease, deliveryRelease, providerSettlementPending: true },
    });
    if (auditInsertError) throw new HttpError(500, "Could not record the sourcing dispute audit event. Provider settlement was not started.");
  }
  const applied = await applyTargets(db, ep, payments, "TES admin sourcing dispute resolution: " + note.trim().slice(0, 500));
  const result = await syncSourcingSettlement(db, requestId);
  return { ok: true, ...result, blocked: applied.blocked };
}

async function processProviderEvent(db: Db, ep: Api, transactionId: string) {
  const { data: payment, error } = await db.from("sourcing_provider_payments").select("request_id")
    .eq("provider_transaction_id", transactionId).maybeSingle();
  if (error) throw new HttpError(500, "Could not locate the sourcing payment for this provider event.");
  if (!payment) return { found: false };
  const result = await reconcileRequest(db, ep, String(payment.request_id));
  return { found: true, ...result };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const body = await req.json();
    const action = String(body.action ?? "");
    const db = serviceClient();

    if (action === "open_dispute") {
      const userId = await getCallerId(req);
      await enforceRateLimit(db, userId, "escrowpay_sourcing", { limit: 20, windowMs: 60_000 }, "using sourcing actions");
      if (typeof body.requestId !== "string" || typeof body.reason !== "string") throw new HttpError(400, "requestId and reason are required.");
      return jsonResponse(await openDispute(db, userId, body.requestId, body.reason));
    }

    const secret = apiKey();
    if (!secret) throw new HttpError(503, "EscrowPay test API credentials are not configured.");
    const ep = createEscrowPayClient(secret, fetch, providerEnvironment);

    if (action === "process_provider_event") {
      await requireServiceRole(req);
      if (typeof body.transactionId !== "string") throw new HttpError(400, "transactionId is required.");
      return jsonResponse(await processProviderEvent(db, ep, body.transactionId));
    }
    if (action === "reconcile_request") {
      if (typeof body.requestId !== "string") throw new HttpError(400, "requestId is required.");
      let service = false;
      try { await requireServiceRole(req); service = true; } catch { service = false; }
      if (!service) {
        const userId = await getCallerId(req);
        await enforceRateLimit(db, userId, "escrowpay_sourcing_reconcile", { limit: 20, windowMs: 60_000 }, "checking sourcing payment status");
        const { data: request } = await db.from("sourcing_requests").select("client_id,sourcer_id,transporter_id").eq("id", body.requestId).maybeSingle();
        if (!request || ![request.client_id, request.sourcer_id].includes(userId)) {
          throw new HttpError(403, "Only sourcing participants can reconcile these payments.");
        }
      }
      return jsonResponse(await reconcileRequest(db, ep, body.requestId));
    }

    const userId = await getCallerId(req);
    await enforceRateLimit(db, userId, "escrowpay_sourcing", { limit: 20, windowMs: 60_000 }, "using sourcing actions");
    if (action === "create_checkout") {
      if (typeof body.requestId !== "string" || typeof body.quoteId !== "string") throw new HttpError(400, "requestId and quoteId are required.");
      return jsonResponse(await createCheckout(db, ep, userId, body.requestId, body.quoteId));
    }
    if (action === "confirm_receipt") {
      if (typeof body.requestId !== "string") throw new HttpError(400, "requestId is required.");
      return jsonResponse(await confirmReceipt(db, ep, userId, body.requestId));
    }
    if (action === "refund_all") {
      if (typeof body.requestId !== "string") throw new HttpError(400, "requestId is required.");
      return jsonResponse(await refundAll(db, ep, userId, body.requestId));
    }
    if (action === "resolve_dispute") {
      if (typeof body.requestId !== "string" || typeof body.note !== "string") throw new HttpError(400, "requestId and note are required.");
      return jsonResponse(await resolveDispute(db, ep, req, userId, body.requestId, Number(body.sourcerPercent), body.note));
    }
    throw new HttpError(400, "Unknown sourcing payment action.");
  } catch (error) {
    if (error instanceof EscrowPayError) return new Response(JSON.stringify({ error: error.message, code: error.code, providerStatus: error.status }), { status: error.status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    return errorResponse(error);
  }
});
