import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { assertTransition } from "../_shared/orderStateMachine.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { canRaiseDispute, isInspectionActive } from "../_shared/inspection.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const buyerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), buyerId, "open_dispute", { limit: 10, windowMs: 3600000 }, "opening disputes");   // abuse / cost control
    const { orderId, reason, category, requestedOutcome, evidence } = await req.json();
    const CATEGORIES = ["not_delivered","not_as_described","damaged_or_short","quality","payment","price_or_fee","transporter_conduct","communication","suspected_fraud","other"];
    const cat = CATEGORIES.includes(category) ? category : "other";
    if (!reason || !reason.trim()) throw new HttpError(400, "Tell us what went wrong to open a dispute.");
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.buyer_id !== buyerId) throw new HttpError(403, "You don't have permission to dispute this order.");
    assertTransition(order.status, "DISPUTED");
    // Same predicate the scheduler uses: a dispute and a release can never both succeed.
    if (order.status === "DELIVERED_PENDING_REVIEW" && !canRaiseDispute({
      status: order.status, receiptConfirmedAt: order.receipt_confirmed_at ? new Date(order.receipt_confirmed_at) : null,
      inspectionActive: isInspectionActive({ buyerAgreedAt: order.inspection_buyer_agreed_at, sellerAgreedAt: order.inspection_seller_agreed_at }),
      inspectionEndsAt: order.inspection_ends_at ? new Date(order.inspection_ends_at) : null, now: new Date() })) {
      throw new HttpError(409, "The inspection window has closed, so this order can no longer be disputed.");
    }
    // The formal case first: if it can't be recorded, the order is not frozen with nobody looking at it.
    const { error: caseErr } = await db.rpc("_dispute_create", { p_user: buyerId, p_subject_type: "order", p_subject_id: orderId, p_category: cat, p_description: String(reason).trim(), p_requested: requestedOutcome ? String(requestedOutcome) : "Resolution of the problem described",
      p_amount: Math.round(Number(order.total) * 100), p_currency: order.currency, p_urgency: "normal", p_concern: cat === "suspected_fraud", p_evidence: Array.isArray(evidence) ? evidence : [], p_hold: false });
    if (caseErr) throw new HttpError(409, caseErr.message.includes("already an open dispute") ? "There is already an open dispute on this order." : "The dispute could not be recorded. Nothing was changed.");
    await db.from("orders").update({ status: "DISPUTED" }).eq("id", orderId);
    await db.from("scheduled_jobs").update({ status: "done" }).eq("idempotency_key", `inspection_release:${orderId}`);
    await recordOrderTransition({ orderId, actorUserId: buyerId, eventType: "DISPUTE_OPENED", fromStatus: order.status, toStatus: "DISPUTED",
      notify: [{ userId: order.seller_id, title: "Dispute opened", body: `${order.item_summary}: ${reason}. TES has recorded the dispute for review. A dispute blocks TES release actions while EscrowPay-held funds remain subject to provider status checks.` }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
