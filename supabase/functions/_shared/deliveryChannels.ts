/**
 * Sends ONE queued notification delivery on ONE channel and reports what happened. Used by the scheduled worker (deliver-notifications).
 * Every channel is off until its provider is configured; an unconfigured one fails the delivery with a plain reason instead of pretending to send.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { notificationTarget, type RoleKey } from "./notificationTarget.ts";
import { telegramConfig, whatsappConfig, sendTelegram, sendWhatsApp, type SendResult } from "./channelProviders.ts";
import { emailConfig, sendEmail } from "./emailProvider.ts";
import { notificationEmail } from "./notificationEmail.ts";
import { smsConfig, smsText, sendSms } from "./smsProvider.ts";
import { vapidConfig, pushPayload } from "./pushMessage.ts";
import { sendPush } from "./webPush.ts";

type Db = SupabaseClient;
export type DeliveryChannel = "whatsapp" | "telegram" | "push" | "sms" | "email";
export const DELIVERY_CHANNELS: readonly string[] = ["whatsapp", "telegram", "push", "sms", "email"];
export interface QueuedNotification { id: string; user_id: string; event_type: string; title: string; body: string; related_order_id: string | null; related_deal_id: string | null }

const fail = (reason: string, permanent: boolean, disconnect = false): SendResult => ({ ok: false, permanent, disconnect, reason });
const appUrl = () => ((globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get("PUBLIC_APP_URL") ?? "").trim().replace(/\/$/, "") || null;

/** The screen this notification opens, for the person's current role: the same rule the inbox uses. */
async function targetPath(db: Db, n: QueuedNotification): Promise<string | null> {
  const { data } = await db.from("profiles").select("role").eq("id", n.user_id).maybeSingle();
  return data?.role ? notificationTarget({ eventType: n.event_type, title: n.title, relatedOrderId: n.related_order_id, relatedDealId: n.related_deal_id }, data.role as RoleKey) : null;
}

async function viaConnection(db: Db, n: QueuedNotification, channel: "whatsapp" | "telegram"): Promise<SendResult> {
  const { data: conn } = await db.from("channel_connections").select("id, external_chat_id, phone_number, status").eq("user_id", n.user_id).eq("channel", channel).maybeSingle();
  if (!conn || conn.status !== "connected") return fail("The channel is no longer connected.", true);
  const tg = telegramConfig(), wa = whatsappConfig();
  if (channel === "telegram" ? !tg : !wa) return fail(`${channel} delivery isn't configured on this server.`, true);
  const r = channel === "telegram" ? await sendTelegram(tg!, String(conn.external_chat_id ?? ""), n.title, n.body) : await sendWhatsApp(wa!, conn.phone_number, n.title, n.body);
  if (!r.ok && r.disconnect) await db.from("channel_connections").update({ status: "disconnected", disconnected_at: new Date().toISOString() }).eq("id", conn.id);
  return r;
}

/** Every device the person turned notifications on for. Counts as sent if at least one device took it; devices that report "gone" are forgotten. */
async function viaPush(db: Db, n: QueuedNotification): Promise<SendResult> {
  const cfg = vapidConfig();
  if (!cfg) return fail("Push delivery isn't configured on this server.", true);
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth, failure_count").eq("user_id", n.user_id);
  if (!subs?.length) return fail("No device has notifications turned on.", true);
  const payload = pushPayload({ notificationId: n.id, title: n.title, body: n.body, url: await targetPath(db, n) });
  let delivered = 0, retryable = false, lastReason = "";
  for (const s of subs) {
    const r = await sendPush(cfg, s, payload);
    if (r.ok) { delivered++; await db.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq("id", s.id); continue; }
    lastReason = r.reason;
    if (r.gone) await db.from("push_subscriptions").delete().eq("id", s.id);
    else { await db.from("push_subscriptions").update({ failure_count: s.failure_count + 1 }).eq("id", s.id); if (!r.permanent) retryable = true; }
  }
  if (delivered > 0) return { ok: true, providerMessageId: `${delivered}/${subs.length} devices` };
  return fail(lastReason || "No device could be reached.", !retryable);
}

async function viaSms(db: Db, n: QueuedNotification): Promise<SendResult> {
  const cfg = smsConfig();
  if (!cfg) return fail("SMS delivery isn't configured on this server.", true);
  const { data } = await db.auth.admin.getUserById(n.user_id);
  const u = data?.user;
  const phone = u?.phone && u.phone_confirmed_at ? (u.phone.startsWith("+") ? u.phone : `+${u.phone}`) : null;   // the number verified at sign-in, never the editable profile phone
  if (!phone) return fail("This account has no verified phone number.", true);
  const base = appUrl(), path = await targetPath(db, n);
  return sendSms(cfg, phone, smsText(n.title, n.body, base && path ? `${base}${path}` : null));
}

async function viaEmail(db: Db, n: QueuedNotification): Promise<SendResult> {
  const cfg = emailConfig();
  if (!cfg) return fail("Email delivery isn't configured on this server.", true);
  const { data } = await db.auth.admin.getUserById(n.user_id);
  const to = data?.user?.email_confirmed_at ? data.user.email : null;
  if (!to) return fail("This account has no verified email address.", true);
  const base = appUrl(), path = await targetPath(db, n);
  return sendEmail(cfg, { to, ...notificationEmail({ title: n.title, body: n.body, link: base && path ? `${base}${path}` : null }), idempotencyKey: `tes-notification-${n.id}` });
}

export function deliverOnChannel(db: Db, channel: DeliveryChannel, n: QueuedNotification): Promise<SendResult> {
  switch (channel) {
    case "whatsapp": case "telegram": return viaConnection(db, n, channel);
    case "push": return viaPush(db, n);
    case "sms": return viaSms(db, n);
    case "email": return viaEmail(db, n);
  }
}
