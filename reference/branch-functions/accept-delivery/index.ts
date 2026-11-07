import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/** docs/JOURNEYS.md Stage 4, ranked dispatch version: the currently-offered (top-ranked, still
 *  live) agent accepts. Expires everyone else in the ranked list — both the handful already
 *  'offered'-in-the-past-and-somehow-still-open (shouldn't normally happen with sequential
 *  dispatch, but defensive) and everyone still 'queued' behind them, since the job is taken. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const agentId = await getCallerId(req);
    const { orderId } = await req.json();
    if (!orderId) throw new HttpError(400, "orderId is required.");

    const db = serviceClient();
    const { data: match } = await db.from("delivery_matches").select("*").eq("order_id", orderId).eq("agent_id", agentId).single();
    if (!match) throw new HttpError(404, "No delivery offer found for you on this order.");
    if (match.status !== "offered") throw new HttpError(409, match.status === "queued" ? "It's not your turn yet — you'll be offered this if the current agent doesn't take it." : `This offer is already ${match.status}.`);

    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status !== "FUNDED") throw new HttpError(409, `This order is ${order.status} — the delivery offer has expired.`);

    const now = new Date().toISOString();
    await db.from("delivery_matches").update({ status: "accepted", responded_at: now }).eq("order_id", orderId).eq("agent_id", agentId);
    // Expire everyone else still in the ranked list — offered (defensive) or queued.
    await db.from("delivery_matches").update({ status: "expired", responded_at: now }).eq("order_id", orderId).in("status", ["offered", "queued"]).neq("agent_id", agentId);

    const { data: agentProfile } = await db.from("agent_profiles").select("total_accepted").eq("user_id", agentId).single();
    await db.from("agent_profiles").update({ total_accepted: (agentProfile?.total_accepted ?? 0) + 1 }).eq("user_id", agentId);

    await db.from("orders").update({ status: "IN_FULFILLMENT", agent_id: agentId, accepted_at: now }).eq("id", orderId);
    await db.from("agent_checkins").insert({ order_id: orderId, agent_id: agentId, status: "assigned" });
    await db.from("order_events").insert({ order_id: orderId, actor_user_id: agentId, event_type: "AGENT_ASSIGNED", from_status: "FUNDED", to_status: "IN_FULFILLMENT" });
    await db.from("audit_log").insert({ actor_user_id: agentId, action: "DELIVERY_ACCEPTED", entity_type: "order", entity_id: orderId });

    await db.from("notifications").insert([
      { user_id: order.buyer_id, event_type: "order_status_change", title: "Agent assigned", body: `${order.item_summary}: a transporter has picked up this job.`, related_order_id: orderId },
      { user_id: order.seller_id, event_type: "order_status_change", title: "Agent assigned", body: `${order.item_summary}: ready for the transporter to collect.`, related_order_id: orderId },
    ]);

    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
