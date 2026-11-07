import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { messageProblem, RATE_LIMITS } from "../_shared/collaboration.ts";

/** A message between the client and the Sourcer on one request. Only those two can send; closed requests are read-only; bursts are limited. */
Deno.serve(idempotent("send-sourcing-message", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const uid = await getCallerId(req);
    const { requestId, body } = await req.json();
    const db = serviceClient();
    const { data: r } = await db.from("sourcing_requests").select("id, client_id, sourcer_id, status, product_type").eq("id", requestId).single();
    if (!r || (r.client_id !== uid && r.sourcer_id !== uid)) throw new HttpError(404, "Request not found.");
    const problem = messageProblem(body, r.status); if (problem) throw new HttpError(409, problem);
    await enforceRateLimit(db, uid, "sourcing_message", RATE_LIMITS.message, "sending messages");
    const { data: m, error } = await db.from("sourcing_messages").insert({ request_id: r.id, sender_id: uid, body: String(body).trim() }).select("id, created_at").single();
    if (error) throw new HttpError(500, "Could not send the message.");
    await db.from("notifications").insert({ user_id: uid === r.client_id ? r.sourcer_id : r.client_id, event_type: "new_message", title: `Message about ${r.product_type}`, body: String(body).trim().slice(0, 140) });
    return jsonResponse({ ok: true, id: m.id, createdAt: m.created_at });
  } catch (e) { return errorResponse(e); }
}));
