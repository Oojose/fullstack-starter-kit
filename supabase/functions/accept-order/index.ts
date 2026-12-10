import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/**
 * The seller accepts the order's TERMS. This must NOT skip the deposit: the order stays SUBMITTED, the buyer is
 * told to deposit, and only after deposit + confirm-deposit does it become FUNDED. (Previously this jumped straight to
 * IN_FULFILLMENT, so goods could ship with nothing in escrow.)
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sellerId = await getCallerId(req);
    const { orderId, acceptedMarketplaceTerms } = await req.json();
    if (!orderId) throw new HttpError(400, "orderId is required.");
    if (acceptedMarketplaceTerms !== true) throw new HttpError(400, "Seller marketplace terms must be accepted before accepting this order.");

    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== sellerId) throw new HttpError(403, "You don't have permission to accept this order.");
    if (order.status !== "SUBMITTED") throw new HttpError(409, "This request has already been actioned.");
    if (order.terms_accepted_at) throw new HttpError(409, "You've already accepted this order — waiting for the buyer's deposit.");

    const now = new Date().toISOString();
    await db.from("orders").update({ terms_accepted_at: now, accepted_at: now, seller_purchase_terms_version: "TES-MARKETPLACE-2026-12-v1", seller_purchase_terms_accepted_at: now }).eq("id", orderId);
    await db.from("order_events").insert({ order_id: orderId, actor_user_id: sellerId, event_type: "ORDER_TERMS_ACCEPTED", from_status: "SUBMITTED", to_status: "SUBMITTED" });
    await db.from("audit_log").insert({ actor_user_id: sellerId, action: "ORDER_TERMS_ACCEPTED", entity_type: "order", entity_id: orderId });
    await db.from("notifications").insert({ user_id: order.buyer_id, event_type: "order_status_change", title: "Order accepted — payment arrangement pending", body: `${order.item_summary} was accepted. Complete payment through Paystack so the seller can prepare dispatch.`, related_order_id: orderId });

    const { data: updated } = await db.from("order_summaries").select("*").eq("id", orderId).single();
    return jsonResponse({ order: updated });
  } catch (e) { return errorResponse(e); }
});
