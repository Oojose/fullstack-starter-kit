import { serviceClient, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { telegramConfig, whatsappConfig, sendTelegram, sendWhatsApp, retryDelayMs, MAX_ATTEMPTS } from "../_shared/channelProviders.ts";

/**
 * Scheduled worker (every minute; service-role key only — see supabase/README.md). Sends queued WhatsApp / Telegram deliveries.
 * A delivery is claimed by bumping attempt_count only while it is still `queued` and due, so two overlapping runs never send twice.
 * Permanent failures stop immediately (and disconnect the channel when the user blocked us / the number can't receive messages);
 * transient ones retry with back-off up to MAX_ATTEMPTS. An unconfigured provider fails the delivery honestly rather than "sending".
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!key || req.headers.get("Authorization") !== `Bearer ${key}`) throw new HttpError(401, "This job can only be run by the scheduler.");
    const db = serviceClient();
    const tg = telegramConfig(), wa = whatsappConfig();
    const now = new Date();
    const { data: due } = await db.from("notification_deliveries").select("id, channel, attempt_count, notification_id").eq("status", "queued").lte("next_attempt_at", now.toISOString()).order("next_attempt_at").limit(50);
    let sent = 0, failed = 0, retried = 0, skipped = 0;
    for (const d of due ?? []) {
      if (d.channel !== "telegram" && d.channel !== "whatsapp") continue;
      const { data: claimed } = await db.from("notification_deliveries").update({ attempt_count: d.attempt_count + 1 }).eq("id", d.id).eq("status", "queued").eq("attempt_count", d.attempt_count).select("id").maybeSingle();
      if (!claimed) { skipped++; continue; }
      const { data: n } = await db.from("notifications").select("user_id, title, body").eq("id", d.notification_id).single();
      const { data: conn } = n ? await db.from("channel_connections").select("id, external_chat_id, phone_number, status").eq("user_id", n.user_id).eq("channel", d.channel).maybeSingle() : { data: null };
      const fail = async (reason: string, permanent: boolean, disconnect = false) => {
        const attempts = d.attempt_count + 1;
        if (permanent || attempts >= MAX_ATTEMPTS) { await db.from("notification_deliveries").update({ status: "failed", last_error: reason }).eq("id", d.id); failed++; }
        else { await db.from("notification_deliveries").update({ last_error: reason, next_attempt_at: new Date(now.getTime() + retryDelayMs(attempts)).toISOString() }).eq("id", d.id); retried++; }
        if (disconnect && conn) await db.from("channel_connections").update({ status: "disconnected", disconnected_at: now.toISOString() }).eq("id", conn.id);
      };
      if (!n || !conn || conn.status !== "connected") { await fail("The channel is no longer connected.", true); continue; }
      const cfgOk = d.channel === "telegram" ? Boolean(tg) : Boolean(wa);
      if (!cfgOk) { await fail(`${d.channel} delivery isn't configured on this server.`, true); continue; }
      const r = d.channel === "telegram" ? await sendTelegram(tg!, String(conn.external_chat_id ?? ""), n.title, n.body) : await sendWhatsApp(wa!, conn.phone_number, n.title, n.body);
      if (r.ok) { await db.from("notification_deliveries").update({ status: "sent", provider_message_id: r.providerMessageId, sent_at: now.toISOString(), last_error: null }).eq("id", d.id); sent++; }
      else await fail(r.reason, r.permanent, r.disconnect);
    }
    return jsonResponse({ ok: true, sent, failed, retried, skipped });
  } catch (e) { return errorResponse(e); }
});
