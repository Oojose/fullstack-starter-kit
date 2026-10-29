import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { assertTransition } from "../_shared/orderStateMachine.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";

/** Seller self-delivery only. When a delivery agent is assigned the AGENT records the handover instead (record-delivery-handover).
 *  Either way this only means "delivered, awaiting buyer receipt" — never payment. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const actorId = await getCallerId(req);
    const { orderId } = await req.json();
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== actorId) throw new HttpError(403, "You don't have permission to update this order.");
    if (order.agent_id) throw new HttpError(409, "A transporter is assigned — they record the handover with the buyer's code.");
    assertTransition(order.status, "DELIVERED_PENDING_REVIEW");
    await db.from("delivery_evidence").insert({ order_id: orderId, recorded_by: actorId, kind: "seller_self_delivery" });
    await db.from("orders").update({ status: "DELIVERED_PENDING_REVIEW", delivered_at: new Date().toISOString() }).eq("id", orderId);
    await recordOrderTransition({ orderId, actorUserId: actorId, eventType: "ORDER_DELIVERED", fromStatus: order.status, toStatus: "DELIVERED_PENDING_REVIEW",
      notify: [{ userId: order.buyer_id, title: "Confirm you received your goods", body: `${order.item_summary}: confirm receipt in TES. Nothing is paid out until you do.` }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
