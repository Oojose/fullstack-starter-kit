import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

const VALID_STATUSES = ["assigned", "heading_to_seller", "at_seller", "picked_up", "heading_to_buyer", "at_buyer", "delivered", "issue"];

/**
 * Only the agent assigned to THIS order can post a checkin for it — enforced here (not just
 * RLS) so the error message is specific rather than a generic RLS denial. Notifies both buyer
 * and seller, since "seller can monitor agent movement" (and the buyer cares too) is the point.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const agentId = await getCallerId(req);
    const { orderId, status, note, latitude, longitude } = await req.json();
    if (!orderId || !VALID_STATUSES.includes(status)) throw new HttpError(400, "orderId and a valid status are required.");

    const db = serviceClient();
    const { data: order } = await db.from("orders").select("id, agent_id, buyer_id, seller_id, item_summary, deal_id").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.agent_id !== agentId) throw new HttpError(403, "You're not the agent assigned to this order.");

    const { data: checkin, error } = await db.from("agent_checkins").insert({
      order_id: orderId, deal_id: order.deal_id, agent_id: agentId, status, note: note ?? null,
      latitude: latitude ?? null, longitude: longitude ?? null,
    }).select().single();
    if (error) throw new HttpError(500, "Could not record the checkin.");

    const label = status.replaceAll("_", " ");
    await db.from("notifications").insert([
      { user_id: order.buyer_id, event_type: "agent_checkin", title: "Agent update", body: `${order.item_summary}: ${label}`, related_order_id: orderId },
      { user_id: order.seller_id, event_type: "agent_checkin", title: "Agent update", body: `${order.item_summary}: ${label}`, related_order_id: orderId },
    ]);
    await db.from("audit_log").insert({ actor_user_id: agentId, action: "AGENT_CHECKIN", entity_type: "order", entity_id: orderId, after_state: { status } });

    return jsonResponse({ checkin });
  } catch (e) { return errorResponse(e); }
});
