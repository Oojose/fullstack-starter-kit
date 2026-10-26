import type { Order } from "@/types/domain";

/**
 * Analytics are DERIVED from the person's own orders — never typed-in or estimated. Pure functions, so they're testable and the
 * numbers on screen can be traced to rows. Money is only summed within ONE currency (the most common); anything in another
 * currency is counted and reported, never silently converted or added in.
 */
export type Perspective = "buyer" | "seller" | "agent";
export interface MonthBucket { key: string; label: string; count: number; value: number }
export interface Counterparty { name: string; count: number; value: number }
export interface OrderStats {
  currency: string; otherCurrencyOrders: number;
  total: number; open: number; settled: number; disputed: number; refunded: number; cancelled: number;
  valueSettled: number; avgSettledValue: number; disputeRate: number | null;
  months: MonthBucket[]; counterparties: Counterparty[];
}

const SETTLED = new Set(["SETTLED", "CLOSED"]);
const CANCELLED = new Set(["REJECTED", "CANCELLED", "EXPIRED"]);
/** What an order is "worth" to THIS person: buyers and sellers track the deal value, delivery agents track the fee they earn. */
const worth = (o: Order, p: Perspective) => (p === "agent" ? o.deliveryFee ?? 0 : o.total);
const monthKey = (iso: string) => iso.slice(0, 7);

export function summarizeOrders(orders: Order[], p: Perspective, now: Date = new Date(), monthsBack = 6): OrderStats {
  const counts = new Map<string, number>();
  for (const o of orders) counts.set(o.currency, (counts.get(o.currency) ?? 0) + 1);
  const currency = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "NGN";
  const rows = orders.filter((o) => o.currency === currency);

  const s = { open: 0, settled: 0, disputed: 0, refunded: 0, cancelled: 0 };
  let valueSettled = 0;
  for (const o of rows) {
    if (SETTLED.has(o.status)) { s.settled++; valueSettled += worth(o, p); }
    else if (o.status === "REFUNDED") s.refunded++;
    else if (o.status === "DISPUTED") s.disputed++;
    else if (CANCELLED.has(o.status)) s.cancelled++;
    else s.open++;
  }
  const finished = s.settled + s.refunded + s.disputed;

  const months: MonthBucket[] = [];
  for (let i = monthsBack - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleString("en", { month: "short", timeZone: "UTC" }), count: 0, value: 0 });
  }
  for (const o of rows) { const b = months.find((m) => m.key === monthKey(o.createdAt)); if (b && !CANCELLED.has(o.status)) { b.count++; b.value += worth(o, p); } }

  const by = new Map<string, Counterparty>();
  for (const o of rows) {
    if (CANCELLED.has(o.status)) continue;
    const name = (p === "seller" ? o.buyerName : o.sellerName) || "Unknown";
    const c = by.get(name) ?? { name, count: 0, value: 0 }; c.count++; c.value += worth(o, p); by.set(name, c);
  }
  return {
    currency, otherCurrencyOrders: orders.length - rows.length, total: rows.length, ...s,
    valueSettled, avgSettledValue: s.settled ? Math.round(valueSettled / s.settled) : 0,
    disputeRate: finished ? (s.disputed + s.refunded) / finished : null,
    months, counterparties: [...by.values()].sort((a, b) => b.value - a.value || b.count - a.count).slice(0, 5),
  };
}

export interface SourcingStats { total: number; active: number; completed: number; refunded: number; declined: number; completionRate: number | null }
export function summarizeSourcing(requests: { status: string }[]): SourcingStats {
  const completed = requests.filter((r) => r.status === "CLOSED" || r.status === "SETTLED").length;
  const refunded = requests.filter((r) => r.status === "REFUNDED" || r.status === "PROCUREMENT_FAILED").length;
  const declined = requests.filter((r) => ["REJECTED", "CANCELLED", "EXPIRED"].includes(r.status)).length;
  const finished = completed + refunded;
  return { total: requests.length, active: requests.length - completed - refunded - declined, completed, refunded, declined, completionRate: finished ? completed / finished : null };
}
