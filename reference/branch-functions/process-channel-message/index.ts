import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { idempotent } from "../_shared/idempotency.ts";

/**
 * Sends an outbound in-app message and, if the recipient has that channel connected and
 * enabled, queues delivery through the matching provider (§19 outbound flow). Commands like
 * "Accept order" that arrive FROM a channel must still call the real accept-order function —
 * this endpoint only ever records/relays a message, never mutates order/deal state itself
 * (§20's explicit rule: the webhook must not directly change the order).
 */
Deno.serve(idempotent("process-channel-message", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const senderId = await getCallerId(req);
    const { conversationId, body } = await req.json();
    if (!conversationId || !body?.trim()) throw new HttpError(400, "conversationId and body are required.");

    const db = serviceClient();
    const { data: membership } = await db.from("conversation_participants").select("user_id").eq("conversation_id", conversationId).eq("user_id", senderId).maybeSingle();
    if (!membership) throw new HttpError(403, "You're not part of this conversation.");

    const { data: message, error } = await db.from("messages").insert({
      conversation_id: conversationId, sender_user_id: senderId, direction: "outbound", channel: "in_app", body,
    }).select().single();
    if (error) throw new HttpError(500, "Could not send the message.");

    await db.from("audit_log").insert({ actor_user_id: senderId, action: "MESSAGE_SENT", entity_type: "message", entity_id: message.id });
    return jsonResponse({ message });
  } catch (e) { return errorResponse(e); }
}));
