import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { isServiceRoleBearer } from "../_shared/requireServiceRole.ts";
import { buildOrderPaymentPlan, aggregateProviderOrderState, deliveryFeeSharesFunded } from "../_shared/escrowpayMultiPayee.ts";
import type { FeePayer } from "../_shared/feeShare.ts";
import { getEscrowPayEnvironment } from "../_shared/escrowpayEnvironment.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const base = "https://production-business-api.escrowpay.app/api/v1";
const providerEnvironment = getEscrowPayEnvironment(Deno.env.get("ESCROWPAY_ENV"));
const providerFetch = (input: RequestInfo | URL, init: RequestInit = {}) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) });
const headers = (key: string) => ({ Accept: "application/json", "X-API-Key": key });
const unwrap = (x: any) => x?.data && typeof x.data === "object" ? x.data : x;
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
async function callSourcingEscrow(url: string, service: string, body: Record<string, unknown>) {
  const response = await providerFetch(url + "/functions/v1/escrowpay-sourcing", {
    method: "POST",
    headers: { Authorization: "Bearer " + service, apikey: service, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error ?? payload.message ?? "Sourcing provider reconciliation failed."));
  return payload;
}

async function syncOrderProviderStatus(db: ReturnType<typeof createClient<any>>, orderId: string) {
  const [{ data: rows, error: rowsError }, { data: order, error: orderError }] = await Promise.all([
    db.from("payments").select("payer_id,payee_id,amount,status,provider_last_status,provider_settlement_status,refund_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace"),
    db.from("orders").select("id,status,marketplace_resolution_status,marketplace_resolution_seller_percent,buyer_id,seller_id,total,platform_commission_pct,deal_agent_id")
      .eq("id", orderId).maybeSingle(),
  ]);
  if (rowsError || orderError) throw new Error("Could not load provider payees or order for reconciliation.");
  if (!order || !rows?.length) return "pending";
  let dealAgentCommissionPct = 0;
  if (order.deal_agent_id) {
    const { data: deal, error: dealError } = await db.from("deals").select("commission_pct")
      .eq("order_id", orderId).eq("agent_id", order.deal_agent_id).limit(1).maybeSingle();
    if (dealError) throw new Error("Could not load the deal-agent commission for reconciliation.");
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

async function syncDeliveryFeePaidAt(db: ReturnType<typeof createClient<any>>, order: Record<string, unknown>) {
  const feeMinor = Math.round(Number(order.delivery_fee ?? 0) * 100);
  if (!Number.isSafeInteger(feeMinor) || feeMinor <= 0) return false;
  const { data: rows, error } = await db.from("payments").select("payer_id,amount,status,provider_last_status,provider_funded_amount,provider_released_amount,provider_refunded_amount,provider_metadata")
    .eq("order_id", String(order.id)).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace");
  if (error) throw new Error("Could not load delivery-fee payees for reconciliation.");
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
    if (feeUpdateError) throw new Error("Could not persist the funded delivery-fee state.");
  }
  return funded;
}


async function alertOperators(db: ReturnType<typeof createClient<any>>, eventId: string, alertType: string) {
  const { error } = await db.from("marketplace_provider_webhook_alerts").insert({ webhook_event_id: eventId, alert_type: alertType });
  if (error?.code === "23505") return;
  if (error) { console.error("escrowpay processor: operator alert could not be recorded"); return; }
  const { data: admins } = await db.from("profiles").select("id").eq("is_platform_admin", true);
  if (admins?.length) await db.from("notifications").insert(admins.map((admin) => ({
    user_id: admin.id, event_type: "escrowpay_webhook_dead_letter",
    title: "EscrowPay event requires review",
    body: "A verified provider event could not be reconciled and has been moved to the dead-letter queue. Review provider operations before taking action.",
  })));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !service) return json({ error: "Scheduler database configuration is not available" }, 503);
  const db = createClient(url, service);
  const serviceAuthorized = isServiceRoleBearer(req, service);
  const cron = req.headers.get("x-cron-secret") ?? "";
  const { data: cronAuthorized, error: cronError } = serviceAuthorized
    ? { data: true, error: null }
    : await db.rpc("verify_cron_secret", { p_secret: cron });
  if (cronError || cronAuthorized !== true) return json({ error: "Forbidden" }, 403);
  const key = Deno.env.get("ESCROWPAY_SECRET_KEY") ?? Deno.env.get("ESCROWPAY_API_KEY") ?? "";
  if (!key) return json({ error: "EscrowPay server credential is missing" }, 503);
  const contextRes = await providerFetch(base + "/credential-context", { headers: headers(key) });
  const context = unwrap(await contextRes.json().catch(() => ({})));
  if (!contextRes.ok || context.environment !== providerEnvironment) return json({ error: "EscrowPay credential context does not match configured environment; no provider operation was attempted." }, 503);

  const stats = { inboxProcessed: 0, inboxFailed: 0, stuckPaymentsChecked: 0, stuckPaymentsReconciled: 0, stuckOperationsChecked: 0, stuckOperationsReconciled: 0, sourcingPaymentsChecked: 0, sourcingPaymentsReconciled: 0, dueReleases: 0, releasesLocked: 0, refundsAttempted: 0, refundsLocked: 0, failures: [] as string[] };
  // Recover abandoned claims after a worker crash, then select only events whose retry delay has elapsed.
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { error: staleClaimRecoveryError } = await db.from("marketplace_provider_webhook_events").update({
    processing_status: "received", next_attempt_at: new Date().toISOString(),
    last_error: "Recovered after processor lease expired.",
  }).eq("provider_name", "escrowpay").eq("processing_status", "processing").lt("last_attempt_at", staleBefore);
  if (staleClaimRecoveryError) throw new Error("Could not recover expired webhook claims.");

  const { data: inbox, error: inboxError } = await db.from("marketplace_provider_webhook_events")
    .select("id,provider_transaction_id,attempt_count").eq("provider_name", "escrowpay")
    .eq("processing_status", "received").is("dead_lettered_at", null)
    .or("next_attempt_at.is.null,next_attempt_at.lte." + new Date().toISOString())
    .order("received_at", { ascending: true }).limit(50);
  if (inboxError) throw new Error("Could not load the provider webhook inbox.");

  for (const event of inbox ?? []) {
    const attempt = Number(event.attempt_count ?? 0) + 1;
    const { data: claim, error: claimError } = await db.from("marketplace_provider_webhook_events")
      .update({ processing_status: "processing", attempt_count: attempt, last_attempt_at: new Date().toISOString(), next_attempt_at: null, last_error: null })
      .eq("id", event.id).eq("processing_status", "received").select("id").maybeSingle();
    if (claimError || !claim) continue; // Another worker already claimed this event.
    try {
      const { data: payment, error: paymentLookupError } = await db.from("payments").select("id,order_id,amount,currency,provider_metadata")
        .eq("provider_name", "escrowpay").eq("provider_transaction_id", event.provider_transaction_id).maybeSingle();
      if (paymentLookupError) throw new Error("Could not load the provider payment mapping.");
      if (!payment) {
        const { data: sourcingPayment, error: sourcingLookupError } = await db.from("sourcing_provider_payments").select("id,request_id")
          .eq("provider_transaction_id", event.provider_transaction_id).maybeSingle();
        if (sourcingLookupError) throw new Error("Could not load the sourcing payment mapping.");
        if (!sourcingPayment) throw new Error("Payment mapping is not available yet.");
        const result = await callSourcingEscrow(url, service, { action: "process_provider_event", transactionId: event.provider_transaction_id });
        if (!result.found) throw new Error("Sourcing provider transaction mapping was not found.");
        const { error: sourcingEventProcessedError } = await db.from("marketplace_provider_webhook_events").update({
          processing_status: "processed", processed_at: new Date().toISOString(), last_error: null,
        }).eq("id", event.id);
        if (sourcingEventProcessedError) throw new Error("Could not mark sourcing provider event processed.");
        stats.inboxProcessed++;
        continue;
      }
      const res = await providerFetch(base + "/transactions/" + encodeURIComponent(event.provider_transaction_id), { headers: headers(key) });
      const tx = unwrap(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error("provider transaction lookup failed");
      const { data: order, error: orderLookupError } = await db.from("orders").select("*")
        .eq("id", payment.order_id).maybeSingle();
      if (orderLookupError) throw new Error("Could not load the provider payment order.");
      const metadata = tx.metadata && typeof tx.metadata === "object" ? tx.metadata as Record<string, unknown> : {};
      const savedMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
        ? payment.provider_metadata as Record<string, unknown> : {};
      const reference = String(metadata.tes_order_id ?? tx.external_reference ?? "");
      const expectedMinor = Math.round(Number(payment.amount) * 100);
      const actualMinor = Number(tx.amount_minor ?? 0);
      const multiPayeeMismatch = typeof savedMetadata.payee_role === "string" && (
        String(metadata.tes_payee_role ?? "") !== savedMetadata.payee_role
        || String(metadata.tes_payer_role ?? "") !== String(savedMetadata.payer_role ?? "")
        || String(metadata.tes_fee_payer ?? "") !== "payer"
        || String(metadata.tes_payer_party_id ?? "") !== String(savedMetadata.payer_party_id ?? "")
        || String(metadata.tes_payee_party_id ?? "") !== String(savedMetadata.payee_party_id ?? "")
        || String(metadata.tes_payout_account_id ?? "") !== String(savedMetadata.payout_account_id ?? "")
        || String(tx.external_reference ?? "") !== `${payment.order_id}:${String(savedMetadata.payee_role)}:${String(savedMetadata.payer_role ?? "")}`
      );
      if (!order || (reference && reference !== payment.order_id) || multiPayeeMismatch ||
          !Number.isSafeInteger(actualMinor) || actualMinor !== expectedMinor ||
          String(tx.currency ?? "NGN").toUpperCase() !== String(payment.currency).toUpperCase()) {
        await db.from("marketplace_provider_webhook_events").update({
          processing_status: "dead_letter", dead_lettered_at: new Date().toISOString(),
          error_code: "transaction_mismatch", last_error: "Provider transaction did not match the recorded payment.",
          processed_at: new Date().toISOString(),
        }).eq("id", event.id);
        await alertOperators(db, event.id, "transaction_mismatch");
        stats.inboxFailed++;
        continue;
      }
      const funded = Number(tx.funded_minor ?? 0);
      const fundingFeeDeducted = Number(tx.funding_fee_deducted_minor ?? savedMetadata.funding_fee_deducted_minor ?? 0);
      const fundingFeeValid = Number.isSafeInteger(fundingFeeDeducted) && fundingFeeDeducted >= 0;
      const released = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refunded = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const held = Number(tx.escrow_held_minor ?? tx.available_minor ?? funded - released - refunded);
      const status = String(tx.status ?? "").toLowerCase();
      const hold = ["under_review","compliance_hold","administrative_hold","on_hold","held"].includes(status) ||
        tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      const valid = [funded,released,refunded,held].every(Number.isSafeInteger) && funded >= 0 && released >= 0 && refunded >= 0 && held >= 0 && released + refunded + held === funded;
      if (!valid) throw new Error("provider balance fields inconsistent");
      const fullyReleased = funded > 0 && released === funded && refunded === 0;
      const fullyRefunded = funded > 0 && refunded === funded && released === 0;
      const fullySettled = funded > 0 && released + refunded === funded;
      const fundingMismatch = (status === "funded" || fullyRefunded || fullySettled) && (!fundingFeeValid || fundingFeeDeducted !== 0 || funded + fundingFeeDeducted !== expectedMinor || (typeof savedMetadata.payee_role === "string" && metadata.tes_fee_payer !== "payer"));
      const fullyFundedAndHeld = status === "funded" && !fundingMismatch && released === 0 && refunded === 0;
      const { error: paymentUpdateError } = await db.from("payments").update({
        provider_last_status: status,
        provider_funded_amount: funded / 100,
        provider_released_amount: released / 100,
        provider_refunded_amount: refunded / 100,
        provider_funded_at: funded > 0 ? (tx.funded_at ?? new Date().toISOString()) : null,
        provider_released_at: fullyReleased ? (tx.released_at ?? new Date().toISOString()) : null,
        provider_refunded_at: fullyRefunded ? (tx.refunded_at ?? new Date().toISOString()) : null,
        provider_settlement_status: hold || fundingMismatch ? "pending" : fullySettled ? "settled" : "pending",
        refund_status: fullyRefunded ? "succeeded" : refunded > 0 ? "processing" : "not_requested",
        provider_metadata: { ...savedMetadata, fee_payer: metadata.tes_fee_payer === "payer" ? "payer" : null, last_reconciled_at: new Date().toISOString(), compliance_hold: hold, provider_compliance_hold: hold, funding_fee_deducted_minor: fundingFeeValid ? fundingFeeDeducted : null, held_minor: held },
        ...(fundingMismatch || hold ? { status: "funding_review" } : fullyRefunded ? { status: "refunded" } : fullySettled ? { status: "settled", settled_at: new Date().toISOString() } : fullyFundedAndHeld ? { status: "funded" } : funded > 0 ? { status: "processing" } : {}),
      }).eq("id", payment.id);
      if (paymentUpdateError) throw new Error("could not save reconciled provider payment state");
      const { data: pendingOperations, error: pendingOperationsError } = await db.from("marketplace_provider_operations")
        .select("id,operation,status,amount_minor,response_summary")
        .eq("payment_id", payment.id).in("status", ["processing", "unknown", "under_review"]).limit(50);
      if (pendingOperationsError) throw new Error("Could not load pending provider operations.");
      for (const operation of pendingOperations ?? []) {
        const baseline = operation.response_summary && typeof operation.response_summary === "object"
          ? operation.response_summary as Record<string, unknown> : {};
        const baselineReleased = Number(baseline.baseline_released_minor ?? 0);
        const baselineRefunded = Number(baseline.baseline_refunded_minor ?? 0);
        const target = Number(operation.amount_minor ?? 0);
        const releaseDone = ["release", "partial_release"].includes(operation.operation) &&
          Number.isSafeInteger(released) && released >= baselineReleased + target;
        const refundDone = operation.operation === "refund" &&
          Number.isSafeInteger(refunded) && refunded >= baselineRefunded + target;
        const completed = !hold && (releaseDone || refundDone);
        const { error: pendingOperationUpdateError } = await db.from("marketplace_provider_operations").update({
          status: hold ? "under_review" : completed ? "succeeded" : operation.status === "under_review" ? "unknown" : operation.status,
          response_summary: { ...baseline, reconciled_released_minor: released, reconciled_refunded_minor: refunded, provider_status: status },
          ...(completed ? { completed_at: new Date().toISOString() } : {}),
          updated_at: new Date().toISOString(),
        }).eq("id", operation.id);
        if (pendingOperationUpdateError) throw new Error("Could not persist reconciled provider operation.");
      }
      if (fullyRefunded) {
        const { error: refundRequestUpdateError } = await db.from("marketplace_refund_requests").update({
          status: "refunded", provider_reference: event.provider_transaction_id,
          provider_response: { provider_status: status, refunded_minor: refunded },
          completed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        }).eq("payment_id", payment.id).in("status", ["approved_for_provider_refund", "provider_pending"]);
        if (refundRequestUpdateError) throw new Error("Could not persist the provider-confirmed refund request.");
      }
      if (order) {
        await syncOrderProviderStatus(db, payment.order_id);
        await syncDeliveryFeePaidAt(db, order as unknown as Record<string, unknown>);
      }
      const { error: processedError } = await db.from("marketplace_provider_webhook_events").update({
        processing_status: "processed", processed_at: new Date().toISOString(),
        error_code: hold ? "compliance_hold" : null, last_error: null, next_attempt_at: null,
      }).eq("id", event.id);
      if (processedError) throw new Error("Could not mark provider event processed.");
      stats.inboxProcessed++;
    } catch {
      const exhausted = attempt >= 12;
      const delaySeconds = Math.min(6 * 60 * 60, 60 * (2 ** Math.min(attempt - 1, 8)));
      const nextAttempt = new Date(Date.now() + delaySeconds * 1000).toISOString();
      const { error: retryUpdateError } = await db.from("marketplace_provider_webhook_events").update({
        processing_status: exhausted ? "dead_letter" : "received",
        dead_lettered_at: exhausted ? new Date().toISOString() : null,
        next_attempt_at: exhausted ? null : nextAttempt,
        last_error: "Provider event processing failed; reconciliation retry scheduled.",
        error_code: exhausted ? "retry_exhausted" : "processing_failed",
      }).eq("id", event.id);
      if (retryUpdateError) stats.failures.push("A failed event could not be rescheduled; stale-claim recovery will retry it.");
      if (exhausted && !retryUpdateError) await alertOperators(db, event.id, "retry_exhausted");
      stats.inboxFailed++;
      stats.failures.push(exhausted ? "A provider event was moved to the dead-letter queue." : "A provider event remains queued for retry.");
    }
  }

  // Scheduled backstop for payments whose webhook was delayed or lost.
  const reconciliationCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: stalePayments, error: stalePaymentsError } = await db.from("payments")
    .select("id,order_id,provider_transaction_id,amount,currency,updated_at,provider_metadata")
    .eq("provider_name", "escrowpay").eq("provider_environment", providerEnvironment)
    .in("status", ["processing", "funding_review"]).not("provider_transaction_id", "is", null)
    .lt("updated_at", reconciliationCutoff).order("updated_at", { ascending: true }).limit(50);
  if (stalePaymentsError) stats.failures.push("Stuck-payment reconciliation query failed.");
  for (const payment of stalePayments ?? []) {
    stats.stuckPaymentsChecked++;
    try {
      const response = await providerFetch(base + "/transactions/" + encodeURIComponent(payment.provider_transaction_id), { headers: headers(key) });
      const tx = unwrap(await response.json().catch(() => ({})));
      if (!response.ok) throw new Error("provider lookup failed");
      const status = String(tx.status ?? "").toLowerCase();
      const funded = Number(tx.funded_minor ?? 0);
      const released = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refunded = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const held = Number(tx.escrow_held_minor ?? tx.available_minor ?? funded - released - refunded);
      const expected = Math.round(Number(payment.amount) * 100);
      const actual = Number(tx.amount_minor ?? 0);
      const metadata = tx.metadata && typeof tx.metadata === "object" ? tx.metadata as Record<string, unknown> : {};
      const savedMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
        ? payment.provider_metadata as Record<string, unknown> : {};
      const reference = String(metadata.tes_order_id ?? "");
      const multiPayeeMismatch = typeof savedMetadata.payee_role === "string" && (
        String(metadata.tes_payee_role ?? "") !== savedMetadata.payee_role
        || String(metadata.tes_payer_role ?? "") !== String(savedMetadata.payer_role ?? "")
        || String(metadata.tes_fee_payer ?? "") !== "payer"
        || String(metadata.tes_payer_party_id ?? "") !== String(savedMetadata.payer_party_id ?? "")
        || String(metadata.tes_payee_party_id ?? "") !== String(savedMetadata.payee_party_id ?? "")
        || String(metadata.tes_payout_account_id ?? "") !== String(savedMetadata.payout_account_id ?? "")
        || String(tx.external_reference ?? "") !== `${payment.order_id}:${String(savedMetadata.payee_role)}:${String(savedMetadata.payer_role ?? "")}`
      );
      const hold = ["under_review","compliance_hold","administrative_hold","on_hold","held"].includes(status) ||
        tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      if (![funded,released,refunded,held].every(Number.isSafeInteger) || funded < 0 || released < 0 || refunded < 0 || held < 0 ||
          released + refunded + held !== funded || !Number.isSafeInteger(actual) || actual !== expected ||
          String(tx.currency ?? "NGN").toUpperCase() !== String(payment.currency).toUpperCase() ||
          reference !== payment.order_id || multiPayeeMismatch) {
        await db.from("reconciliation_runs").insert({
          currency: payment.currency, severity: "critical", held_minor: Number.isSafeInteger(held) ? held : 0,
          provider_minor: Number.isSafeInteger(funded) ? funded : 0,
          drift_minor: Number.isSafeInteger(actual) ? expected - actual : expected,
          snapshot: { payment_id: payment.id, order_id: payment.order_id, provider_transaction_id: payment.provider_transaction_id, provider_status: status },
          findings: ["Stuck payment does not match provider payee identity, amount, currency, reference or balance invariants."],
        });
        stats.failures.push("A stuck payment has a provider mismatch and requires operator review.");
        continue;
      }
      const fundingFeeDeducted = Number(tx.funding_fee_deducted_minor ?? savedMetadata.funding_fee_deducted_minor ?? 0);
      const fundingFeeValid = Number.isSafeInteger(fundingFeeDeducted) && fundingFeeDeducted >= 0;
      const fullyRefunded = funded > 0 && refunded === funded && released === 0;
      const fullySettled = funded > 0 && released + refunded === funded;
      const fundingMismatch = (status === "funded" || fullyRefunded || fullySettled) && (!fundingFeeValid || fundingFeeDeducted !== 0 || funded + fundingFeeDeducted !== expected || (typeof savedMetadata.payee_role === "string" && metadata.tes_fee_payer !== "payer"));
      const fullyFundedAndHeld = status === "funded" && !fundingMismatch && !hold && released === 0 && refunded === 0;
      const { error: paymentUpdateError } = await db.from("payments").update({
        provider_last_status: status, provider_funded_amount: funded / 100,
        provider_released_amount: released / 100, provider_refunded_amount: refunded / 100,
        provider_funded_at: funded > 0 ? (tx.funded_at ?? new Date().toISOString()) : null,
        provider_released_at: released > 0 ? (tx.released_at ?? new Date().toISOString()) : null,
        provider_refunded_at: refunded > 0 ? (tx.refunded_at ?? new Date().toISOString()) : null,
        provider_settlement_status: hold || fundingMismatch ? "pending" : fullySettled ? "settled" : "pending",
        refund_status: fullyRefunded ? "succeeded" : refunded > 0 ? "processing" : "not_requested",
        provider_metadata: { ...savedMetadata, fee_payer: metadata.tes_fee_payer === "payer" ? "payer" : null, last_reconciled_at: new Date().toISOString(), compliance_hold: hold, provider_compliance_hold: hold, funding_fee_deducted_minor: fundingFeeValid ? fundingFeeDeducted : null, held_minor: held },
        ...(hold || fundingMismatch ? { status: "funding_review" } : fullyRefunded ? { status: "refunded" } : fullySettled ? { status: "settled", settled_at: new Date().toISOString() } :
          fullyFundedAndHeld ? { status: "funded" } : funded > 0 ? { status: "processing" } : {}),
      }).eq("id", payment.id);
      if (paymentUpdateError) throw new Error("payment reconciliation update failed");
      const { data: reconciledOrder } = await db.from("orders").select("*").eq("id", payment.order_id).maybeSingle();
      await syncOrderProviderStatus(db, payment.order_id);
      if (reconciledOrder) await syncDeliveryFeePaidAt(db, reconciledOrder as unknown as Record<string, unknown>);
      await db.from("reconciliation_runs").insert({
        currency: payment.currency, severity: hold ? "warning" : "ok", held_minor: held, provider_minor: funded,
        drift_minor: 0,
        snapshot: { payment_id: payment.id, order_id: payment.order_id, provider_transaction_id: payment.provider_transaction_id, provider_status: status, released_minor: released, refunded_minor: refunded },
        findings: hold ? ["Provider compliance or administrative hold is active; no funds operation is permitted."] : [],
      });
      stats.stuckPaymentsReconciled++;
    } catch {
      stats.failures.push("A stuck payment could not be reconciled; it remains queued for the next scheduled pass.");
    }
  }

  // Reconcile sourcing payee transactions independently from marketplace order payments.
  const { data: staleSourcingPayments, error: staleSourcingError } = await db.from("sourcing_provider_payments")
    .select("request_id").not("provider_transaction_id", "is", null)
    .lt("updated_at", reconciliationCutoff).order("updated_at", { ascending: true }).limit(100);
  if (staleSourcingError) stats.failures.push("Sourcing provider reconciliation query failed.");
  const staleSourcingRequests = [...new Set((staleSourcingPayments ?? []).map((row: Record<string, unknown>) => String(row.request_id)))];
  stats.sourcingPaymentsChecked = staleSourcingPayments?.length ?? 0;
  for (const requestId of staleSourcingRequests) {
    try {
      await callSourcingEscrow(url, service, { action: "reconcile_request", requestId });
      stats.sourcingPaymentsReconciled++;
    } catch {
      stats.failures.push("A sourcing provider payment remains pending reconciliation.");
    }
  }

  // Resolve stale operation journals from provider-confirmed cumulative balances. Unknown outcomes stay locked.
  const { data: staleOperations, error: staleOperationsError } = await db.from("marketplace_provider_operations")
    .select("id,order_id,payment_id,operation,idempotency_key,status,amount_minor,response_summary")
    .eq("provider_name", "escrowpay").in("status", ["processing","unknown","under_review"])
    .lt("updated_at", reconciliationCutoff).order("updated_at", { ascending: true }).limit(50);
  if (staleOperationsError) stats.failures.push("Stuck-operation reconciliation query failed.");
  for (const operation of staleOperations ?? []) {
    stats.stuckOperationsChecked++;
    try {
      const { data: payment, error: paymentError } = await db.from("payments")
        .select("id,order_id,payer_id,payee_id,amount,currency,provider_metadata,provider_transaction_id")
        .eq("id", operation.payment_id).maybeSingle();
      if (paymentError || !payment?.provider_transaction_id || payment.order_id !== operation.order_id) {
        throw new Error("payment mapping unavailable or mismatched");
      }
      const response = await providerFetch(base + "/transactions/" + encodeURIComponent(payment.provider_transaction_id), { headers: headers(key) });
      const tx = unwrap(await response.json().catch(() => ({})));
      if (!response.ok) throw new Error("provider lookup failed");
      const status = String(tx.status ?? "").toLowerCase();
      const funded = Number(tx.funded_minor ?? 0);
      const released = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refunded = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const held = Number(tx.escrow_held_minor ?? tx.available_minor ?? funded - released - refunded);
      const expected = Math.round(Number(payment.amount) * 100);
      const actual = Number(tx.amount_minor ?? 0);
      const txMetadata = tx.metadata && typeof tx.metadata === "object" ? tx.metadata as Record<string, unknown> : {};
      const savedMetadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
        ? payment.provider_metadata as Record<string, unknown> : {};
      const reference = String(txMetadata.tes_order_id ?? String(tx.external_reference ?? "").split(":")[0]);
      const multiPayeeMismatch = typeof savedMetadata.payee_role === "string" && (
        String(txMetadata.tes_payee_role ?? "") !== savedMetadata.payee_role
        || String(txMetadata.tes_payer_role ?? "") !== String(savedMetadata.payer_role ?? "")
        || String(txMetadata.tes_payer_party_id ?? "") !== String(savedMetadata.payer_party_id ?? "")
        || String(txMetadata.tes_payee_party_id ?? "") !== String(savedMetadata.payee_party_id ?? "")
        || String(txMetadata.tes_payout_account_id ?? "") !== String(savedMetadata.payout_account_id ?? "")
        || String(tx.external_reference ?? "") !== `${payment.order_id}:${String(savedMetadata.payee_role)}:${String(savedMetadata.payer_role ?? "")}`
      );
      if (![funded,released,refunded,held].every(Number.isSafeInteger) || funded < 0 || released < 0 || refunded < 0 || held < 0
          || released + refunded + held !== funded || !Number.isSafeInteger(actual) || actual !== expected
          || String(tx.currency ?? "NGN").toUpperCase() !== String(payment.currency).toUpperCase()
          || reference !== payment.order_id || multiPayeeMismatch) {
        throw new Error("provider transaction identity, amount, currency or balance mismatch");
      }
      const baseline = operation.response_summary && typeof operation.response_summary === "object" ? operation.response_summary : {};
      const baselineReleased = Number(baseline.baseline_released_minor ?? 0);
      const baselineRefunded = Number(baseline.baseline_refunded_minor ?? 0);
      const amount = Number(operation.amount_minor ?? 0);
      if (![baselineReleased, baselineRefunded, amount].every(Number.isSafeInteger) || baselineReleased < 0 || baselineRefunded < 0 || amount <= 0) {
        throw new Error("operation baseline or amount is invalid");
      }
      const hold = ["under_review","compliance_hold","administrative_hold","on_hold","held"].includes(status) ||
        tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      const completed = !hold && (["release","partial_release"].includes(operation.operation)
        ? released >= baselineReleased + amount
        : operation.operation === "refund" && refunded >= baselineRefunded + amount);
      const fullyRefunded = funded > 0 && refunded === funded && released === 0;
      const fullySettled = funded > 0 && released + refunded === funded;
      const fullyFundedAndHeld = status === "funded" && !hold && funded === expected && released === 0 && refunded === 0;
      const { error: paymentUpdateError } = await db.from("payments").update({
        provider_last_status: status, provider_funded_amount: funded / 100,
        provider_released_amount: released / 100, provider_refunded_amount: refunded / 100,
        provider_funded_at: funded > 0 ? (tx.funded_at ?? new Date().toISOString()) : null,
        provider_released_at: released > 0 ? (tx.released_at ?? new Date().toISOString()) : null,
        provider_refunded_at: refunded > 0 ? (tx.refunded_at ?? new Date().toISOString()) : null,
        provider_settlement_status: hold ? "pending" : fullySettled ? "settled" : "pending",
        refund_status: fullyRefunded ? "succeeded" : refunded > 0 ? "processing" : "not_requested",
        provider_metadata: { ...savedMetadata, last_reconciled_at: new Date().toISOString(), compliance_hold: hold, provider_compliance_hold: hold, held_minor: held },
        ...(hold ? { status: "funding_review" } : fullyRefunded ? { status: "refunded" } : fullySettled ? { status: "settled", settled_at: new Date().toISOString() } :
          fullyFundedAndHeld ? { status: "funded" } : funded > 0 ? { status: "processing" } : {}),
      }).eq("id", payment.id);
      if (paymentUpdateError) throw new Error("payment state update failed");
      const { data: reconciledOrder } = await db.from("orders").select("*").eq("id", payment.order_id).maybeSingle();
      await syncOrderProviderStatus(db, payment.order_id);
      if (reconciledOrder) await syncDeliveryFeePaidAt(db, reconciledOrder as unknown as Record<string, unknown>);
      const nextStatus = completed ? "succeeded" : hold ? "under_review" : "unknown";
      const { error: operationUpdateError } = await db.from("marketplace_provider_operations").update({
        status: nextStatus,
        response_summary: { ...baseline, reconciled_released_minor: released, reconciled_refunded_minor: refunded, provider_status: status, reconciliation_checked_at: new Date().toISOString() },
        ...(completed ? { completed_at: new Date().toISOString() } : {}),
        updated_at: new Date().toISOString(),
      }).eq("id", operation.id);
      if (operationUpdateError) throw new Error("operation update failed");
      // Unlock only after a verified, non-held provider outcome AND durable journal persistence.
      if (completed) {
        const { error: unlockError } = await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: operation.order_id, p_lock_id: operation.idempotency_key });
        if (unlockError) throw new Error("operation lock release failed");
      }
      if (completed) stats.stuckOperationsReconciled++;
      else stats.failures.push(hold ? "A stuck provider operation remains under compliance hold." : "A stuck provider operation remains unknown and locked pending operator review.");
    } catch {
      stats.failures.push("A stuck provider operation could not be reconciled; it remains locked.");
    }
  }

  const serviceHeaders = { Authorization: "Bearer " + service, apikey: service, "Content-Type": "application/json" };
  const { data: refunds } = await db.from("marketplace_refund_requests").select("id,order_id,payment_id")
    .eq("status", "approved_for_provider_refund").order("requested_at", { ascending: true }).limit(25);
  for (const refund of refunds ?? []) {
    if (Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true" || Deno.env.get("ESCROWPAY_AUTOMATIC_REFUNDS_ENABLED") !== "true") {
      stats.refundsLocked++;
      continue;
    }
    const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
      method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "system_refund", orderId: refund.order_id, paymentId: refund.payment_id }),
    });
    if (response.ok) stats.refundsAttempted++;
    else stats.failures.push("An approved refund remains pending provider review.");
  }

  const now = new Date().toISOString();
  const { data: due } = await db.from("orders").select("id").eq("status", "DELIVERED_PENDING_REVIEW")
    .not("receipt_confirmed_at", "is", null).lte("inspection_ends_at", now).limit(100);
  for (const order of due ?? []) {
    const { data: payments } = await db.from("payments").select("id,status,provider_settlement_status")
      .eq("order_id", order.id).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace");
    if (!payments?.length) continue; // Never fall back to retired internal-wallet settlement.
    if (Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true" || Deno.env.get("ESCROWPAY_AUTOMATIC_RELEASE_ENABLED") !== "true") {
      stats.releasesLocked++;
      continue;
    }
    let orderReleaseFailed = false;
    for (const payment of payments) {
      if (payment.status === "settled" || payment.provider_settlement_status === "settled") continue;
      const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
        method: "POST", headers: serviceHeaders,
        body: JSON.stringify({ action: "system_release", orderId: order.id, paymentId: payment.id }),
      });
      if (!response.ok) orderReleaseFailed = true;
    }
    if (orderReleaseFailed) stats.failures.push("A due payee release remains pending reconciliation.");
    else stats.dueReleases++;
  }
  return json({ ok: true, environment: "test", ...stats });
});
