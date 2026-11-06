/** Message ticks, as in WhatsApp: one grey tick = sent, two grey = delivered to their app, two green = read. Only the sender sees them, only on their own messages. Pure. */
export type TickState = "none" | "failed" | "sent" | "delivered" | "read";

export function tickState(m: { sentByMe: boolean; deliveredAt?: string | null; readAt?: string | null; failedAt?: string | null }): TickState {
  if (!m.sentByMe) return "none";
  if (m.failedAt) return "failed";
  if (m.readAt) return "read";
  if (m.deliveredAt) return "delivered";
  return "sent";
}

export const TICK_LABEL: Record<TickState, string> = { none: "", failed: "Not sent", sent: "Sent", delivered: "Delivered", read: "Read" };
