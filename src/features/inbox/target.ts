/**
 * Where tapping a notification should land. Orders and deals carry their own ids; everything else (sourcing quotes, disputes, verification,
 * wallet) carries none, so those tapped to nowhere. Falls back to the matching screen from the event type and title. Pure — see inbox.test.ts.
 */
export interface NotifLike { eventType: string; title: string; relatedOrderId: string | null; relatedDealId: string | null }
export type RoleKey = "buyer" | "seller" | "agent" | "sourcer";
const BASE: Record<RoleKey, string> = { buyer: "buyer", seller: "seller", agent: "transporter", sourcer: "sourcer" };

export function notificationTarget(n: NotifLike, role: RoleKey): string | null {
  const b = BASE[role];
  if (n.relatedOrderId) return role === "sourcer" ? `/sourcer/sourcing` : `/${b}/orders/${n.relatedOrderId}`;
  if (n.relatedDealId && role === "agent") return `/transporter/deals/${n.relatedDealId}`;
  const text = `${n.eventType} ${n.title}`.toLowerCase();
  if (/broadcast/.test(text)) return role === "buyer" ? "/buyer/orders?tab=requests" : role === "seller" ? "/seller/orders?tab=nearby" : role === "sourcer" ? "/sourcer/nearby" : null;
  if (/dispute|jury|mediat/.test(text)) return `/${b}/disputes`;
  if (/verif|compliance|kyc|document/.test(text)) return `/${b}/verification`;
  if (/sourc|quote/.test(text) || (role === "sourcer" && /request|offer|assigned/.test(text))) return `/${b}/sourcing`;
  if (/payout|deposit|refund|wallet|payment|withdraw/.test(text)) return `/${b}/wallet`;
  if (/account|privacy|password|security/.test(text)) return `/${b}/settings`;
  return null;
}

/** "Today", "Yesterday", or a date — used to group the list. `now` is injectable for tests. */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return "Earlier";
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "This week";
  return "Earlier";
}
