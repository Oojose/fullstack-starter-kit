/** Sends one web push message through the browser vendor's push service (FCM, Mozilla, Apple), signed with our VAPID key. Pure parts live in pushMessage.ts. */
import webpush from "npm:web-push@3.6.7";
import { classifyPushStatus, type VapidConfig } from "./pushMessage.ts";

export interface PushSubscriptionRow { endpoint: string; p256dh: string; auth: string }
export type PushResult = { ok: true } | { ok: false; gone: boolean; permanent: boolean; reason: string };

export async function sendPush(cfg: VapidConfig, sub: PushSubscriptionRow, payload: string): Promise<PushResult> {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
      vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey }, TTL: 3600, urgency: "high",
    });
    return { ok: true };
  } catch (e) {
    const status = typeof (e as { statusCode?: unknown }).statusCode === "number" ? (e as { statusCode: number }).statusCode : 0;   // 0 = the push service could not be reached
    return { ok: false, ...classifyPushStatus(status), reason: status ? `The push service refused it (${status}).` : "The push service couldn't be reached." };
  }
}
