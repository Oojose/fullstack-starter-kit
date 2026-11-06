import type { NotificationChannel, NotificationEventType } from "@/types/domain";

/**
 * Per-event channel routing. A person can send the same event to more than one channel
 * (e.g. WhatsApp + in-app). §20 notification orchestration: one canonical event, channel
 * adapters deliver per these preferences. Persisted to `notification_preferences`.
 */
export type NotificationPrefs = Record<NotificationEventType, NotificationChannel[]>;

/** Must match _default_channels() in the database (migration 20261104110100): what a person gets before they change anything. Push only reaches a device that turned notifications on; SMS and email are opt-in. */
export const DEFAULT_PREFS: NotificationPrefs = {
  new_lead: ["in_app", "push", "whatsapp"],
  order_status_change: ["in_app", "push"],
  payment_settled: ["in_app", "push", "whatsapp"],
  delivery_exception: ["in_app", "push", "whatsapp", "telegram"],
  dispute_opened: ["in_app", "push", "whatsapp"],
  message_from_counterparty: ["in_app", "push"],
  broadcast_new: ["in_app", "push", "whatsapp", "telegram"],   // first to accept wins: speed matters, so alerts go to every connected channel by default
};
