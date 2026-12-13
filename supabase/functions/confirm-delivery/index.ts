import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { decideOnReceipt, isInspectionActive, evaluateRelease } from "../_shared/inspection.ts";
import { settleOrder } from "../_shared/settleOrder.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { receiptProblem, orderQuantity } from "../_shared/handover.ts";

/**
 * Buyer receipt confirmation — ONLY the buyer, ONLY from their own session (a delivery agent's token is a different
 * user and is rejected). Receipt != payment: it either settles now (no agreed inspection) or starts the 24h window.
 * Calling it again during an active window is an explicit "release early". A second call after settlement is a no-op 409.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const buyerId = await getCallerId(req);
    const { orderId, method = "in_app", otp, quantityConfirmed, condition, damagedFlag = false, note } = await req.json();
    if (!["otp", "in_app", "signature"].includes(method)) throw new HttpError(400, "Unknown confirmation method.");
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.buyer_id !== buyerId) throw new HttpError(403, "Only the buyer can confirm receipt.");
    if (order.status !== "DELIVERED_PENDING_REVIEW") throw new HttpError(409, order.status === "SETTLED" ? "This order is already settled." : "This order isn't awaiting receipt confirmation.");
    if (order.agent_id) { // agent-delivered orders need the handover evidence the agent recorded
      const { data: ev } = await db.from("delivery_evidence").select("id").eq("order_id", orderId).maybeSingle();
      if (!ev) throw new HttpError(409, "The transporter has not recorded the handover yet.");
    }
    const active = isInspectionActive({ buyerAgreedAt: order.inspection_buyer_agreed_at, sellerAgreedAt: order.inspection_seller_agreed_at });
    const providerRelease = async (early: boolean) => {
      const base = Deno.env.get("SUPABASE_URL");
      const serviceKey = Deno.env.get("SUPABASE_ANON_KEY");
      const authorization = req.headers.get("Authorization");
      if (!base || !serviceKey || !authorization) throw new HttpError(503, "Provider release could not be requested. Your receipt is saved; please retry from the order.");
      const response = await fetch(`${base}/functions/v1/escrowpay-marketplace`, {
        method: "POST",
        headers: { Authorization: authorization, apikey: serviceKey, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "release", orderId, early }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new HttpError(response.status, typeof result.error === "string" ? result.error : "EscrowPay release could not be confirmed.");
      return result;
    };
    const now = new Date();

    if (!order.receipt_confirmed_at) {
      if (condition != null || quantityConfirmed != null) {
        const { data: items } = await db.from("order_items").select("quantity").eq("order_id", orderId);
        const ordered = orderQuantity({ quantity: (items ?? []).reduce((n: number, i: { quantity: number }) => n + Number(i.quantity), 0) || null, itemSummary: order.item_summary ?? "" });
        const rp = receiptProblem({ quantityReceived: quantityConfirmed ?? null, condition: condition ?? "unknown", note: String(note ?? "") }, ordered); if (rp) throw new HttpError(400, rp);
      }
      const { error } = await db.from("delivery_receipt_confirmations").insert({ order_id: orderId, buyer_id: buyerId, method, quantity_confirmed: quantityConfirmed ?? null, condition: condition ?? null, damaged_flag: damagedFlag || condition === "damaged", note: note ?? null });
      if (error) throw new HttpError(409, "Receipt was already confirmed for this order.");
      const decision = decideOnReceipt({ inspectionActive: active, receiptAt: now });
      await db.from("orders").update({ receipt_confirmed_at: now.toISOString(), receipt_method: method, inspection_ends_at: decision.action === "start_inspection" ? decision.endsAt.toISOString() : null }).eq("id", orderId);
      await db.from("audit_log").insert({ actor_user_id: buyerId, action: "BUYER_RECEIPT_CONFIRMED", entity_type: "order", entity_id: orderId, after_state: { method, inspection: active } });
      if (decision.action === "settle_now") {
        const { data: providerPayment } = await db.from("payments").select("id")
          .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace").maybeSingle();
        if (providerPayment) return jsonResponse({ ok: true, provider: await providerRelease(true) });
        const a = await settleOrder(orderId, "receipt_confirmed", buyerId);
        return jsonResponse({ ok: true, settled: true, sellerPayoutMinor: a.sellerMinor });
      }
      await db.from("scheduled_jobs").upsert({ job_type: "inspection_release", run_at: decision.endsAt.toISOString(), payload: { orderId }, idempotency_key: `inspection_release:${orderId}` }, { onConflict: "idempotency_key" });
      await recordOrderTransition({ orderId, actorUserId: buyerId, eventType: "INSPECTION_PERIOD_STARTED", fromStatus: order.status, toStatus: order.status,
        notify: [{ userId: order.seller_id, title: "Receipt confirmed", body: `${order.item_summary}: the inspection window ends at ${decision.endsAt.toUTCString()}. TES will reconcile EscrowPay and release only after the verified payout route is enabled.` }] });
      return jsonResponse({ ok: true, settled: false, inspectionEndsAt: decision.endsAt.toISOString() });
    }
    // receipt already confirmed + inspection running -> explicit early release by the buyer
    await db.from("orders").update({ inspection_released_early_at: now.toISOString() }).eq("id", orderId);
    const reason = evaluateRelease({ status: order.status, receiptConfirmedAt: new Date(order.receipt_confirmed_at), inspectionActive: active, inspectionEndsAt: order.inspection_ends_at ? new Date(order.inspection_ends_at) : null, buyerReleasedEarly: true, now });
    if (!reason) throw new HttpError(409, "Nothing to release yet.");
    const { data: providerPayment } = await db.from("payments").select("id")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace").maybeSingle();
    if (providerPayment) return jsonResponse({ ok: true, provider: await providerRelease(true) });
    const a = await settleOrder(orderId, reason, buyerId);
    return jsonResponse({ ok: true, settled: true, sellerPayoutMinor: a.sellerMinor });
  } catch (e) { return errorResponse(e); }
});
