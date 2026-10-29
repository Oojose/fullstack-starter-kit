import { serviceClient, jsonResponse, errorResponse, HttpError, requireServiceRole } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/**
 * Internal fan-out: one canonical notification -> a delivery row per channel the user has
 * BOTH (a) enabled in preferences AND (b) actually connected. §23: never fake delivery — if a
 * channel isn't connected, no delivery row claims "sent" for it. Called from other Edge
 * Functions with the service role, not directly by the browser.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    requireServiceRole(req, "Sending a notification");   // internal only: otherwise anyone with the public anon key could notify any user
    const { userId, eventType, title, body, relatedOrderId, relatedDealId, relatedConversationId } = await req.json();
    if (!userId || !eventType || !title || !body) throw new HttpError(400, "userId, eventType, title and body are required.");

    const db = serviceClient();
    const { data: notification, error } = await db.from("notifications").insert({
      user_id: userId, event_type: eventType, title, body,
      related_order_id: relatedOrderId ?? null, related_deal_id: relatedDealId ?? null, related_conversation_id: relatedConversationId ?? null,
    }).select().single();
    if (error) throw new HttpError(500, "Could not create the notification.");

    // Channel deliveries (WhatsApp / Telegram) are queued by the notifications_queue_deliveries trigger (migration 0035) and sent by
    // deliver-notifications — for EVERY notification, not just ones created here. Nothing here claims a channel delivered.
    const { data: rows } = await db.from("notification_deliveries").select("channel, status").eq("notification_id", notification.id);
    const deliveries = [{ channel: "in_app", status: "delivered" }, ...(rows ?? [])];
    return jsonResponse({ notification, deliveries });
  } catch (e) { return errorResponse(e); }
});
