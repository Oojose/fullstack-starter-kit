import { serviceClient, jsonResponse, errorResponse } from "../_shared/client.ts";
import { isValidCronRequest } from "../_shared/cronSecret.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { emailPendingReceipts } from "../_shared/receipts.ts";
import { retryDelayMs, MAX_ATTEMPTS } from "../_shared/channelProviders.ts";
import { KEEP_FOR_MS } from "../_shared/idempotencyRules.ts";
import { deliverOnChannel, DELIVERY_CHANNELS, type DeliveryChannel } from "../_shared/deliveryChannels.ts";

/**
 * Scheduled worker (every minute; service-role key only — see supabase/README.md). Sends queued deliveries on every channel (WhatsApp, Telegram, push, SMS, email — see
 * _shared/deliveryChannels.ts) retries any receipt emails that have not gone out yet, and prunes old idempotency keys.
 * A delivery is claimed by bumping attempt_count only while it is still `queued` and due, so two overlapping runs never send twice.
 * Permanent failures stop immediately; transient ones retry with back-off up to MAX_ATTEMPTS. An unconfigured provider fails the delivery honestly rather than "sending".
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const db = serviceClient();
    if (!await isValidCronRequest(req, db)) return errorResponse(new Error("Forbidden"), 403);
    const now = new Date();
    const { data: due } = await db.from("notification_deliveries").select("id, channel, attempt_count, notification_id").eq("status", "queued").in("channel", [...DELIVERY_CHANNELS]).lte("next_attempt_at", now.toISOString()).order("next_attempt_at").limit(50);
    let sent = 0, failed = 0, retried = 0, skipped = 0;
    for (const d of due ?? []) {
      const { data: claimed } = await db.from("notification_deliveries").update({ attempt_count: d.attempt_count + 1 }).eq("id", d.id).eq("status", "queued").eq("attempt_count", d.attempt_count).select("id").maybeSingle();
      if (!claimed) { skipped++; continue; }
      const { data: n } = await db.from("notifications").select("id, user_id, event_type, title, body, related_order_id, related_deal_id").eq("id", d.notification_id).single();
      const r = n ? await deliverOnChannel(db, d.channel as DeliveryChannel, n) : { ok: false as const, permanent: true, disconnect: false, reason: "The notification no longer exists." };
      if (r.ok) { await db.from("notification_deliveries").update({ status: "sent", provider_message_id: r.providerMessageId, sent_at: now.toISOString(), last_error: null }).eq("id", d.id); sent++; continue; }
      const attempts = d.attempt_count + 1;
      if (r.permanent || attempts >= MAX_ATTEMPTS) { await db.from("notification_deliveries").update({ status: "failed", last_error: r.reason }).eq("id", d.id); failed++; }
      else { await db.from("notification_deliveries").update({ last_error: r.reason, next_attempt_at: new Date(now.getTime() + retryDelayMs(attempts)).toISOString() }).eq("id", d.id); retried++; }
    }
    await db.from("idempotency_keys").delete().lt("created_at", new Date(now.getTime() - KEEP_FOR_MS).toISOString());   // housekeeping: saved answers older than 48 h
    const receipts = await emailPendingReceipts(db);   // retry sweep: receipts whose first email attempt failed
    return jsonResponse({ ok: true, sent, failed, retried, skipped, receipts });
  } catch (e) { return errorResponse(e); }
});
