import { useMemo, useState } from "react";
import { Link } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, ShoppingCart, Wallet, Inbox, Trophy, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { backofficeRepository, type AdminUserRow, type ReviewStatus } from "@/lib/repositories";
import {
  periodRange, previousRange, defaultBucket, changePct, PERIOD_LABEL, type PeriodKey, type Range, type LeaderRole, type SeriesMetric, type Bucket, type AdminOverview, type MoneyByCurrency,
} from "@/lib/adminMetrics";
import { pushToast } from "@/lib/toast-store";
import { MoneyCheck } from "./MoneyCheck";
import { ROLE_LABEL } from "@/app/nav";
import type { Role } from "@/types/domain";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const inputCls = "min-h-10 w-full rounded-control border border-border bg-surface px-3 text-[13.5px]";
const num = (n: number) => new Intl.NumberFormat("en-NG").format(n);
/** Minor units → "₦1,234.50", always with the currency's own code when it isn't a known symbol. Never converts between currencies. */
export function money(minor: number, currency: string) {
  try { return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100); } catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
}
const roleName = (r: string) => (r === "agent" ? "Transporter" : (ROLE_LABEL as Record<string, string>)[r] ?? r);
const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
const STATUS_TONE = (s: string): StatusTone => (/SETTLED|CLOSED|COMPLETED|verified|completed/i.test(s) ? "success" : /DISPUTED|REFUND|FAILED|REJECT|CANCEL|suspended|rejected|declined|failed/i.test(s) ? "danger" : /RISK|processing|requested|pending|open|in_review|review/i.test(s) ? "pending" : "neutral");

// ------------------------------------------------------------------ shared pieces
function PeriodPicker({ value, onChange }: { value: { key: PeriodKey; from: string; to: string }; onChange: (v: { key: PeriodKey; from: string; to: string }) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-44">
        <label htmlFor="period" className="mb-1 block text-[12.5px] font-medium">Period</label>
        <select id="period" className={inputCls} value={value.key} onChange={(e) => onChange({ ...value, key: e.target.value as PeriodKey })}>
          {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((k) => <option key={k} value={k}>{PERIOD_LABEL[k]}</option>)}
        </select>
      </div>
      {value.key === "custom" && (<>
        <div><label htmlFor="pfrom" className="mb-1 block text-[12.5px] font-medium">From</label><input id="pfrom" type="date" className={inputCls} value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} /></div>
        <div><label htmlFor="pto" className="mb-1 block text-[12.5px] font-medium">To (included)</label><input id="pto" type="date" className={inputCls} value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} /></div>
      </>)}
    </div>
  );
}
const today = () => new Date().toISOString().slice(0, 10);
function useRange(initial: PeriodKey = "last30") {
  const [p, setP] = useState({ key: initial, from: today(), to: today() });
  const range = useMemo<{ range: Range | null; error: string | null }>(() => {
    try { return { range: periodRange(p.key, new Date(), p.key === "custom" ? { from: p.from, to: p.to } : undefined), error: null }; } catch (e) { return { range: null, error: errMsg(e) }; }
  }, [p]);
  return { p, setP, ...range };
}
const rangeKey = (r: Range | null) => (r ? `${r.from.getTime()}-${r.to.getTime()}` : "none");

function Kpi({ label, value, hint, delta }: { label: string; value: string; hint?: string; delta?: number | null }) {
  return (
    <div className="rounded-control border border-border bg-surface p-3">
      <p className="text-[12.5px] text-body">{label}</p>
      <p className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight text-ink">{value}</p>
      <div className="mt-0.5 flex items-center gap-2 text-[12px] text-body">
        {delta != null && <span className={delta >= 0 ? "inline-flex items-center text-success" : "inline-flex items-center text-danger"}>{delta >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden />}{Math.abs(delta)}%<span className="sr-only"> {delta >= 0 ? "up" : "down"} on the previous period</span></span>}
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
}
/** One line per currency — amounts in different currencies are never added together. */
function MoneyKpi({ label, value, hint }: { label: string; value: MoneyByCurrency; hint?: string }) {
  const entries = Object.entries(value);
  return (
    <div className="rounded-control border border-border bg-surface p-3">
      <p className="text-[12.5px] text-body">{label}</p>
      {entries.length === 0 ? <p className="mt-0.5 text-[22px] font-semibold leading-tight text-ink">—</p>
        : entries.map(([c, v]) => <p key={c} className="mt-0.5 text-[20px] font-semibold leading-tight tracking-tight text-ink">{money(v, c)}</p>)}
      {hint && <p className="mt-0.5 text-[12px] text-body">{hint}</p>}
    </div>
  );
}
function Pager({ total, offset, limit, onChange }: { total: number; offset: number; limit: number; onChange: (o: number) => void }) {
  if (total <= limit) return <p className="text-[12.5px] text-body">{total} {total === 1 ? "record" : "records"}</p>;
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <Button variant="secondary" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</Button>
      <span className="text-body">{offset + 1}–{Math.min(total, offset + limit)} of {total}</span>
      <Button variant="secondary" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>Next</Button>
    </div>
  );
}
function Loading() { return <SkeletonRows />; }

/** A small accessible bar chart. Values are plain numbers; the caller formats them. A table of the same values is available to screen readers. */
function BarChart({ points, format, label }: { points: { bucket: string; value: number }[]; format: (n: number) => string; label: string }) {
  if (points.length === 0) return <p className="rounded-control bg-canvas p-4 text-[13px] text-body">Nothing recorded for this metric in the period.</p>;
  const max = Math.max(...points.map((p) => p.value), 1);
  const short = (iso: string) => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
  return (
    <figure className="space-y-2">
      <div role="img" aria-label={`${label}: ${points.map((p) => `${short(p.bucket)} ${format(p.value)}`).join(", ")}`} className="flex h-40 items-end gap-1 overflow-x-auto border-b border-border pb-px">
        {points.map((p) => (
          <div key={p.bucket} className="group flex h-full min-w-[14px] flex-1 flex-col justify-end" title={`${short(p.bucket)}: ${format(p.value)}`}>
            <div className="w-full rounded-t-[3px] bg-primary/80 group-hover:bg-primary" style={{ height: `${Math.max(2, (Math.max(p.value, 0) / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <figcaption className="flex justify-between text-[11.5px] text-body"><span>{short(points[0]!.bucket)}</span><span>peak {format(max)}</span><span>{short(points[points.length - 1]!.bucket)}</span></figcaption>
    </figure>
  );
}

// ------------------------------------------------------------------ overview
const SERIES: { id: SeriesMetric; label: string; money?: boolean }[] = [
  { id: "orders", label: "Orders" }, { id: "completed_orders", label: "Completed orders" }, { id: "gmv", label: "Transaction value (GMV)", money: true },
  { id: "platform_revenue", label: "Platform revenue", money: true }, { id: "registrations", label: "New registrations" }, { id: "active_users", label: "Active users" }, { id: "sourcing_requests", label: "Sourcing requests" },
];

function Section({ title, icon: Icon, children }: { title: string; icon: typeof Users; children: React.ReactNode }) {
  return <section className="space-y-2"><h2 className="flex items-center gap-2 text-[15px]"><Icon className="h-4 w-4 text-body" aria-hidden />{title}</h2><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{children}</div></section>;
}

export function AdminOverviewPage() {
  const { p, setP, range, error } = useRange("last30");
  const [compare, setCompare] = useState(true);
  const [metric, setMetric] = useState<SeriesMetric>("orders");
  const [bucketPick, setBucketPick] = useState<Bucket | "auto">("auto");
  const [currency, setCurrency] = useState("NGN");
  const prev = range ? previousRange(range) : null;
  const cur = useQuery({ queryKey: ["bo-overview", rangeKey(range)], queryFn: () => backofficeRepository.overview(range!), enabled: Boolean(range) });
  const old = useQuery({ queryKey: ["bo-overview", rangeKey(prev)], queryFn: () => backofficeRepository.overview(prev!), enabled: Boolean(prev) && compare });
  const bucket: Bucket = bucketPick === "auto" ? (range ? defaultBucket(range) : "day") : bucketPick;
  const def = SERIES.find((s) => s.id === metric)!;
  const series = useQuery({ queryKey: ["bo-series", metric, rangeKey(range), bucket, currency], queryFn: () => backofficeRepository.series(metric, range!, bucket, def.money ? currency : undefined), enabled: Boolean(range) });

  const o: AdminOverview | undefined = cur.data; const b: AdminOverview | undefined = compare ? old.data : undefined;
  const d = (a: number | undefined, c: number | undefined) => (a == null || c == null ? null : changePct(a, c));
  const currencies = [...new Set([...Object.keys(o?.orders.gmvMinor ?? {}), ...Object.keys(o?.money.platformRevenueMinor ?? {}), "NGN"])];
  const rate = o && o.orders.total > 0 ? Math.round((1000 * o.orders.completed) / Math.max(1, o.orders.completed + o.orders.cancelled + o.orders.refunded + o.orders.disputed + o.orders.resolvedDisputes)) / 10 : null;
  const attention = o ? [
    { n: o.attention.accountsAwaitingReview, label: "accounts waiting for review", to: "/admin/users" },
    { n: o.attention.openAccountRequests, label: "privacy requests open", to: "/admin/requests" },
    { n: o.attention.withdrawalsStuck, label: "withdrawals stuck over a day", to: "/admin/finance" },
    { n: o.attention.activeOrderDisputes + o.attention.activeSourcingDisputes, label: "disputes to resolve", to: "/admin/disputes" },
  ] : [];

  return (
    <div className="space-y-6">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Overview" description="Live figures from orders, the ledger, settlements and activity. Money is shown per currency and never added across currencies.">
        <div className="flex flex-wrap items-end gap-3">
          <PeriodPicker value={p} onChange={setP} />
          <label className="flex min-h-10 items-center gap-2 text-[13px]"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />Compare with the previous period</label>
        </div>
      </ScreenHeader>
      {error && <p role="alert" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">{error}</p>}
      {cur.isLoading && <Loading />}
      {cur.isError && <ErrorState message={errMsg(cur.error)} onRetry={() => cur.refetch()} />}
      {o && (<>
        {attention.some((a) => a.n > 0) && (
          <Card className="space-y-2"><h2 className="text-[15px]">Needs attention</h2>
            <ul className="flex flex-wrap gap-2">{attention.filter((a) => a.n > 0).map((a) => <li key={a.label}><Link to={a.to} className="inline-flex min-h-10 items-center gap-2 rounded-control border border-warning/30 bg-warning-subtle px-3 text-[13.5px] hover:bg-warning/20"><b>{a.n}</b>{a.label}</Link></li>)}</ul>
          </Card>
        )}
        <Section title="People" icon={Users}>
          <Kpi label="Registered users" value={num(o.users.registered)} hint="all time" />
          <Kpi label="New registrations" value={num(o.users.newInPeriod)} delta={d(o.users.newInPeriod, b?.users.newInPeriod)} />
          <Kpi label="Active users (period)" value={num(o.users.activeInPeriod)} delta={d(o.users.activeInPeriod, b?.users.activeInPeriod)} hint="did something real" />
          <Kpi label="Active: day · week · month" value={`${num(o.users.dau)} · ${num(o.users.wau)} · ${num(o.users.mau)}`} hint="DAU · WAU · MAU at period end" />
          {(["buyer", "seller", "agent", "sourcer"] as const).map((r) => <Kpi key={r} label={`${roleName(r)}s`} value={num(o.users.byRole[r] ?? 0)} hint={r === "buyer" ? "registered" : `${o.users.verifiedByRole[r] ?? 0} verified`} />)}
          <Kpi label="Suspended accounts" value={num(o.users.suspended)} />
        </Section>
        <Section title="Orders and requests" icon={ShoppingCart}>
          <Kpi label="Orders" value={num(o.orders.total)} delta={d(o.orders.total, b?.orders.total)} />
          <Kpi label="Completed" value={num(o.orders.completed)} delta={d(o.orders.completed, b?.orders.completed)} />
          <Kpi label="In progress" value={num(o.orders.pending)} hint={`${o.orders.stalled} stalled over 7 days`} />
          <Kpi label="Cancelled" value={num(o.orders.cancelled)} />
          <Kpi label="In dispute" value={num(o.orders.disputed)} hint={`${o.orders.resolvedDisputes} resolved`} />
          <Kpi label="Refunded" value={num(o.orders.refunded)} />
          <Kpi label="Success rate" value={rate == null ? "—" : `${rate}%`} hint="completed ÷ finished orders" />
          <Kpi label="Average delivery time" value={o.orders.avgDeliveryHours == null ? "—" : `${o.orders.avgDeliveryHours} h`} hint="order placed → delivered" />
          <Kpi label="Sourcing requests" value={num(o.sourcing.total)} delta={d(o.sourcing.total, b?.sourcing.total)} />
          <Kpi label="Open (awaiting a Sourcer)" value={num(o.sourcing.open)} />
          <Kpi label="Accepted by a Sourcer" value={num(o.sourcing.accepted)} />
          <Kpi label="Completed" value={num(o.sourcing.completed)} hint={`${o.sourcing.disputed} in dispute now`} />
        </Section>
        <Section title="Money" icon={Wallet}>
          <MoneyKpi label="Transaction value (GMV)" value={o.orders.gmvMinor} hint="funded orders; not revenue" />
          <MoneyKpi label="Average order value" value={o.orders.avgValueMinor} />
          <MoneyKpi label="Platform revenue" value={o.money.platformRevenueMinor} hint="fees and commission kept by TES" />
          <MoneyKpi label="Buyer funding" value={o.money.buyerSpendMinor} hint="paid in to fund orders" />
          <MoneyKpi label="Refunds" value={o.money.refundsMinor} />
          <MoneyKpi label="Held in escrow now" value={o.money.heldInEscrowMinor} hint="from the ledger" />
          <MoneyKpi label="Awaiting payout" value={o.money.outstandingPayoutsMinor} hint="requested or processing" />
          <MoneyKpi label="Paid out (period)" value={o.money.paidOutMinor} />
          {Object.entries(o.money.earningsByRoleMinor).map(([k, v]) => { const [role, cur2] = k.split(":") as [string, string]; return <div key={k} className="rounded-control border border-border bg-surface p-3"><p className="text-[12.5px] text-body">{role === "delivery_agent" ? "Transporter" : role === "deal_agent" ? "Deal broker" : roleName(role)} earnings</p><p className="mt-0.5 text-[20px] font-semibold leading-tight text-ink">{money(v, cur2)}</p><p className="mt-0.5 text-[12px] text-body">paid by settlements</p></div>; })}
        </Section>

        <Card className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-[15px]">Trend</h2>
            <div className="flex flex-wrap gap-2">
              <div><label htmlFor="metric" className="mb-1 block text-[12.5px] font-medium">Measure</label><select id="metric" className={inputCls} value={metric} onChange={(e) => setMetric(e.target.value as SeriesMetric)}>{SERIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
              <div><label htmlFor="bucket" className="mb-1 block text-[12.5px] font-medium">Group by</label><select id="bucket" className={inputCls} value={bucketPick} onChange={(e) => setBucketPick(e.target.value as Bucket | "auto")}><option value="auto">Automatic</option>{(["day", "week", "month", "quarter", "year"] as Bucket[]).map((x) => <option key={x} value={x}>{x[0]!.toUpperCase() + x.slice(1)}</option>)}</select></div>
              {def.money && <div><label htmlFor="cur" className="mb-1 block text-[12.5px] font-medium">Currency</label><select id="cur" className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></div>}
            </div>
          </div>
          {series.isLoading ? <Skeleton className="h-40" /> : series.isError ? <ErrorState message={errMsg(series.error)} onRetry={() => series.refetch()} />
            : <BarChart points={series.data ?? []} label={def.label} format={(n) => (def.money ? money(n, currency) : num(n))} />}
        </Card>

        <details className="rounded-card border border-border bg-surface p-4 text-[13px]">
          <summary className="cursor-pointer font-medium">How these numbers are defined</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-body">
            <li><b>Active user</b>: someone who created or acted on an order or sourcing request, sent a message, took a deal action, asked for a withdrawal or wrote a dispute entry. Signing in, loading a page and automatic events do not count. <b>DAU / WAU / MAU</b> are the distinct active users in the 1, 7 and 30 days ending at the end of the period.</li>
            <li><b>Transaction value (GMV)</b>: the value of orders that were funded or went further. It is not revenue.</li>
            <li><b>Platform revenue</b>: what TES kept (fees and commission), from the ledger. <b>Earnings</b> are what settlements paid to each role. <b>Refunds</b> and <b>held in escrow</b> are also ledger figures.</li>
            <li><b>Success rate</b>: completed orders ÷ orders that reached an end state (completed, cancelled, refunded or disputed).</li>
          </ul>
        </details>
      </>)}
    </div>
  );
}

// ------------------------------------------------------------------ leaderboards
const BOARDS: { id: LeaderRole | "active"; label: string }[] = [
  { id: "buyer", label: "Buyers" }, { id: "seller", label: "Sellers" }, { id: "sourcer", label: "Sourcers" }, { id: "agent", label: "Transporters" }, { id: "active", label: "Most active" },
];
const STAT_LABEL: Record<string, string> = {
  completedOrders: "Completed orders", requestsSubmitted: "Requests submitted", conversionPct: "Conversion %", avgOrderMinor: "Average order", disputes: "Disputes", refunds: "Refunds", cancelled: "Cancelled",
  received: "Received", completed: "Completed", successPct: "Success %", assigned: "Assigned", delivered: "Delivered", atRisk: "At risk", avgCompletionHours: "Avg completion (h)", avgDeliveryHours: "Avg delivery (h)",
  rating: "Rating", netEarningsMinor: "Net earnings (settled)", settledPayoutMinor: "Settled payouts", settledEarningsMinor: "Settled earnings", cancellationPct: "Cancellation %",
};
const isMoneyStat = (k: string) => k.endsWith("Minor");

export function AdminLeaderboardsPage() {
  const { p, setP, range, error } = useRange("last30");
  const [board, setBoard] = useState<LeaderRole | "active">("buyer");
  const [activeRole, setActiveRole] = useState("");
  const rows = useQuery({ queryKey: ["bo-board", board, rangeKey(range)], queryFn: () => backofficeRepository.leaderboard(board as LeaderRole, range!, 10), enabled: Boolean(range) && board !== "active" });
  const active = useQuery({ queryKey: ["bo-active", activeRole, rangeKey(range)], queryFn: () => backofficeRepository.mostActive(range!, activeRole || undefined, 10), enabled: Boolean(range) && board === "active" });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1>Leaderboards</h1><p className="text-[13px] text-body">Each board says exactly what it ranks by. These figures are for TES operations and are never shown to other users.</p></div>
        <PeriodPicker value={p} onChange={setP} />
      </div>
      {error && <p role="alert" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">{error}</p>}
      <div role="tablist" aria-label="Leaderboard" className="flex gap-1 overflow-x-auto">
        {BOARDS.map((t) => <button key={t.id} role="tab" aria-selected={board === t.id} onClick={() => setBoard(t.id)} className={`min-h-10 whitespace-nowrap rounded-control px-3 text-[13.5px] font-medium ${board === t.id ? "bg-primary-subtle text-primary" : "text-body hover:bg-canvas"}`}>{t.label}</button>)}
      </div>
      {board !== "active" ? (
        rows.isLoading ? <Loading /> : rows.isError ? <ErrorState message={errMsg(rows.error)} onRetry={() => rows.refetch()} />
        : (rows.data ?? []).length === 0 ? <EmptyState icon={Trophy} title="No one to rank yet" description="Nobody has completed activity of this kind in the selected period." />
        : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[640px] text-left text-[13.5px]">
              <caption className="px-4 pt-3 text-left text-[12.5px] text-body">Ranked by: <b className="text-ink">{rows.data![0]!.rankMetric}</b>, highest first. Amounts are in each row's own currency.</caption>
              <thead className="border-b border-border text-meta uppercase text-body"><tr><th className="px-4 py-2.5 font-medium">#</th><th className="px-3 py-2.5 font-medium">Name</th><th className="px-3 py-2.5 text-right font-medium">Ranking value</th><th className="px-3 py-2.5 font-medium">Details</th></tr></thead>
              <tbody>{rows.data!.map((r, i) => (
                <tr key={`${r.userId}-${r.currency}`} className="border-b border-border align-top last:border-0">
                  <td className="px-4 py-3 text-body">{i + 1}</td><td className="px-3 py-3 font-medium">{r.name}</td>
                  <td className="px-3 py-3 text-right font-semibold">{money(r.rankValue, r.currency)}</td>
                  <td className="px-3 py-3 text-[12.5px] text-body">{Object.entries(r.stats).filter(([, v]) => v != null && !(typeof v === "string" && v.length > 24)).map(([k, v]) => <span key={k} className="mr-3 inline-block">{STAT_LABEL[k] ?? k}: <b className="text-ink">{isMoneyStat(k) && typeof v === "number" ? money(v, r.currency) : String(v)}</b></span>)}</td>
                </tr>))}</tbody>
            </table>
          </Card>
        )
      ) : (
        <div className="space-y-2">
          <div className="max-w-xs"><label htmlFor="arole" className="mb-1 block text-[12.5px] font-medium">Role</label><select id="arole" className={inputCls} value={activeRole} onChange={(e) => setActiveRole(e.target.value)}><option value="">All roles</option>{(["buyer", "seller", "agent", "sourcer"] as const).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}</select></div>
          {active.isLoading ? <Loading /> : active.isError ? <ErrorState message={errMsg(active.error)} onRetry={() => active.refetch()} />
            : (active.data ?? []).length === 0 ? <EmptyState icon={Trophy} title="No activity in this period" description="No meaningful actions were recorded in the selected period." />
            : <Card className="overflow-x-auto p-0"><table className="w-full min-w-[520px] text-left text-[13.5px]">
                <caption className="px-4 pt-3 text-left text-[12.5px] text-body">Ranked by: <b className="text-ink">number of meaningful actions</b> (orders, requests, messages, deal actions, deliveries).</caption>
                <thead className="border-b border-border text-meta uppercase text-body"><tr><th className="px-4 py-2.5 font-medium">#</th><th className="px-3 py-2.5 font-medium">Name</th><th className="px-3 py-2.5 font-medium">Role</th><th className="px-3 py-2.5 text-right font-medium">Actions</th><th className="px-3 py-2.5 font-medium">Last active</th></tr></thead>
                <tbody>{active.data!.map((a, i) => <tr key={a.userId} className="border-b border-border last:border-0"><td className="px-4 py-3 text-body">{i + 1}</td><td className="px-3 py-3 font-medium">{a.name}{a.isNew && <span className="ml-2"><StatusBadge tone="info">new</StatusBadge></span>}</td><td className="px-3 py-3">{roleName(a.role)}</td><td className="px-3 py-3 text-right font-semibold">{num(a.actions)}</td><td className="px-3 py-3 text-body">{dateTime(a.lastActive)}</td></tr>)}</tbody></table></Card>}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ users and account review
const REVIEW_ACTIONS: { status: ReviewStatus; label: string; primary?: boolean }[] = [
  { status: "verified", label: "Verify", primary: true }, { status: "rejected", label: "Reject" }, { status: "suspended", label: "Suspend" }, { status: "pending", label: "Back to pending" },
];

function UserRow({ u, onDone }: { u: AdminUserRow; onDone: () => void }) {
  const [action, setAction] = useState<ReviewStatus | null>(null);
  const [note, setNote] = useState("");
  const reviewable = u.role === "seller" || u.role === "agent";
  const run = useMutation({
    mutationFn: () => backofficeRepository.reviewAccount(u.id, u.role as "seller" | "agent", action!, note.trim()),
    onSuccess: () => { pushToast("success", `${u.name}: ${action}.`); setAction(null); setNote(""); onDone(); },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  return (
    <li className="rounded-control border border-border bg-surface p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[14.5px] font-semibold text-ink">{u.name} {u.isAdmin && <StatusBadge tone="info">admin</StatusBadge>}</p>
          <p className="text-[12.5px] text-body">{roleName(u.role)} · {u.email ?? "no email"} · joined {new Date(u.createdAt).toLocaleDateString()} · {u.ordersCount} orders · last active {u.lastActive ? new Date(u.lastActive).toLocaleDateString() : "—"}</p>
        </div>
        <div className="flex items-center gap-2">{u.role !== "buyer" && <StatusBadge tone={STATUS_TONE(u.verification)}>{u.verification}</StatusBadge>}
          {u.role === "sourcer" && <Link to="/admin/sourcers" className="text-[13px] text-primary hover:underline">Review Sourcer</Link>}</div>
      </div>
      {reviewable && !action && <div className="mt-2 flex flex-wrap gap-2">{REVIEW_ACTIONS.filter((a) => a.status !== u.verification).map((a) => <Button key={a.status} variant={a.primary ? "primary" : "secondary"} onClick={() => setAction(a.status)}>{a.label}</Button>)}</div>}
      {action && (
        <div className="mt-2 space-y-2 rounded-control border border-border p-3">
          <label htmlFor={`rn-${u.id}`} className="block text-[13px] font-medium">Reason (the person will see this and it is kept in the audit log)</label>
          <input id={`rn-${u.id}`} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2"><Button variant={action === "verified" ? "primary" : "destructive"} disabled={!note.trim()} loading={run.isPending} onClick={() => run.mutate()}>Confirm: {action}</Button><Button variant="ghost" onClick={() => { setAction(null); setNote(""); }}>Cancel</Button></div>
        </div>
      )}
    </li>
  );
}

export function AdminUsersPage() {
  const qc = useQueryClient();
  const [role, setRole] = useState(""); const [search, setSearch] = useState(""); const [q, setQ] = useState(""); const [offset, setOffset] = useState(0); const LIMIT = 25;
  const users = useQuery({ queryKey: ["bo-users", role, q, offset], queryFn: () => backofficeRepository.listUsers({ role: role || undefined, search: q || undefined, limit: LIMIT, offset }) });
  return (
    <div className="space-y-4">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Users and accounts" description="Find people, review their role and verification, and manage account decisions with an auditable reason." />
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setOffset(0); setQ(search.trim()); }}>
        <div className="min-w-56 flex-1"><label htmlFor="usearch" className="mb-1 block text-[12.5px] font-medium">Search by name, email or ID</label><input id="usearch" className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <div><label htmlFor="urole" className="mb-1 block text-[12.5px] font-medium">Role</label><select id="urole" className={inputCls} value={role} onChange={(e) => { setRole(e.target.value); setOffset(0); }}><option value="">All roles</option>{(["buyer", "seller", "agent", "sourcer"] as const).map((r) => <option key={r} value={r}>{roleName(r)}</option>)}</select></div>
        <Button type="submit">Search</Button>
      </form>
      {users.isLoading ? <Loading /> : users.isError ? <ErrorState message={errMsg(users.error)} onRetry={() => users.refetch()} />
        : (users.data?.rows ?? []).length === 0 ? <EmptyState icon={Users} title="No one matches" description="Try a different name, email or role." />
        : (<><ul className="space-y-2">{users.data!.rows.map((u) => <UserRow key={u.id} u={u} onDone={() => qc.invalidateQueries({ queryKey: ["bo-users"] })} />)}</ul><Pager total={users.data!.total} offset={offset} limit={LIMIT} onChange={setOffset} /></>)}
    </div>
  );
}

// ------------------------------------------------------------------ orders and sourcing requests
const ORDER_STATUSES = ["SUBMITTED", "APPROVED", "FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK", "DELIVERED_PENDING_REVIEW", "DISPUTED", "SETTLED", "CLOSED", "REJECTED", "CANCELLED", "REFUNDED", "RESOLVED"];
export function AdminTransactionsPage() {
  const [kind, setKind] = useState<"orders" | "sourcing">("orders");
  const [status, setStatus] = useState(""); const [search, setSearch] = useState(""); const [q, setQ] = useState(""); const [offset, setOffset] = useState(0); const LIMIT = 25;
  const orders = useQuery({ queryKey: ["bo-orders", status, q, offset], queryFn: () => backofficeRepository.listOrders({ status: status || undefined, search: q || undefined, limit: LIMIT, offset }), enabled: kind === "orders" });
  const sourcing = useQuery({ queryKey: ["bo-sourcing", status, q, offset], queryFn: () => backofficeRepository.listSourcing({ status: status || undefined, search: q || undefined, limit: LIMIT, offset }), enabled: kind === "sourcing" });
  const cur = kind === "orders" ? orders : sourcing;
  const switchKind = (k: "orders" | "sourcing") => { setKind(k); setStatus(""); setOffset(0); };
  return (
    <div className="space-y-4">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Orders and requests" description="Review platform orders and sourcing requests by reference, status and participant. Transaction records remain read-only in the back office." />
      <div role="tablist" aria-label="Kind" className="flex gap-1">{(["orders", "sourcing"] as const).map((k) => <button key={k} role="tab" aria-selected={kind === k} onClick={() => switchKind(k)} className={`min-h-10 rounded-control px-3 text-[13.5px] font-medium ${kind === k ? "bg-primary-subtle text-primary" : "text-body hover:bg-canvas"}`}>{k === "orders" ? "Orders" : "Sourcing requests"}</button>)}</div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setOffset(0); setQ(search.trim()); }}>
        <div className="min-w-56 flex-1"><label htmlFor="tsearch" className="mb-1 block text-[12.5px] font-medium">Search by reference, item or person</label><input id="tsearch" className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <div><label htmlFor="tstatus" className="mb-1 block text-[12.5px] font-medium">Status</label><select id="tstatus" className={inputCls} value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any status</option>{(kind === "orders" ? ORDER_STATUSES : ["SUBMITTED", "MATCHING", "SOURCER_OFFERED", "VERIFYING", "NEGOTIATING", "QUOTE_READY", "FUNDED", "PROCUREMENT_IN_PROGRESS", "PURCHASED", "IN_TRANSIT", "DELIVERED_PENDING_RECEIPT", "SETTLED", "CLOSED", "REJECTED", "CANCELLED", "EXPIRED", "DISPUTED"]).map((s) => <option key={s} value={s}>{s.replaceAll("_", " ").toLowerCase()}</option>)}</select></div>
        <Button type="submit">Search</Button>
      </form>
      {cur.isLoading ? <Loading /> : cur.isError ? <ErrorState message={errMsg(cur.error)} onRetry={() => cur.refetch()} />
        : (cur.data?.rows ?? []).length === 0 ? <EmptyState icon={ShoppingCart} title="Nothing matches" description="No records match these filters." />
        : (<>
          <Card className="overflow-x-auto p-0">
            {kind === "orders" ? (
              <table className="w-full min-w-[760px] text-left text-[13px]"><thead className="border-b border-border text-meta uppercase text-body"><tr><th className="px-4 py-2.5 font-medium">Reference</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Buyer</th><th className="px-3 py-2.5 font-medium">Seller</th><th className="px-3 py-2.5 font-medium">Transporter</th><th className="px-3 py-2.5 text-right font-medium">Total</th><th className="px-3 py-2.5 font-medium">Placed</th></tr></thead>
                <tbody>{orders.data!.rows.map((o) => <tr key={o.id} className="border-b border-border align-top last:border-0"><td className="px-4 py-3"><span className="font-mono text-[12px]">{o.id.slice(0, 8)}</span>{o.itemSummary && <p className="max-w-[16rem] truncate text-body">{o.itemSummary}</p>}</td><td className="px-3 py-3"><StatusBadge tone={STATUS_TONE(o.status)}>{o.status.replaceAll("_", " ").toLowerCase()}</StatusBadge></td><td className="px-3 py-3">{o.buyerName}</td><td className="px-3 py-3">{o.sellerName}</td><td className="px-3 py-3">{o.transporterName ?? "—"}</td><td className="px-3 py-3 text-right font-medium">{money(o.totalMinor, o.currency)}</td><td className="px-3 py-3 text-body">{dateTime(o.createdAt)}</td></tr>)}</tbody></table>
            ) : (
              <table className="w-full min-w-[760px] text-left text-[13px]"><thead className="border-b border-border text-meta uppercase text-body"><tr><th className="px-4 py-2.5 font-medium">Request</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Client</th><th className="px-3 py-2.5 font-medium">Sourcer</th><th className="px-3 py-2.5 text-right font-medium">Budget</th><th className="px-3 py-2.5 font-medium">Created</th></tr></thead>
                <tbody>{sourcing.data!.rows.map((r) => <tr key={r.id} className="border-b border-border align-top last:border-0"><td className="px-4 py-3"><span className="font-medium">{r.productType}</span><p className="font-mono text-[11.5px] text-body">{r.id.slice(0, 8)} · {r.category}</p></td><td className="px-3 py-3"><StatusBadge tone={STATUS_TONE(r.status)}>{r.status.replaceAll("_", " ").toLowerCase()}</StatusBadge></td><td className="px-3 py-3">{r.clientName}</td><td className="px-3 py-3">{r.sourcerName ?? "—"}</td><td className="px-3 py-3 text-right font-medium">{r.budgetMinor == null ? "—" : money(r.budgetMinor, r.currency)}</td><td className="px-3 py-3 text-body">{dateTime(r.createdAt)}</td></tr>)}</tbody></table>
            )}
          </Card>
          <Pager total={cur.data!.total} offset={offset} limit={LIMIT} onChange={setOffset} />
        </>)}
    </div>
  );
}

// ------------------------------------------------------------------ finance
export function AdminFinancePage() {
  const qc = useQueryClient();
  const { p, setP, range, error } = useRange("last30");
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0); const LIMIT = 25;
  const [reviewingFlag, setReviewingFlag] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const ov = useQuery({ queryKey: ["bo-overview", rangeKey(range)], queryFn: () => backofficeRepository.overview(range!), enabled: Boolean(range) });
  const wd = useQuery({ queryKey: ["bo-withdrawals", status, offset], queryFn: () => backofficeRepository.listWithdrawals({ status: status || undefined, limit: LIMIT, offset }) });
  const riskFlags = useQuery({ queryKey: ["bo-withdrawal-risk-flags"], queryFn: () => backofficeRepository.listWithdrawalStructuringFlags() });
  const resolveFlag = useMutation({
    mutationFn: () => backofficeRepository.resolveWithdrawalStructuringFlag(reviewingFlag!, reviewNote.trim()),
    onSuccess: () => {
      pushToast("success", "Withdrawal hold resolved. The review is recorded in the audit log.");
      setReviewingFlag(null); setReviewNote("");
      qc.invalidateQueries({ queryKey: ["bo-withdrawal-risk-flags"] });
      qc.invalidateQueries({ queryKey: ["bo-withdrawals"] });
    },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  const o = ov.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Finance" description="A ledger-backed view of revenue, participant earnings, refunds, escrow and payouts." />
        <PeriodPicker value={p} onChange={setP} />
      </div>
      {error && <p role="alert" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">{error}</p>}
      {ov.isLoading ? <Loading /> : ov.isError ? <ErrorState message={errMsg(ov.error)} onRetry={() => ov.refetch()} /> : o && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <MoneyKpi label="Transaction value (GMV)" value={o.orders.gmvMinor} hint="not revenue" />
          <MoneyKpi label="Platform revenue" value={o.money.platformRevenueMinor} />
          <MoneyKpi label="Refunds" value={o.money.refundsMinor} />
          <MoneyKpi label="Held in escrow now" value={o.money.heldInEscrowMinor} />
          <MoneyKpi label="Awaiting payout" value={o.money.outstandingPayoutsMinor} />
          <MoneyKpi label="Paid out (period)" value={o.money.paidOutMinor} />
          {Object.entries(o.money.earningsByRoleMinor).map(([k, v]) => { const [role, c] = k.split(":") as [string, string]; return <div key={k} className="rounded-control border border-border bg-surface p-3"><p className="text-[12.5px] text-body">{role === "delivery_agent" ? "Transporter" : role === "deal_agent" ? "Deal broker" : roleName(role)} earnings</p><p className="mt-0.5 text-[20px] font-semibold leading-tight text-ink">{money(Number(v), c)}</p></div>; })}
        </div>
      )}
      <MoneyCheck />
      <section className="space-y-2">
        <div>
          <h2 className="text-[15px]">Potential withdrawal structuring</h2>
          <p className="text-[12.5px] text-body">Automated holds pause withdrawals and new debits from the available wallet balance after suspicious sub-threshold patterns. Review the evidence and add a reason before resolving; this action requires an active platform-admin two-step session.</p>
        </div>
        {riskFlags.isLoading ? <Loading /> : riskFlags.isError ? <ErrorState message={errMsg(riskFlags.error)} onRetry={() => riskFlags.refetch()} />
          : (riskFlags.data ?? []).length === 0 ? <EmptyState icon={Wallet} title="No active structuring holds" description="No withdrawal structuring alerts need review." />
          : <div className="space-y-2">{riskFlags.data!.map((flag) => (
            <Card key={flag.id} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="text-[14px] font-semibold">{flag.userName}</p><p className="text-[12px] text-body">Flagged {dateTime(flag.createdAt)}</p></div>
                <StatusBadge tone="danger">outgoing wallet restricted</StatusBadge>
              </div>
              <p className="text-[13px]">{flag.note}</p>
              {reviewingFlag === flag.id ? (
                <div className="space-y-2">
                  <label htmlFor={`risk-note-${flag.id}`} className="block text-[12.5px] font-medium">Compliance review note (required)</label>
                  <input id={`risk-note-${flag.id}`} className={inputCls} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Summarise the checks completed and decision" />
                  <div className="flex gap-2">
                    <Button disabled={reviewNote.trim().length < 5} loading={resolveFlag.isPending} onClick={() => resolveFlag.mutate()}>Resolve hold</Button>
                    <Button variant="ghost" disabled={resolveFlag.isPending} onClick={() => { setReviewingFlag(null); setReviewNote(""); }}>Cancel</Button>
                  </div>
                </div>
              ) : <Button variant="secondary" onClick={() => { setReviewingFlag(flag.id); setReviewNote(""); }}>Review hold</Button>}
            </Card>
          ))}</div>}
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2"><h2 className="text-[15px]">Withdrawals</h2>
          <div><label htmlFor="wstatus" className="mb-1 block text-[12.5px] font-medium">Status</label><select id="wstatus" className={inputCls} value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">All</option>{["requested", "processing", "completed", "failed", "rejected"].map((s) => <option key={s}>{s}</option>)}</select></div></div>
        <p className="text-[12.5px] text-body">A withdrawal still “processing” after a day is flagged. The reconciliation job asks the payment provider what happened; nothing is ever guessed or released by hand from here.</p>
        {wd.isLoading ? <Loading /> : wd.isError ? <ErrorState message={errMsg(wd.error)} onRetry={() => wd.refetch()} />
          : (wd.data?.rows ?? []).length === 0 ? <EmptyState icon={Wallet} title="No withdrawals" description="No withdrawal requests match this filter." />
          : (<><Card className="overflow-x-auto p-0"><table className="w-full min-w-[720px] text-left text-[13px]"><thead className="border-b border-border text-meta uppercase text-body"><tr><th className="px-4 py-2.5 font-medium">Person</th><th className="px-3 py-2.5 text-right font-medium">Amount</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Provider reference</th><th className="px-3 py-2.5 font-medium">Requested</th><th className="px-3 py-2.5 font-medium">Note</th></tr></thead>
            <tbody>{wd.data!.rows.map((w) => <tr key={w.id} className="border-b border-border align-top last:border-0"><td className="px-4 py-3 font-medium">{w.userName}</td><td className="px-3 py-3 text-right font-medium">{money(w.amountMinor, w.currency)}</td><td className="px-3 py-3"><StatusBadge tone={w.stuck ? "danger" : STATUS_TONE(w.status)}>{w.status}{w.stuck ? " · stuck" : ""}</StatusBadge></td><td className="px-3 py-3 font-mono text-[12px]">{w.providerRef ?? "—"}</td><td className="px-3 py-3 text-body">{dateTime(w.requestedAt)}</td><td className="px-3 py-3 text-body">{w.failureReason ?? ""}</td></tr>)}</tbody></table></Card>
            <Pager total={wd.data!.total} offset={offset} limit={LIMIT} onChange={setOffset} /></>)}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ privacy requests
const KIND_LABEL = { data_export: "Copy of their data", account_deletion: "Delete their account" } as const;
export function AdminRequestsPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("open");
  const list = useQuery({ queryKey: ["bo-requests", filter], queryFn: () => backofficeRepository.listAccountRequests(filter === "all" ? undefined : filter === "open" ? undefined : filter), select: (rows) => (filter === "open" ? rows.filter((r) => r.status === "open" || r.status === "in_review") : rows) });
  const [active, setActive] = useState<{ id: string; status: "in_review" | "completed" | "declined" } | null>(null);
  const [note, setNote] = useState("");
  const run = useMutation({
    mutationFn: () => backofficeRepository.resolveAccountRequest(active!.id, active!.status, note.trim()),
    onSuccess: () => { pushToast("success", "Saved. The person has been notified."); setActive(null); setNote(""); qc.invalidateQueries({ queryKey: ["bo-requests"] }); qc.invalidateQueries({ queryKey: ["bo-overview"] }); },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1>Privacy requests</h1><p className="text-[13px] text-body">People can ask for a copy of their data or for their account to be deleted. Accounts with money or transaction history are never deleted automatically, because financial records must be kept: review each request, then answer it.</p></div>
        <div><label htmlFor="rfilter" className="mb-1 block text-[12.5px] font-medium">Show</label><select id="rfilter" className={inputCls} value={filter} onChange={(e) => setFilter(e.target.value)}><option value="open">Waiting for a decision</option><option value="completed">Completed</option><option value="declined">Declined</option><option value="all">Everything</option></select></div>
      </div>
      {list.isLoading ? <Loading /> : list.isError ? <ErrorState message={errMsg(list.error)} onRetry={() => list.refetch()} />
        : (list.data ?? []).length === 0 ? <EmptyState icon={Inbox} title="Nothing here" description="No privacy requests match this view." />
        : <ul className="space-y-2">{list.data!.map((r) => (
          <li key={r.id} className="space-y-2 rounded-control border border-border bg-surface p-3">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[14.5px] font-semibold">{KIND_LABEL[r.kind]}</p><p className="text-[12.5px] text-body">{r.userName} ({roleName(r.role)}) · {r.userEmail ?? "no email"} · asked {dateTime(r.createdAt)}</p></div><StatusBadge tone={STATUS_TONE(r.status)}>{r.status.replace("_", " ")}</StatusBadge></div>
            {r.reason && <p className="rounded-control bg-canvas p-2.5 text-[13px]"><b>Their reason: </b>{r.reason}</p>}
            {r.resolutionNote && <p className="text-[13px] text-body">Answer given: {r.resolutionNote}</p>}
            {(r.status === "open" || r.status === "in_review") && (active?.id !== r.id ? (
              <div className="flex flex-wrap gap-2">{r.status === "open" && <Button variant="secondary" onClick={() => setActive({ id: r.id, status: "in_review" })}>Start review</Button>}<Button onClick={() => setActive({ id: r.id, status: "completed" })}>Mark completed</Button><Button variant="secondary" onClick={() => setActive({ id: r.id, status: "declined" })}>Decline</Button></div>
            ) : (
              <div className="space-y-2 rounded-control border border-border p-3">
                <label htmlFor={`req-${r.id}`} className="block text-[13px] font-medium">Message to the person (they will see this; it is kept in the audit log)</label>
                <input id={`req-${r.id}`} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex gap-2"><Button disabled={!note.trim()} loading={run.isPending} onClick={() => run.mutate()}>Confirm: {active.status.replace("_", " ")}</Button><Button variant="ghost" onClick={() => { setActive(null); setNote(""); }}>Cancel</Button></div>
              </div>))}
          </li>))}</ul>}
    </div>
  );
}
export type { Role };
