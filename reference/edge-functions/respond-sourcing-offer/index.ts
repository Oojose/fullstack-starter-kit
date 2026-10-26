import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { transitionSourcing, offerNext } from "../_shared/sourcingEngine.ts";

/** Sourcer accepts or rejects. Reject needs a reason and returns the request to the matching pool (next ranked Sourcer). */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sourcerId = await getCallerId(req);
    const { requestId, decision, reason } = await req.json();
    if (!["accept", "reject"].includes(decision)) throw new HttpError(400, "decision must be accept or reject.");
    const db = serviceClient();
    const { data: r } = await db.from("sourcing_requests").select("*").eq("id", requestId).single();
    const { data: offer } = await db.from("sourcing_offers").select("*").eq("request_id", requestId).eq("sourcer_id", sourcerId).maybeSingle();
    if (!r || !offer) throw new HttpError(404, "This request is no longer available to you.");
    if (offer.status !== "offered" || r.status !== "SOURCER_OFFERED") throw new HttpError(409, "This offer is no longer open.");
    if (offer.expires_at && new Date(offer.expires_at) < new Date()) throw new HttpError(409, "This offer has expired.");
    const now = new Date().toISOString();
    if (decision === "accept") {
      await db.from("sourcing_offers").update({ status: "accepted", responded_at: now }).eq("id", offer.id);
      await db.from("sourcing_offers").update({ status: "cancelled" }).eq("request_id", requestId).in("status", ["queued", "offered"]).neq("id", offer.id);
      await transitionSourcing(db, r, "SOURCER_ACCEPTED", sourcerId, undefined, {}, { sourcer_id: sourcerId });
      await db.from("notifications").insert({ user_id: r.client_id, event_type: "order_status_change", title: "Your Sourcer accepted the request", body: `${r.product_type}: you can now talk to your Sourcer in TES.` });
      return jsonResponse({ ok: true, status: r.status });
    }
    if (!reason?.trim()) throw new HttpError(400, "Tell us why you are rejecting this request.");
    await db.from("sourcing_offers").update({ status: "rejected", responded_at: now, reject_reason: reason }).eq("id", offer.id);
    await transitionSourcing(db, r, "MATCHING", sourcerId, reason);
    const more = await offerNext(db, r);
    if (more) await transitionSourcing(db, r, "SOURCER_OFFERED", null);
    else {
      await transitionSourcing(db, r, "REJECTED", null, "Every eligible Sourcer declined.");
      await db.rpc("ledger_post_transfer", { p_from: `user_reserved:${r.client_id}`, p_to: `user_available:${r.client_id}`, p_amount: r.reserved_minor, p_currency: r.currency, p_type: "reservation_release", p_key: `release:${r.id}`, p_sourcing: r.id });
      await db.from("notifications").insert({ user_id: r.client_id, event_type: "order_status_change", title: "No Sourcer available", body: `${r.product_type}: your reserved funds were released.` });
    }
    return jsonResponse({ ok: true, status: r.status });
  } catch (e) { return errorResponse(e); }
});
