import { serviceClient, jsonResponse, errorResponse, requireCronSecret } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { evaluateRelease, isInspectionActive } from "../_shared/inspection.ts";
import { settleOrder } from "../_shared/settleOrder.ts";
import { createEscrowPayClient, unwrapData } from "../_shared/escrowpayClient.ts";

/** Cron (~every 5 min). Does not depend on any browser being open. Releases ONLY orders whose buyer confirmed receipt,
 *  whose agreed inspection window has ended, with no dispute. Re-running is safe: execute_settlement allows one settlement per order. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    requireCronSecret(req, "This job");
    const db = serviceClient(); const now = new Date();
    // Reconcile the signature-verified webhook inbox against the provider's current transaction state.
    // Webhook bodies are never treated as proof of funding or payout.
    const escrowKey = Deno.env.get("ESCROWPAY_API_KEY") ?? Deno.env.get("ESCROWPAY_SECRET_KEY") ?? "";
    if (escrowKey.startsWith("ep_test_sk_")) {
      const ep = createEscrowPayClient(escrowKey);
      const { data: inbox } = await db.from("marketplace_provider_webhook_events").select("id,provider_transaction_id,event_type")
        .eq("provider_name", "escrowpay").eq("processing_status", "received")
        .not("provider_transaction_id", "is", null).order("received_at", { ascending: true }).limit(50);
      for (const event of inbox ?? []) {
        try {
          const tx = unwrapData(await ep.transaction(event.provider_transaction_id));
          const status = String(tx.status ?? "").toLowerCase();
          const { data: payment } = await db.from("payments").select("id,order_id,amount,currency")
            .eq("provider_name", "escrowpay").eq("provider_transaction_id", event.provider_transaction_id).maybeSingle();
          if (!payment) continue; // Payment row may be saved just after webhook delivery; retry next sweep.
          const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,status,marketplace_resolution_status")
            .eq("id", payment.order_id).maybeSingle();
          const txMetadata = tx.metadata && typeof tx.metadata === "object" ? tx.metadata as Record<string, unknown> : {};
          const expectedReference = String(tx.external_reference ?? txMetadata.tes_order_id ?? "");
          const amountMinor = Math.round(Number(payment.amount) * 100);
          const providerAmountMinor = Number(tx.amount_minor ?? 0);
          if (!order || (expectedReference && expectedReference !== payment.order_id) ||
              (Number.isSafeInteger(providerAmountMinor) && providerAmountMinor > 0 && providerAmountMinor !== amountMinor) ||
              String(tx.currency ?? "NGN").toUpperCase() !== String(payment.currency).toUpperCase()) {
            await db.from("marketplace_provider_webhook_events").update({ processing_status: "failed", error_code: "transaction_mismatch", processed_at: new Date().toISOString() }).eq("id", event.id);
            continue;
          }
          const funded = Number(tx.funded_minor ?? 0);
          const released = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
          const refunded = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
          const held = Number(tx.escrow_held_minor ?? tx.available_minor ?? (funded - released - refunded));
          const complianceHold = ["under_review","compliance_hold","administrative_hold","on_hold","held"].includes(status) ||
            tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
          const allReleased = Number.isSafeInteger(funded) && funded > 0 && Number.isSafeInteger(released) && released >= funded - refunded;
          const allRefunded = Number.isSafeInteger(funded) && funded > 0 && Number.isSafeInteger(refunded) && refunded >= funded - released;
          const paymentPatch: Record<string, unknown> = {
            provider_last_status: status,
            provider_funded_amount: Number.isSafeInteger(funded) ? funded / 100 : null,
            provider_released_amount: Number.isSafeInteger(released) ? released / 100 : null,
            provider_refunded_amount: Number.isSafeInteger(refunded) ? refunded / 100 : null,
            provider_funded_at: funded > 0 ? (tx.funded_at ?? new Date().toISOString()) : null,
            provider_released_at: allReleased ? (tx.released_at ?? new Date().toISOString()) : null,
            provider_refunded_at: allRefunded ? (tx.refunded_at ?? new Date().toISOString()) : null,
            provider_settlement_status: complianceHold ? "pending" : allReleased ? "settled" : ["failed","cancelled","expired"].includes(status) ? "failed" : "pending",
            refund_status: allRefunded ? "succeeded" : refunded > 0 ? "processing" : "not_requested",
            provider_metadata: { last_reconciled_at: new Date().toISOString(), compliance_hold: complianceHold, held_minor: Number.isSafeInteger(held) ? held : null },
            ...(allReleased ? { status: "settled", settled_at: new Date().toISOString() } : allRefunded ? { status: "refunded" } : funded > 0 ? { status: "processing" } : {}),
          };
          await db.from("payments").update(paymentPatch).eq("id", payment.id);
          const { data: pendingOperations } = await db.from("marketplace_provider_operations")
            .select("id,operation,amount_minor,response_summary")
            .eq("payment_id", payment.id).in("status", ["processing","unknown","under_review"]).limit(50);
          for (const operation of pendingOperations ?? []) {
            const baseline = operation.response_summary && typeof operation.response_summary === "object"
              ? operation.response_summary as Record<string, unknown> : {};
            const baselineReleased = Number(baseline.baseline_released_minor ?? 0);
            const baselineRefunded = Number(baseline.baseline_refunded_minor ?? 0);
            const target = Number(operation.amount_minor ?? 0);
            const releaseDone = ["release","partial_release"].includes(operation.operation) &&
              Number.isSafeInteger(released) && released >= baselineReleased + target;
            const refundDone = operation.operation === "refund" &&
              Number.isSafeInteger(refunded) && refunded >= baselineRefunded + target;
            const completed = releaseDone || refundDone;
            await db.from("marketplace_provider_operations").update({
              status: complianceHold && !completed ? "under_review" : completed ? "succeeded" : operation.status === "under_review" ? "unknown" : operation.status,
              response_summary: { ...baseline, reconciled_released_minor: released, reconciled_refunded_minor: refunded, provider_status: status },
              ...(completed ? { completed_at: new Date().toISOString() } : {}),
              updated_at: new Date().toISOString(),
            }).eq("id", operation.id);
          }
          if (!complianceHold && status === "funded") {
            await db.from("orders").update({ status: "FUNDED" }).eq("id", order.id).in("status", ["SUBMITTED","APPROVED","ACCEPTED"]);
          }
          if (allReleased) {
            await db.from("orders").update({ status: "SETTLED", settled_at: new Date().toISOString(), settlement_reason: "provider_reconciled_release" }).eq("id", order.id).neq("status", "REFUNDED");
          } else if (allRefunded) {
            await db.from("orders").update({ status: "REFUNDED", marketplace_resolution_status: "provider_refunded" }).eq("id", order.id);
          }
          await db.from("marketplace_provider_webhook_events").update({
            processing_status: "processed", processed_at: new Date().toISOString(),
            error_code: complianceHold ? "compliance_hold" : null,
          }).eq("id", event.id);
        } catch {
          // Keep the event received so the next cron run retries a transient provider/API failure.
        }
      }
    }
    // Execute only refunds that a platform administrator has explicitly approved and recorded.
    // The service-role route independently checks the approved request, held balance and original-payer source.
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const baseUrl = Deno.env.get("SUPABASE_URL");
    if (serviceKey && baseUrl && escrowKey.startsWith("ep_test_sk_")) {
      const { data: approvedRefunds } = await db.from("marketplace_refund_requests")
        .select("id,order_id").eq("status", "approved_for_provider_refund")
        .order("requested_at", { ascending: true }).limit(25);
      for (const refund of approvedRefunds ?? []) {
        try {
          const { data: order } = await db.from("orders").select("status,marketplace_resolution_status").eq("id", refund.order_id).maybeSingle();
          if (!order || !["DISPUTED","CANCELLED"].includes(order.status) || order.marketplace_resolution_status !== "approved_for_provider_refund") continue;
          const response = await fetch(`${baseUrl}/functions/v1/escrowpay-marketplace`, {
            method: "POST",
            headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "system_refund", orderId: refund.order_id }),
          });
          if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            console.error("approved EscrowPay refund requires review", refund.id, String(result.error ?? response.status));
          }
        } catch {
          console.error("approved EscrowPay refund outcome unknown; provider reconciliation required", refund.id);
        }
      }
    }
    const { data: due } = await db.from("orders").select("*").eq("status", "DELIVERED_PENDING_REVIEW").not("receipt_confirmed_at", "is", null).lte("inspection_ends_at", now.toISOString()).limit(100);
    const dueIds = (due ?? []).map((o: { id: string }) => o.id);
    const { data: providerPayments } = dueIds.length
      ? await db.from("payments").select("order_id").in("order_id", dueIds).in("payment_model", ["escrowpay_marketplace", "paystack_marketplace_split"])
      : { data: [] };
    const providerOrderIds = new Set((providerPayments ?? []).map((p: { order_id: string }) => p.order_id));
    let released = 0; const failures: string[] = [];
    for (const o of due ?? []) {
      // Provider-held escrow is released only through EscrowPay after the provider confirms the
      // transaction is funded, no hold exists, receipt was confirmed, and the inspection window ended.
      if (providerOrderIds.has(o.id)) {
        const base = Deno.env.get("SUPABASE_URL");
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
        if (!base || !serviceKey) { failures.push(`${o.id}: platform credentials unavailable`); continue; }
        try {
          const response = await fetch(`${base}/functions/v1/escrowpay-marketplace`, {
            method: "POST",
            headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "system_release", orderId: o.id }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) failures.push(`${o.id}: ${String(result.error ?? "provider release not confirmed")}`);
          else released++;
        } catch {
          failures.push(`${o.id}: provider release outcome unknown; reconciliation required`);
        }
        continue;
      }
      const reason = evaluateRelease({ status: o.status, receiptConfirmedAt: new Date(o.receipt_confirmed_at), inspectionActive: isInspectionActive({ buyerAgreedAt: o.inspection_buyer_agreed_at, sellerAgreedAt: o.inspection_seller_agreed_at }), inspectionEndsAt: new Date(o.inspection_ends_at), buyerReleasedEarly: false, now });
      if (reason !== "window_expired") continue;
      try { await settleOrder(o.id, reason, null); await db.from("scheduled_jobs").update({ status: "done" }).eq("idempotency_key", `inspection_release:${o.id}`); released++; }
      catch (e) { failures.push(`${o.id}: ${(e as Error).message}`); }
    }
    return jsonResponse({ ok: true, released, failures });
  } catch (e) { return errorResponse(e); }
});
