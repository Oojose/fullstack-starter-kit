import type { NotificationChannel, NotificationEventType } from "@/types/domain";

/**
 * Per-event channel routing. A person can send the same event to more than one channel
 * (e.g. WhatsApp + in-app). §20 notification orchestration: one canonical event, channel
 * adapters deliver per these preferences. Persisted to `notification_preferences` in production; localStorage in the demo build.
 */
export type NotificationPrefs = Record<NotificationEventType, NotificationChannel[]>;

const KEY = "tes_notification_prefs";

export const DEFAULT_PREFS: NotificationPrefs = {
  new_lead: ["in_app", "whatsapp"],
  order_status_change: ["in_app"],
  payment_settled: ["in_app", "whatsapp"],
  delivery_exception: ["in_app", "whatsapp", "telegram"],
  dispute_opened: ["in_app", "whatsapp"],
  message_from_counterparty: ["in_app"],
};

export function loadPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}
export function savePrefs(prefs: NotificationPrefs) {
  localStorage.setItem(KEY, JSON.stringify(prefs));
}
