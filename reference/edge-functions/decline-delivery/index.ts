import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { advanceToNextCandidate } from "../_shared/dispatchEngine.ts";

/** Ranked dispatch: declining doesn't just free up the job, it actively advances the offer to
 *  whoever's next in the ranked list — same engine the expiry scheduler uses, so a decline and
 *  a timeout are handled identically from the dispatch system's point of view. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const agentId = await getCallerId(req);
    const { orderId } = await req.json();
    if (!orderId) throw new HttpError(400, "orderId is required.");

    const db = serviceClient();
    const { data: match } = await db.from("delivery_matches").select("*").eq("order_id", orderId).eq("agent_id", agentId).single();
    if (!match) throw new HttpError(404, "No delivery offer found for you on this order.");
    if (match.status !== "offered") throw new HttpError(409, `This offer is already ${match.status}.`);

    await db.from("delivery_matches").update({ status: "declined", responded_at: new Date().toISOString() }).eq("order_id", orderId).eq("agent_id", agentId);

    const { data: agentProfile } = await db.from("agent_profiles").select("total_declined").eq("user_id", agentId).single();
    await db.from("agent_profiles").update({ total_declined: (agentProfile?.total_declined ?? 0) + 1 }).eq("user_id", agentId);
    await db.from("audit_log").insert({ actor_user_id: agentId, action: "DELIVERY_DECLINED", entity_type: "order", entity_id: orderId });

    const nextAgentId = await advanceToNextCandidate(db, orderId);
    if (!nextAgentId) {
      // Ranked list exhausted — a real operational gap, not something to silently absorb.
      const { data: order } = await db.from("orders").select("seller_id, item_summary").eq("id", orderId).single();
      if (order) await db.from("notifications").insert({ user_id: order.seller_id, event_type: "delivery_exception", title: "No transporters available", body: `${order.item_summary}: every matched agent declined or didn't respond. You may need to widen availability or try again later.`, related_order_id: orderId });
      await db.from("audit_log").insert({ actor_user_id: agentId, action: "DISPATCH_EXHAUSTED", entity_type: "order", entity_id: orderId });
    }

    return jsonResponse({ ok: true, nextAgentOffered: Boolean(nextAgentId) });
  } catch (e) { return errorResponse(e); }
});
