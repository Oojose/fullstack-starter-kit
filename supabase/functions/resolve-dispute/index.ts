import { getCallerId, HttpError, serviceClient } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { aggregateProviderOrderState } from "../_shared/escrowpayMultiPayee.ts";
import { getEscrowPayEnvironment } from "../_shared/escrowpayEnvironment.ts";

const providerEnvironment = getEscrowPayEnvironment(Deno.env.get("ESCROWPAY_ENV"));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS_HEADERS },
  });

const allowedPayeeRoles = new Set(["seller", "deal_agent", "platform", "delivery_agent"]);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let adminId: string;
  try {
    adminId = await getCallerId(req);
  } catch {
    return json({ error: "Not authenticated" }, 401);
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!authorization || !url || !anon || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return json({ error: "Server configuration is unavailable" }, 503);
  }
  const db = serviceClient();

  try {
    await requireMfa(req, db, adminId, "always");
    const body = await req.json().catch(() => ({}));
    const orderId = typeof body.orderId === "string" ? body.orderId : "";
    const sellerPercent = body.sellerPercent;
    const submittedNote = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
    if (!orderId || (sellerPercent !== 0 && sellerPercent !== 100) || submittedNote.length < 5) {
      return json({ error: "Choose a full buyer refund or full seller-side release and provide a resolution note of at least five characters." }, 400);
    }

    const { data: admin, error: adminError } = await db.from("profiles").select("is_platform_admin").eq("id", adminId).maybeSingle();
    if (adminError) throw new HttpError(500, "Could not verify the administrator identity.");
    if (!admin?.is_platform_admin) return json({ error: "Only platform administrators can resolve disputes" }, 403);

    const { data: order, error: orderError } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
    if (orderError) throw new HttpError(500, "Could not load the disputed order.");
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.status !== "DISPUTED") return json({ error: "There is no open dispute for this order" }, 409);

    const { data: payments, error: paymentsError } = await db.from("payments")
      .select("id,payment_model,provider_name,provider_environment,provider_transaction_id,provider_metadata,status,provider_last_status,provider_settlement_status,refund_status,provider_released_amount,provider_refunded_amount")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace")
      .order("created_at", { ascending: true });
    if (paymentsError) throw new HttpError(500, "Could not load the EscrowPay payee transactions.");
    if (!payments?.length) return json({ error: "EscrowPay payee payments are not recorded. This case requires manual support review." }, 409);

    const roleOf = (payment: (typeof payments)[number]) => {
      const role = record(payment.provider_metadata).payee_role;
      if (typeof role !== "string" || !allowedPayeeRoles.has(role)) {
        throw new HttpError(409, "A payee transaction is missing a recognized payee role. Legacy or malformed payments require manual reconciliation.");
      }
      return role;
    };
    for (const payment of payments) {
      const metadata = record(payment.provider_metadata);
      if (!payment.provider_transaction_id || payment.provider_environment !== providerEnvironment
          || typeof metadata.payer_party_id !== "string" || !metadata.payer_party_id
          || typeof metadata.payee_party_id !== "string" || !metadata.payee_party_id
          || typeof metadata.payout_account_id !== "string" || !metadata.payout_account_id) {
        throw new HttpError(409, "A payee transaction is missing its verified configured-environment transaction or payout identity. No provider action was started.");
      }
      roleOf(payment);
    }

    const deliveryCompleted = Boolean(order.delivered_at || order.receipt_confirmed_at);
    const shouldRefundPayment = (payment: (typeof payments)[number]) => {
      const role = roleOf(payment);
      return sellerPercent === 0
        ? role !== "delivery_agent" || !deliveryCompleted
        : role === "delivery_agent" && !deliveryCompleted;
    };
    const irreversibleReleaseConflict = payments.some((payment) =>
      shouldRefundPayment(payment) && (
        payment.status === "settled" || payment.provider_settlement_status === "settled"
        || Number(payment.provider_released_amount ?? 0) > 0
        || ["released", "partially_released"].includes(String(payment.provider_last_status ?? "").toLowerCase())
      )
    );
    const priorRefundConflict = payments.some((payment) =>
      !shouldRefundPayment(payment) && (
        payment.status === "refunded" || payment.refund_status === "succeeded"
        || Number(payment.provider_refunded_amount ?? 0) > 0
        || ["refunded", "partially_refunded"].includes(String(payment.provider_last_status ?? "").toLowerCase())
      )
    );
    if (irreversibleReleaseConflict || priorRefundConflict) {
      return json({ error: "A payee payment has already crossed an irreversible release or refund boundary. The dispute requires manual provider reconciliation; no additional funds operation was attempted." }, 409);
    }

    const decisionStatus = sellerPercent === 0 ? "approved_for_provider_refund" : "closed_no_refund";
    let decisionNote = submittedNote;
    const savedPercent = order.marketplace_resolution_seller_percent == null
      ? null : Number(order.marketplace_resolution_seller_percent);
    if (savedPercent !== null) {
      if (savedPercent !== sellerPercent || order.marketplace_resolution_status !== decisionStatus) {
        return json({ error: "A different dispute decision is already recorded. The saved decision is immutable." }, 409);
      }
      decisionNote = String(order.marketplace_resolution_note ?? "");
      if (decisionNote.length < 5) throw new HttpError(409, "The saved dispute decision note is missing. Manual review is required.");
    } else {
      const existingResolution = String(order.marketplace_resolution_status ?? "open");
      if (!["", "open", "pending", "not_applicable"].includes(existingResolution)) {
        return json({ error: "A legacy dispute resolution exists without an immutable decision snapshot. Manual review is required." }, 409);
      }
      const { data: saved, error: saveError } = await db.from("orders").update({
        marketplace_resolution_status: decisionStatus,
        marketplace_resolution_seller_percent: sellerPercent,
        marketplace_resolution_note: submittedNote,
        marketplace_resolution_decided_by: adminId,
        marketplace_resolution_decided_at: new Date().toISOString(),
      }).eq("id", orderId).eq("status", "DISPUTED").is("marketplace_resolution_seller_percent", null).select("id").maybeSingle();
      if (saveError) throw new HttpError(500, "The immutable dispute decision could not be recorded.");
      if (!saved) {
        const { data: current, error: currentError } = await db.from("orders")
          .select("marketplace_resolution_status,marketplace_resolution_seller_percent,marketplace_resolution_note")
          .eq("id", orderId).maybeSingle();
        if (currentError || !current || Number(current.marketplace_resolution_seller_percent) !== sellerPercent
            || current.marketplace_resolution_status !== decisionStatus) {
          return json({ error: "Another administrator recorded a different dispute decision. No provider action was started." }, 409);
        }
        decisionNote = String(current.marketplace_resolution_note ?? "");
      }
    }

    // A durable decision audit must exist before any provider operation can begin.
    const { data: decisionAudit, error: auditLookupError } = await db.from("audit_log").select("id")
      .eq("action", "ESCROWPAY_DISPUTE_DECISION_RECORDED").eq("entity_type", "order").eq("entity_id", orderId)
      .limit(1).maybeSingle();
    if (auditLookupError) throw new HttpError(500, "Could not verify the dispute decision audit record.");
    if (!decisionAudit) {
      const { error: auditError } = await db.from("audit_log").insert({
        actor_user_id: adminId,
        action: "ESCROWPAY_DISPUTE_DECISION_RECORDED",
        entity_type: "order",
        entity_id: orderId,
        before_state: { status: order.status, marketplace_resolution_status: order.marketplace_resolution_status },
        after_state: { sellerPercent, note: decisionNote, marketplace_resolution_status: decisionStatus },
      });
      if (auditError) throw new HttpError(500, "The dispute decision audit record could not be saved. No provider operation was started.");
    }

    // Ensure every required refund has an approved, retryable request record.
    for (const payment of payments) {
      if (!shouldRefundPayment(payment)) continue;
      const { data: existing, error: refundLookupError } = await db.from("marketplace_refund_requests")
        .select("id,status").eq("order_id", orderId).eq("payment_id", payment.id)
        .order("requested_at", { ascending: false }).limit(1).maybeSingle();
      if (refundLookupError) throw new HttpError(500, "Could not check the approved payee refund request.");
      if (!existing) {
        const { error } = await db.from("marketplace_refund_requests").insert({
          order_id: orderId, payment_id: payment.id, requested_by: order.buyer_id ?? adminId,
          reason: decisionNote, evidence: [], status: "approved_for_provider_refund",
          reviewed_by: adminId, review_note: decisionNote,
          requested_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        });
        if (error) throw new HttpError(500, "Could not record the approved refund decision for every payee payment.");
      } else if (!["approved_for_provider_refund", "provider_pending", "provider_failed", "refunded"].includes(String(existing.status))) {
        const { error } = await db.from("marketplace_refund_requests").update({
          status: "approved_for_provider_refund", reviewed_by: adminId,
          review_note: decisionNote, updated_at: new Date().toISOString(),
        }).eq("id", existing.id);
        if (error) throw new HttpError(500, "Could not approve the existing payee refund request.");
      }
    }

    const providerResults: Array<{ paymentId: string; action: string; status: number; result: unknown }> = [];
    let blocked = false;
    for (const payment of payments) {
      if (payment.status === "settled" || payment.status === "refunded"
          || payment.provider_settlement_status === "settled" || payment.refund_status === "succeeded") continue;
      const action = shouldRefundPayment(payment) ? "refund" : "admin_release";
      try {
        const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
          method: "POST",
          headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
          body: JSON.stringify({ action, orderId, paymentId: payment.id }),
        });
        const result = await response.json().catch(() => ({}));
        const safe = record(result);
        providerResults.push({ paymentId: payment.id, action, status: response.status, result: {
          code: typeof safe.code === "string" ? safe.code : undefined,
          message: typeof safe.error === "string" ? safe.error : undefined,
          status: typeof safe.status === "string" ? safe.status : undefined,
        } });
        if (response.status === 503) blocked = true;
      } catch {
        providerResults.push({ paymentId: payment.id, action, status: 503, result: { code: "provider_operation_unreachable" } });
        blocked = true;
      }

      // Reconcile the provider transaction even when the action response was
      // lost or an idempotent operation was already marked complete.
      try {
        const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
          method: "POST",
          headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reconcile", transactionId: payment.provider_transaction_id }),
        });
        const result = await response.json().catch(() => ({}));
        const safe = record(result);
        providerResults.push({ paymentId: payment.id, action: "reconcile", status: response.status, result: {
          code: typeof safe.code === "string" ? safe.code : undefined,
          message: typeof safe.error === "string" ? safe.error : undefined,
          status: typeof safe.status === "string" ? safe.status : undefined,
        } });
        if (response.status === 503) blocked = true;
      } catch {
        providerResults.push({ paymentId: payment.id, action: "reconcile", status: 503, result: { code: "provider_reconciliation_unreachable" } });
        blocked = true;
      }
    }

    const { data: reconciledPayments, error: reconciledError } = await db.from("payments")
      .select("status,provider_last_status,provider_settlement_status,refund_status")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace");
    if (reconciledError) throw new HttpError(500, "Provider operations ran, but TES could not reload the final payee states.");
    const providerState = aggregateProviderOrderState((reconciledPayments ?? []).map((payment) => ({
      status: payment.status, providerLastStatus: payment.provider_last_status,
      providerSettlementStatus: payment.provider_settlement_status, refundStatus: payment.refund_status,
    })));
    const terminal = providerState === "settled" || providerState === "refunded" || providerState === "mixed_terminal";
    const finalStatus = terminal ? (sellerPercent === 0 ? "REFUNDED" : "SETTLED") : null;

    const { error: progressAuditError } = await db.from("audit_log").insert({
      actor_user_id: adminId,
      action: "ESCROWPAY_DISPUTE_PROVIDER_SETTLEMENT_PROGRESS",
      entity_type: "order",
      entity_id: orderId,
      after_state: { sellerPercent, providerState, providerResults, blocked, finalStatus },
    });
    if (progressAuditError) {
      return json({
        ok: false, settled: false, pending: true, blocked, auditLogIncomplete: true,
        decisionRecorded: true, providerOperationPending: true, providerState, finalStatus, providerResults,
        error: "Provider state was checked, but the settlement progress audit could not be saved. Retry the same recorded decision.",
      }, 202);
    }

    if (terminal && finalStatus) {
      const { data: updatedOrder, error: updateError } = await db.from("orders").update({
        status: finalStatus,
        ...(sellerPercent === 0 ? { marketplace_resolution_status: "provider_refunded" } : { marketplace_resolution_status: "closed_no_refund" }),
        ...(sellerPercent === 100 ? { settled_at: new Date().toISOString(), settlement_reason: "dispute_resolved" } : {}),
      }).eq("id", orderId).eq("status", "DISPUTED").select("id").maybeSingle();
      if (updateError) throw new HttpError(500, "Provider settlement is complete, but the final order status could not be saved. Retry reconciliation.");
      if (!updatedOrder) {
        const { data: currentOrder, error: currentOrderError } = await db.from("orders").select("status").eq("id", orderId).maybeSingle();
        if (currentOrderError || !currentOrder || !["SETTLED", "REFUNDED", "CLOSED"].includes(String(currentOrder.status))) {
          throw new HttpError(500, "Provider settlement is complete, but the final order status needs manual reconciliation.");
        }
      }
    }

    const settled = terminal;
    const pending = !settled;
    const result = {
      ok: settled, settled, pending, blocked, auditLogIncomplete: false,
      decisionRecorded: true, providerOperationPending: pending,
      providerState, finalStatus, providerResults,
    };
    return json(result, settled ? 200 : 202);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message, code: error.code }, error.status);
    return json({ error: "Dispute resolution could not be completed" }, 500);
  }
});
