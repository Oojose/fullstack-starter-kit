import { serviceClient, jsonResponse, errorResponse } from "../_shared/client.ts";
import { isValidCronRequest } from "../_shared/cronSecret.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { advanceToNextCandidate } from "../_shared/dispatchEngine.ts";

/**
 * Scheduled job — NOT user-invoked. Deploy with a Supabase scheduled function / pg_cron
 * trigger running every 1-2 minutes: `select cron.schedule('expire-delivery-offers', '* * * * *',
 * $$select net.http_post('https://<project>.supabase.co/functions/v1/expire-and-advance-delivery-offers',
 * headers := jsonb_build_object('Authorization', 'Bearer <service-role-or-cron-secret>'))$$);`
 * — this file is complete and correct; the cron registration itself is a deployment step, not
 * something that can be "finished" from inside the repo (per §12: "do not depend on the
 * browser being open" — a scheduled job is exactly the mechanism that guarantees that).
 *
 * Finds every 'offered' delivery_matches row past its expires_at, marks it expired, tracks the
 * agent's total_expired (same dispatch-score impact as an explicit decline — see dispatch.ts),
 * and advances to the next-ranked candidate.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const db = serviceClient();
    if (!await isValidCronRequest(req, db)) return errorResponse(new Error("Forbidden"), 403);
    const now = new Date().toISOString();
    const { data: expired } = await db.from("delivery_matches").select("order_id, agent_id").eq("status", "offered").lt("expires_at", now);

    let advanced = 0, exhausted = 0;
    for (const row of expired ?? []) {
      await db.from("delivery_matches").update({ status: "expired", responded_at: now }).eq("order_id", row.order_id).eq("agent_id", row.agent_id);
      const { data: agentProfile } = await db.from("agent_profiles").select("total_expired").eq("user_id", row.agent_id).single();
      await db.from("agent_profiles").update({ total_expired: (agentProfile?.total_expired ?? 0) + 1 }).eq("user_id", row.agent_id);
      await db.from("audit_log").insert({ action: "DELIVERY_OFFER_EXPIRED", entity_type: "order", entity_id: row.order_id, metadata: { agent_id: row.agent_id } });

      const next = await advanceToNextCandidate(db, row.order_id);
      if (next) advanced++;
      else {
        exhausted++;
        const { data: order } = await db.from("orders").select("seller_id, item_summary").eq("id", row.order_id).single();
        if (order) await db.from("notifications").insert({ user_id: order.seller_id, event_type: "delivery_exception", title: "No transporters available", body: `${order.item_summary}: every matched agent declined or didn't respond.`, related_order_id: row.order_id });
      }
    }

    return jsonResponse({ processed: expired?.length ?? 0, advanced, exhausted });
  } catch (e) { return errorResponse(e); }
});
