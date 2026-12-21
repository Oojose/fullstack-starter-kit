import { getCallerId, HttpError, serviceClient } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { aggregateProviderOrderState } from "../_shared/escrowpayMultiPayee.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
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
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!authorization || !url || !anon || !service) {
    return json({ error: "Server configuration is unavailable" }, 503);
  }
  const db = serviceClient();

  try {
    await requireMfa(req, db, adminId, "always");
    const { orderId, sellerPercent, note } = await req.json();
    if (typeof orderId !== "string" || ![0,100].includes(sellerPercent) || typeof note !== "string" || !note.trim()) return json({ error: "A valid order, full-refund or full-release outcome, and written note are required" }, 400);
    const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", adminId).maybeSingle();
    if (!admin?.is_platform_admin) return json({ error: "Only platform administrators can resolve disputes" }, 403);

    const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.status !== "DISPUTED") return json({ error: "There is no open dispute for this order" }, 409);
    const { data: payments, error: paymentsError } = await db.from("payments")
      .select("id,payment_model,provider_name,provider_metadata,status,provider_last_status,provider_settlement_status,refund_status,provider_released_amount,provider_refunded_amount")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace")
      .order("created_at", { ascending: true });
    if (paymentsError || !payments?.length) return json({ error: "EscrowPay payee payments are not recorded. This case requires manual support review." }, 409);
    const payeeRole = (payment: (typeof payments)[number]) => {
      const metadata = payment.provider_metadata && typeof payment.provider_metadata === "object"
        ? payment.provider_metadata as Record<string, unknown> : {};
      return typeof metadata.payee_role === "string" ? metadata.payee_role : "seller";
    };
    const deliveryCompleted = Boolean(order.delivered_at || order.receipt_confirmed_at);
    const shouldRefundPayment = (payment: (typeof payments)[number]) => {
      const role = payeeRole(payment);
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

    if (sellerPercent === 0) {
      for (const payment of payments) {
        if (!shouldRefundPayment(payment) || payment.status === "refunded" || payment.refund_status === "succeeded") continue;
        const { data: existing } = await db.from("marketplace_refund_requests").select("id")
          .eq("order_id", orderId).eq("payment_id", payment.id).in("status", ["approved_for_provider_refund", "provider_pending", "refunded"])
          .limit(1).maybeSingle();
        if (!existing) {
          const { error } = await db.from("marketplace_refund_requests").insert({
            order_id: orderId, payment_id: payment.id, requested_by: order.buyer_id,
            reason: note.trim().slice(0,2000), evidence: [], status: "approved_for_provider_refund",
            reviewed_by: adminId, review_note: note.trim().slice(0,2000),
            requested_at: new Date().toISOString(), updated_at: new Date().toISOString(),
          });
          if (error) return json({ error: "Could not record the approved refund decision for every payee payment" }, 409);
        }
      }
      await db.from("orders").update({ marketplace_resolution_status: "approved_for_provider_refund" }).eq("id", orderId).eq("status", "DISPUTED");
    } else {
      await db.from("orders").update({ marketplace_resolution_status: "closed_no_refund" }).eq("id", orderId).eq("status", "DISPUTED");
    }

    const providerResults: Array<{ paymentId: string; action: string; status: number; result: unknown }> = [];
    for (const payment of payments) {
      if (payment.status === "settled" || payment.status === "refunded" ||
          payment.provider_settlement_status === "settled" || payment.refund_status === "succeeded") continue;
      const action = shouldRefundPayment(payment) ? "refund" : "admin_release";
      const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
        method: "POST", headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
        body: JSON.stringify({ action, orderId, paymentId: payment.id }),
      });
      const result = await response.json().catch(() => ({}));
      providerResults.push({ paymentId: payment.id, action, status: response.status, result });
    }

    const { data: reconciledPayments } = await db.from("payments")
      .select("status,provider_last_status,provider_settlement_status,refund_status")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace");
    const providerState = aggregateProviderOrderState((reconciledPayments ?? []).map((payment) => ({
      status: payment.status, providerLastStatus: payment.provider_last_status,
      providerSettlementStatus: payment.provider_settlement_status, refundStatus: payment.refund_status,
    })));
    const terminal = providerState === "settled" || providerState === "refunded" || providerState === "mixed_terminal";
    if (terminal) {
      const finalStatus = sellerPercent === 0 ? "REFUNDED" : "SETTLED";
      await db.from("orders").update({
        status: finalStatus,
        ...(sellerPercent === 0 ? { marketplace_resolution_status: "provider_refunded" } : { marketplace_resolution_status: "closed_no_refund" }),
        ...(sellerPercent === 100 ? { settled_at: new Date().toISOString(), settlement_reason: "dispute_resolved" } : {}),
      }).eq("id", orderId).eq("status", "DISPUTED");
    }

    await db.from("audit_log").insert({
      actor_user_id: adminId, action: "ESCROWPAY_DISPUTE_RESOLUTION_REQUESTED",
      entity_type: "order", entity_id: orderId,
      after_state: { sellerPercent, note: note.trim().slice(0,2000), providerState, providerResults },
    });
    if (!terminal) return json({
      ok: false, decisionRecorded: true, providerOperationPending: true,
      code: "provider_operation_pending", providerState, providerResults,
      error: "One or more payee operations remain pending provider confirmation. Reconcile before taking further action.",
    }, 202);
    return json({ ok: true, finalStatus: sellerPercent === 0 ? "REFUNDED" : "SETTLED", providerState, providerResults });
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message, code: error.code }, error.status);
    }
    return json({ error: "Dispute resolution could not be completed" }, 500);
  }
});
