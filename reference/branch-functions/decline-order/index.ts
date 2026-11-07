import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";

/** Decline requires a reason — §"Command Model" and the blueprint's explicit rule. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sellerId = await getCallerId(req);
    const { orderId, reason } = await req.json();
    if (!orderId) throw new HttpError(400, "orderId is required.");
    if (!reason || !reason.trim()) throw new HttpError(400, "A reason is required to decline an order.");

    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== sellerId) throw new HttpError(403, "You don't have permission to decline this order.");
    if (order.status !== "SUBMITTED" || order.terms_accepted_at) throw new HttpError(409, "This order has already been actioned.");

    await db.from("orders").update({ status: "REJECTED" }).eq("id", orderId);
    await recordOrderTransition({
      orderId, actorUserId: sellerId, eventType: "ORDER_REJECTED", fromStatus: "SUBMITTED", toStatus: "REJECTED",
      notify: [{ userId: order.buyer_id, title: "Order declined", body: `${order.item_summary} was declined: ${reason}` }],
    });

    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
