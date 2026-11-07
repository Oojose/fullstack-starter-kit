import { serviceClient, jsonResponse, errorResponse, HttpError, timingSafeEqual } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";

/** Same idempotent shape as the WhatsApp ingester. Telegram verifies via a secret path token
 *  (X-Telegram-Bot-Api-Secret-Token) rather than a body signature. */
function verifyTelegramSecret(req: Request): boolean {
  const expected = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
  if (!expected) return false;
  return timingSafeEqual(expected, req.headers.get("x-telegram-bot-api-secret-token") ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    if (!verifyTelegramSecret(req)) { await reportSecurityEvent("webhook_signature_failed", { source: "ingest-telegram-webhook", reason: "invalid secret" }); throw new HttpError(401, "Invalid webhook secret."); }
    const update = await req.json();
    const message = update.message;
    if (!message) return jsonResponse({ ok: true, note: "No message in update — ignored." });

    const providerEventId = String(update.update_id);
    const db = serviceClient();

    const { data: existing } = await db.from("webhook_events").select("id").eq("provider", "telegram").eq("provider_event_id", providerEventId).maybeSingle();
    if (existing) return jsonResponse({ ok: true, deduped: true });

    const { data: webhookEvent } = await db.from("webhook_events").insert({
      provider: "telegram", provider_event_id: providerEventId, event_type: "message", payload: update,
    }).select().single();

    const chatId = String(message.chat.id);
    const { data: connection } = await db.from("channel_connections").select("user_id")
      .eq("channel", "telegram").eq("external_chat_id", chatId).eq("status", "connected").maybeSingle();

    if (!connection) {
      await db.from("webhook_events").update({ processing_status: "failed", error_message: "No connected user for this chat.", processed_at: new Date().toISOString() }).eq("id", webhookEvent.id);
      return jsonResponse({ ok: true, note: "Unmatched sender — logged for manual review." });
    }

    const { data: conversation } = await db.from("conversations")
      .select("id").or(`buyer_id.eq.${connection.user_id},seller_id.eq.${connection.user_id},agent_id.eq.${connection.user_id}`)
      .order("last_message_at", { ascending: false }).limit(1).maybeSingle();

    if (conversation) {
      await db.from("messages").insert({
        conversation_id: conversation.id, sender_user_id: connection.user_id, direction: "inbound",
        channel: "telegram", body: message.text ?? "[unsupported message type]", provider_message_id: providerEventId,
      });
    }

    await db.from("webhook_events").update({ processing_status: "processed", processed_at: new Date().toISOString() }).eq("id", webhookEvent.id);
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
