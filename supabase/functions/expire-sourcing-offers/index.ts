import { serviceClient, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing, offerNext } from "../_shared/sourcingEngine.ts";

/**
 * Scheduled job (every minute — see supabase/README.md). A Sourcer who doesn't answer within the offer timeout loses the offer;
 * it passes to the next ranked Sourcer, exactly as if they had declined. If nobody is left the request is rejected and the
 * client's reserved funds are released. Safe to run twice: only `offered` rows past their deadline are touched, and the release is idempotent.
 * Call with the service-role key (or your cron secret); end users cannot invoke it.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!key || req.headers.get("Authorization") !== `Bearer ${key}`) throw new HttpError(401, "This job can only be run by the scheduler.");
    const db = serviceClient();
    const now = new Date().toISOString();
    const { data: late } = await db.from("sourcing_offers").select("id, request_id, sourcer_id").eq("status", "offered").lt("expires_at", now);
    let advanced = 0, exhausted = 0, skipped = 0;
    for (const o of late ?? []) {
      const { data: r } = await db.from("sourcing_requests").select("*").eq("id", o.request_id).single();
      if (!r || r.status !== "SOURCER_OFFERED") { skipped++; continue; }
      await db.from("sourcing_offers").update({ status: "expired", responded_at: now }).eq("id", o.id).eq("status", "offered");
      await db.from("notifications").insert({ user_id: o.sourcer_id, event_type: "new_lead", title: "A request was passed on", body: `${r.product_type}: you didn't respond in time, so it went to the next Sourcer.` });
      await db.from("audit_log").insert({ action: "SOURCING_OFFER_EXPIRED", entity_type: "sourcing_request", entity_id: r.id, after_state: { summary: `Offer to a Sourcer timed out on ${r.product_type}` } });
      await transitionSourcing(db, r, "MATCHING", null, "Sourcer did not respond in time.");
      if (await offerNext(db, r)) { await transitionSourcing(db, r, "SOURCER_OFFERED", null); advanced++; continue; }
      exhausted++;
      await transitionSourcing(db, r, "REJECTED", null, "No Sourcer responded in time.");
      await db.rpc("ledger_post_transfer", { p_from: `user_reserved:${r.client_id}`, p_to: `user_available:${r.client_id}`, p_amount: r.reserved_minor, p_currency: r.currency, p_type: "reservation_release", p_key: `release:${r.id}`, p_sourcing: r.id });
      await db.from("notifications").insert({ user_id: r.client_id, event_type: "order_status_change", title: "No Sourcer available", body: `${r.product_type}: no Sourcer responded in time, so your reserved funds were released.` });
    }
    return jsonResponse({ ok: true, advanced, exhausted, skipped });
  } catch (e) { return errorResponse(e); }
});
