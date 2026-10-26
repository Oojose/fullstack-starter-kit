/**
 * Back-office reporting definitions, in one pure module. The database functions in migration 0043 implement the SAME definitions for the live
 * system; this module computes them from plain arrays for the in-browser demo build and is what the unit tests pin down.
 *
 *  GMV              value of orders that were funded or went further, created in the period (not revenue).
 *  Completed        SETTLED or CLOSED.   Pending: submitted … delivered-pending-review.   Cancelled: CANCELLED or REJECTED.
 *  Active user      someone who created or acted on an order / sourcing request, sent a message, or took a deal action in the window.
 *                   Signing in, loading pages and automatic events do not count. DAU/WAU/MAU = distinct active users in the 1/7/30 days ending at period end.
 *  Money            minor units, kept per currency, never added across currencies.
 */

export type PeriodKey = "today" | "yesterday" | "last7" | "last30" | "week" | "month" | "quarter" | "year" | "custom";
export interface Range { from: Date; to: Date }   // from inclusive, to exclusive

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  today: "Today", yesterday: "Yesterday", last7: "Last 7 days", last30: "Last 30 days", week: "This week", month: "This month", quarter: "This quarter", year: "This year", custom: "Custom range",
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());

/** The range a preset means, relative to `now` (local time; weeks start on Monday). */
export function periodRange(key: PeriodKey, now: Date, custom?: { from: string; to: string }): Range {
  const today = startOfDay(now); const tomorrow = addDays(today, 1);
  switch (key) {
    case "today": return { from: today, to: tomorrow };
    case "yesterday": return { from: addDays(today, -1), to: today };
    case "last7": return { from: addDays(today, -6), to: tomorrow };
    case "last30": return { from: addDays(today, -29), to: tomorrow };
    case "week": { const dow = (today.getDay() + 6) % 7; return { from: addDays(today, -dow), to: tomorrow }; }
    case "month": return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: tomorrow };
    case "quarter": return { from: new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1), to: tomorrow };
    case "year": return { from: new Date(now.getFullYear(), 0, 1), to: tomorrow };
    case "custom": {
      const f = custom ? new Date(`${custom.from}T00:00:00`) : NaN; const t = custom ? addDays(new Date(`${custom.to}T00:00:00`), 1) : NaN;
      if (!(f instanceof Date) || !(t instanceof Date) || Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || t <= f) throw new Error("Choose a valid date range.");
      return { from: f, to: t };
    }
  }
}
/** The period of equal length immediately before — for "compared with the previous period". */
export function previousRange(r: Range): Range { const ms = r.to.getTime() - r.from.getTime(); return { from: new Date(r.from.getTime() - ms), to: r.from }; }

export interface MOrder { id: string; buyerId: string; sellerId: string; agentId: string | null; status: string; total: number; currency: string; createdAt: string; updatedAt?: string; shippedAt?: string | null; deliveredAt?: string | null; deliveryFee?: number | null }
export interface MSourcing { id: string; clientId: string; sourcerId: string | null; status: string; createdAt: string; updatedAt: string; currency: string; quotedSourcerFeeMinor: number }
export interface MUser { id: string; name: string; role: string; createdAt: string; verification: string }
export interface MLedger { account: string; entryType: string; direction: "debit" | "credit"; amountMinor: number; currency: string; createdAt: string }
export interface MWithdrawal { userId: string; amountMinor: number; currency: string; status: string; requestedAt: string; processedAt?: string | null; completedAt?: string | null }
export interface MActivity { userId: string; at: string }
export interface MData { users: MUser[]; orders: MOrder[]; sourcing: MSourcing[]; ledger: MLedger[]; withdrawals: MWithdrawal[]; activity: MActivity[]; openAccountRequests: number }

export type MoneyByCurrency = Record<string, number>;
export interface AdminOverview {
  period: { from: string; to: string };
  users: { registered: number; newInPeriod: number; byRole: Record<string, number>; verifiedByRole: Record<string, number>; suspended: number; activeInPeriod: number; dau: number; wau: number; mau: number };
  orders: { total: number; completed: number; pending: number; cancelled: number; disputed: number; resolvedDisputes: number; refunded: number; atRisk: number; stalled: number; avgDeliveryHours: number | null; gmvMinor: MoneyByCurrency; avgValueMinor: MoneyByCurrency };
  sourcing: { total: number; open: number; accepted: number; completed: number; disputed: number };
  money: { platformRevenueMinor: MoneyByCurrency; earningsByRoleMinor: Record<string, number>; refundsMinor: MoneyByCurrency; heldInEscrowMinor: MoneyByCurrency; outstandingPayoutsMinor: MoneyByCurrency; paidOutMinor: MoneyByCurrency; buyerSpendMinor: MoneyByCurrency };
  attention: { openAccountRequests: number; accountsAwaitingReview: number; withdrawalsStuck: number; activeOrderDisputes: number; activeSourcingDisputes: number };
}

export const COMPLETED = ["SETTLED", "CLOSED"];
export const PENDING = ["SUBMITTED", "APPROVED", "FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK", "DELIVERED_PENDING_REVIEW"];
export const NOT_FUNDED = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"];
const SOURCING_OPEN = ["SUBMITTED", "MATCHING", "SOURCER_OFFERED"];

const t = (iso: string) => new Date(iso).getTime();
const inRange = (iso: string | null | undefined, r: Range) => iso != null && t(iso) >= r.from.getTime() && t(iso) < r.to.getTime();
const add = (m: MoneyByCurrency, cur: string, v: number) => { m[cur] = (m[cur] ?? 0) + v; };
const toMinor = (major: number) => Math.round(major * 100);

const EARNING_ROLE: Record<string, string> = { seller_payout: "seller", delivery_agent_fee: "delivery_agent", deal_agent_commission: "deal_agent", sourcer_service_fee: "sourcer" };
/** What settlements paid out to each role in the period ("role:CURRENCY" → minor units), from ledger credits. */
function earnings(ledger: MLedger[], r: Range): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of ledger) { const role = EARNING_ROLE[e.entryType]; if (role && e.direction === "credit" && inRange(e.createdAt, r)) out[`${role}:${e.currency}`] = (out[`${role}:${e.currency}`] ?? 0) + e.amountMinor; }
  return out;
}

export function computeOverview(d: MData, r: Range, now: Date = new Date()): AdminOverview {
  const orders = d.orders.filter((o) => inRange(o.createdAt, r));
  const funded = orders.filter((o) => !NOT_FUNDED.includes(o.status));
  const gmv: MoneyByCurrency = {}; const cnt: Record<string, number> = {};
  for (const o of funded) { add(gmv, o.currency, toMinor(o.total)); cnt[o.currency] = (cnt[o.currency] ?? 0) + 1; }
  const avg: MoneyByCurrency = {}; for (const c of Object.keys(gmv)) avg[c] = Math.round(gmv[c]! / cnt[c]!);
  const hours = orders.filter((o) => o.deliveredAt).map((o) => (t(o.deliveredAt!) - t(o.createdAt)) / 3_600_000);
  const sourcing = d.sourcing.filter((s) => inRange(s.createdAt, r));
  const activeIn = (from: Date, to: Date) => new Set(d.activity.filter((a) => t(a.at) >= from.getTime() && t(a.at) < to.getTime()).map((a) => a.userId)).size;
  const day = 86_400_000;
  const byRole: Record<string, number> = {}; const verified: Record<string, number> = {}; let suspended = 0; let awaiting = 0;
  for (const u of d.users) {
    byRole[u.role] = (byRole[u.role] ?? 0) + 1;
    if (["seller", "agent", "sourcer"].includes(u.role)) {
      if (u.verification === "verified") verified[u.role] = (verified[u.role] ?? 0) + 1;
      if (u.verification === "suspended") suspended++;
      if (u.verification === "pending") awaiting++;
    }
  }
  const sum = (f: (e: MLedger) => boolean, sign = false) => { const m: MoneyByCurrency = {}; for (const e of d.ledger) if (f(e)) add(m, e.currency, sign && e.direction === "debit" ? -e.amountMinor : e.amountMinor); return m; };
  const pr = sum((e) => e.account === "platform_revenue" && inRange(e.createdAt, r), true);
  const escrow = sum((e) => e.account.startsWith("escrow:"), true); for (const k of Object.keys(escrow)) if (escrow[k] === 0) delete escrow[k];
  const wd = (status: string[], inPeriodOn?: "completedAt") => { const m: MoneyByCurrency = {}; for (const w of d.withdrawals) if (status.includes(w.status) && (!inPeriodOn || inRange(w.completedAt ?? null, r))) add(m, w.currency, w.amountMinor); return m; };
  return {
    period: { from: r.from.toISOString(), to: r.to.toISOString() },
    users: { registered: d.users.length, newInPeriod: d.users.filter((u) => inRange(u.createdAt, r)).length, byRole, verifiedByRole: verified, suspended,
      activeInPeriod: activeIn(r.from, r.to), dau: activeIn(new Date(r.to.getTime() - day), r.to), wau: activeIn(new Date(r.to.getTime() - 7 * day), r.to), mau: activeIn(new Date(r.to.getTime() - 30 * day), r.to) },
    orders: {
      total: orders.filter((o) => o.status !== "DRAFT").length, completed: orders.filter((o) => COMPLETED.includes(o.status)).length, pending: orders.filter((o) => PENDING.includes(o.status)).length,
      cancelled: orders.filter((o) => ["CANCELLED", "REJECTED"].includes(o.status)).length, disputed: orders.filter((o) => o.status === "DISPUTED").length,
      resolvedDisputes: orders.filter((o) => o.status === "RESOLVED").length, refunded: orders.filter((o) => o.status === "REFUNDED").length,
      atRisk: d.orders.filter((o) => o.status === "AT_RISK").length,
      stalled: d.orders.filter((o) => ["SUBMITTED", "APPROVED", "FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK"].includes(o.status) && o.updatedAt != null && t(o.updatedAt) < now.getTime() - 7 * day).length,
      avgDeliveryHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null, gmvMinor: gmv, avgValueMinor: avg },
    sourcing: { total: sourcing.filter((s) => s.status !== "DRAFT").length, open: sourcing.filter((s) => SOURCING_OPEN.includes(s.status)).length, accepted: sourcing.filter((s) => s.sourcerId != null).length,
      completed: sourcing.filter((s) => COMPLETED.includes(s.status)).length, disputed: d.sourcing.filter((s) => s.status === "DISPUTED").length },
    money: { platformRevenueMinor: pr, earningsByRoleMinor: earnings(d.ledger, r), refundsMinor: sum((e) => e.entryType === "refund" && e.direction === "credit" && inRange(e.createdAt, r)), heldInEscrowMinor: escrow,
      outstandingPayoutsMinor: wd(["requested", "processing"]), paidOutMinor: wd(["completed"], "completedAt"), buyerSpendMinor: sum((e) => e.entryType === "buyer_funding" && e.direction === "credit" && inRange(e.createdAt, r)) },
    attention: { openAccountRequests: d.openAccountRequests, accountsAwaitingReview: awaiting,
      withdrawalsStuck: d.withdrawals.filter((w) => ["requested", "processing"].includes(w.status) && t(w.processedAt ?? w.requestedAt) < now.getTime() - day).length,
      activeOrderDisputes: d.orders.filter((o) => o.status === "DISPUTED").length, activeSourcingDisputes: d.sourcing.filter((s) => s.status === "DISPUTED").length },
  };
}

export type LeaderRole = "buyer" | "seller" | "sourcer" | "agent";
export interface LeaderRow { userId: string; name: string; currency: string; rankValue: number; rankMetric: string; stats: Record<string, number | string | null> }
const pct = (a: number, b: number) => (b > 0 ? Math.round((1000 * a) / b) / 10 : null);

/** Every row states what it was ranked by (rankMetric) — "earnings" is never left undefined. */
export function computeLeaderboard(role: LeaderRole, d: MData, r: Range, limit = 10): LeaderRow[] {
  const names = new Map(d.users.map((u) => [u.id, u.name]));
  const rows: LeaderRow[] = [];
  if (role === "sourcer") {
    const g = new Map<string, MSourcing[]>();
    for (const s of d.sourcing) if (s.sourcerId && inRange(s.createdAt, r)) { const k = `${s.sourcerId}|${s.currency}`; g.set(k, [...(g.get(k) ?? []), s]); }
    for (const [k, list] of g) {
      const [id, cur] = k.split("|") as [string, string]; const done = list.filter((s) => COMPLETED.includes(s.status));
      rows.push({ userId: id, name: names.get(id) ?? "Unknown", currency: cur, rankValue: done.reduce((a, s) => a + s.quotedSourcerFeeMinor, 0), rankMetric: "agreed fees on completed requests (minor units)",
        stats: { received: list.length, completed: done.length, successPct: pct(done.length, list.length), disputes: list.filter((s) => s.status === "DISPUTED").length } });
    }
  } else {
    const key = (o: MOrder) => (role === "buyer" ? o.buyerId : role === "seller" ? o.sellerId : o.agentId);
    const g = new Map<string, MOrder[]>();
    for (const o of d.orders) { const id = key(o); if (id && inRange(o.createdAt, r)) { const k = `${id}|${o.currency}`; g.set(k, [...(g.get(k) ?? []), o]); } }
    for (const [k, list] of g) {
      const [id, cur] = k.split("|") as [string, string]; const done = list.filter((o) => COMPLETED.includes(o.status));
      const submitted = list.filter((o) => o.status !== "DRAFT").length; const delivered = list.filter((o) => o.deliveredAt || COMPLETED.includes(o.status));
      if (role !== "agent" && done.length === 0) continue;
      const value = role === "agent" ? delivered.reduce((a, o) => a + toMinor(o.deliveryFee ?? 0), 0) : done.reduce((a, o) => a + toMinor(o.total), 0);
      rows.push({ userId: id, name: names.get(id) ?? "Unknown", currency: cur, rankValue: value,
        rankMetric: role === "buyer" ? "completed spending (minor units)" : role === "seller" ? "completed sales value (minor units)" : "delivery fees on delivered orders (minor units)",
        stats: role === "agent"
          ? { assigned: list.length, delivered: delivered.length, successPct: pct(delivered.length, list.length), atRisk: list.filter((o) => o.status === "AT_RISK").length, disputes: list.filter((o) => ["DISPUTED", "RESOLVED"].includes(o.status)).length }
          : { completedOrders: done.length, requestsSubmitted: submitted, conversionPct: pct(done.length, submitted), avgOrderMinor: done.length ? Math.round(done.reduce((a, o) => a + toMinor(o.total), 0) / done.length) : null,
              disputes: list.filter((o) => ["DISPUTED", "RESOLVED"].includes(o.status)).length, ...(role === "seller" ? { cancelled: list.filter((o) => ["CANCELLED", "REJECTED"].includes(o.status)).length } : { refunds: list.filter((o) => o.status === "REFUNDED").length }) } });
    }
  }
  return rows.sort((a, b) => b.rankValue - a.rankValue || a.name.localeCompare(b.name)).slice(0, limit);
}

export interface SeriesPoint { bucket: string; value: number }
export type SeriesMetric = "registrations" | "orders" | "completed_orders" | "sourcing_requests" | "active_users" | "gmv" | "platform_revenue";
export type Bucket = "day" | "week" | "month" | "quarter" | "year";
export function bucketStart(iso: string, b: Bucket): string {
  const d = new Date(iso);
  const s = b === "day" ? new Date(d.getFullYear(), d.getMonth(), d.getDate())
    : b === "week" ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
    : b === "month" ? new Date(d.getFullYear(), d.getMonth(), 1) : b === "quarter" ? new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1) : new Date(d.getFullYear(), 0, 1);
  return s.toISOString();
}
/** The sensible bucket for a range length: ≤45 days → days, ≤120 → weeks, ≤800 → months. */
export function defaultBucket(r: Range): Bucket { const days = (r.to.getTime() - r.from.getTime()) / 86_400_000; return days <= 45 ? "day" : days <= 120 ? "week" : "month"; }

/** A metric over time. Money metrics need a currency (never summed across currencies); count metrics ignore it. */
export function computeSeries(metric: SeriesMetric, d: MData, r: Range, bucket: Bucket, currency?: string): SeriesPoint[] {
  const acc = new Map<string, number>(); const bump = (iso: string, v: number) => { const k = bucketStart(iso, bucket); acc.set(k, (acc.get(k) ?? 0) + v); };
  if (metric === "registrations") for (const u of d.users) if (inRange(u.createdAt, r)) bump(u.createdAt, 1);
  if (metric === "orders") for (const o of d.orders) if (o.status !== "DRAFT" && inRange(o.createdAt, r)) bump(o.createdAt, 1);
  if (metric === "completed_orders") for (const o of d.orders) if (COMPLETED.includes(o.status) && inRange(o.createdAt, r)) bump(o.createdAt, 1);
  if (metric === "sourcing_requests") for (const s of d.sourcing) if (s.status !== "DRAFT" && inRange(s.createdAt, r)) bump(s.createdAt, 1);
  if (metric === "gmv") for (const o of d.orders) if (!NOT_FUNDED.includes(o.status) && o.currency === currency && inRange(o.createdAt, r)) bump(o.createdAt, toMinor(o.total));
  if (metric === "platform_revenue") for (const e of d.ledger) if (e.account === "platform_revenue" && e.currency === currency && inRange(e.createdAt, r)) bump(e.createdAt, e.direction === "credit" ? e.amountMinor : -e.amountMinor);
  if (metric === "active_users") { const seen = new Map<string, Set<string>>(); for (const a of d.activity) if (inRange(a.at, r)) { const k = bucketStart(a.at, bucket); (seen.get(k) ?? seen.set(k, new Set()).get(k)!).add(a.userId); } for (const [k, s] of seen) acc.set(k, s.size); }
  return [...acc].sort(([a], [b]) => a.localeCompare(b)).map(([bucket, value]) => ({ bucket, value }));
}

/** Percentage change vs a previous value; null when there is nothing to compare with. */
export function changePct(current: number, previous: number): number | null { return previous === 0 ? null : Math.round(((current - previous) / previous) * 1000) / 10; }
