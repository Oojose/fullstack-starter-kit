/**
 * Where tapping a notification should land. Orders and deals carry their own ids; everything else (sourcing quotes, disputes, verification,
 * wallet) carries none, so those tapped to nowhere. Falls back to the matching screen from the event type and title. Pure — see inbox.test.ts.
 * Used by the app (inbox) AND the push-notification worker, so a tap on a push opens the same screen as a tap in the inbox.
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
