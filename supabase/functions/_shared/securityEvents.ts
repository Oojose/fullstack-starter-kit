import { serviceClient } from "./client.ts";
import { SEVERITY, formatAlert, shouldNotify, type SecurityEventType } from "./securityAlerts.ts";

/**
 * Record a security event and, if ALERT_WEBHOOK_URL is set (a Slack, Discord or any HTTPS endpoint that accepts {"text": "..."}), tell the operators.
 * Best effort by design: a failure here is logged and swallowed, because an alerting problem must never block a payment or a webhook.
 * `detail` must hold no secrets, request bodies or personal data.
 */
export async function reportSecurityEvent(type: SecurityEventType, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    const db = serviceClient();
    const { data: last } = await db.from("security_events").select("created_at").eq("type", type).not("notified_at", "is", null).order("created_at", { ascending: false }).limit(1);
    const lastNotified = last?.[0]?.created_at ? new Date(last[0].created_at).getTime() : null;
    const url = Deno.env.get("ALERT_WEBHOOK_URL");
    const notify = !!url && shouldNotify(lastNotified, Date.now());
    await db.from("security_events").insert({ type, severity: SEVERITY[type], detail, notified_at: notify ? new Date().toISOString() : null });
    if (notify && url) {
      await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: formatAlert(type, detail) }), signal: AbortSignal.timeout(3000) });
    }
  } catch (e) {
    console.error("security event could not be recorded", type, e instanceof Error ? e.message : "unknown");
  }
}
