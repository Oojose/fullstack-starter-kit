import { serviceClient, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { verifyMetaSignature } from "../_shared/webhookSignature.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";

/**
 * Inbound WhatsApp messages. The request must carry a valid X-Hub-Signature-256 (HMAC-SHA256 of the raw body with the app secret).
 * webhook_events.provider_event_id is unique per provider, so a re-delivered webhook is caught at the database level
 * even if this handler's own check races.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  // Meta's webhook verification handshake (hub.challenge) — GET, not a message event.
  if (req.method === "GET") {
    const url = new URL(req.url);
    const challenge = url.searchParams.get("hub.challenge");
    const token = url.searchParams.get("hub.verify_token");
    if (token !== Deno.env.get("WHATSAPP_VERIFY_TOKEN")) return jsonResponse({ error: "Invalid verify token" }, 403);
    return new Response(challenge ?? "", { status: 200 });
  }

  try {
    const rawBody = await req.text();
    if (!(await verifyMetaSignature(Deno.env.get("WHATSAPP_APP_SECRET"), req.headers.get("x-hub-signature-256"), rawBody))) { await reportSecurityEvent("webhook_signature_failed", { source: "ingest-whatsapp-webhook", reason: "invalid signature" }); throw new HttpError(401, "Invalid webhook signature."); }
    const payload = JSON.parse(rawBody);

    const entry = payload.entry?.[0]?.changes?.[0]?.value;
    const message = entry?.messages?.[0];
    if (!message) return jsonResponse({ ok: true, note: "No message in payload — ignored." });

    const providerEventId = message.id as string;
    const db = serviceClient();

    const { data: existing } = await db.from("webhook_events").select("id").eq("provider", "whatsapp").eq("provider_event_id", providerEventId).maybeSingle();
    if (existing) return jsonResponse({ ok: true, deduped: true });

    const { data: webhookEvent } = await db.from("webhook_events").insert({
      provider: "whatsapp", provider_event_id: providerEventId, event_type: message.type ?? "message", payload,
    }).select().single();

    const fromPhone = message.from as string;
    const { data: connection } = await db.from("channel_connections").select("user_id, id")
      .eq("channel", "whatsapp").eq("phone_number", fromPhone).eq("status", "connected").maybeSingle();

    if (!connection) {
      // §18: don't silently drop an unmatched message — flag it for manual triage instead.
      await db.from("webhook_events").update({ processing_status: "failed", error_message: "No connected user for this phone number.", processed_at: new Date().toISOString() }).eq("id", webhookEvent.id);
      return jsonResponse({ ok: true, note: "Unmatched sender — logged for manual review." });
    }

    const { data: conversation } = await db.from("conversations")
      .select("id").eq("seller_id", connection.user_id).order("last_message_at", { ascending: false }).limit(1).maybeSingle();

    if (conversation) {
      await db.from("messages").insert({
        conversation_id: conversation.id, sender_user_id: connection.user_id, direction: "inbound",
        channel: "whatsapp", body: message.text?.body ?? "[unsupported message type]", provider_message_id: providerEventId,
      });
    }

    await db.from("webhook_events").update({ processing_status: "processed", processed_at: new Date().toISOString() }).eq("id", webhookEvent.id);
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
