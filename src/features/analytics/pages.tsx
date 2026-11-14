import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { ordersRepository, walletRepository, sourcingRepository } from "@/lib/repositories";
import { summarizeOrders, summarizeSourcing, type Perspective } from "@/lib/analytics";
import { useRole } from "@/app/RoleContext";
import { money } from "@/lib/format";

const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <Card><p className="text-meta uppercase text-body">{label}</p><p className="text-[24px] font-semibold">{value}</p>{hint && <p className="text-[12px] text-body">{hint}</p>}</Card>;
}

/** Everything here is calculated from the person's own orders and wallet — no estimates, no invented trend lines. */
export function AnalyticsPage() {
  const { role, userId } = useRole();
  const orders = useQuery({ queryKey: ["orders", "analytics", role], queryFn: () => ordersRepository.listForBuyer() });
  const wallet = useQuery({ queryKey: ["wallet", "NGN"], queryFn: () => walletRepository.get("NGN") });
  const sourcing = useQuery({ queryKey: ["sourcing"], queryFn: () => sourcingRepository.list() });
  const perspective: Perspective = role === "seller" ? "seller" : role === "agent" ? "agent" : "buyer";
  const mine = useMemo(() => (orders.data ?? []).filter((o) => (role === "agent" ? o.agentId === userId : true)), [orders.data, role, userId]);
  const stats = useMemo(() => summarizeOrders(mine, perspective), [mine, perspective]);
  const src = useMemo(() => summarizeSourcing(sourcing.data?.requests ?? []), [sourcing.data]);

  if (orders.isLoading || wallet.isLoading) return <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-48" /></div>;
  if (orders.isError) return <ErrorState message="Analytics couldn't load." onRetry={() => orders.refetch()} />;

  const label = perspective === "buyer" ? { value: "Spent", party: "Top sellers" } : perspective === "seller" ? { value: "Sales", party: "Top buyers" } : { value: "Delivery fees earned", party: "Delivered for" };
  const monthMax = Math.max(1, ...stats.months.map((m) => m.value));
  const received30 = (wallet.data?.activity ?? []).filter((a) => a.direction === "in" && Date.now() - new Date(a.at).getTime() < 30 * 86_400_000).reduce((t, a) => t + a.amountMinor, 0) / 100;
  const hasAnything = stats.total > 0 || src.total > 0;
  const seg = [["Settled", stats.settled, "bg-success"], ["In progress", stats.open, "bg-primary"], ["Disputed", stats.disputed, "bg-danger"], ["Refunded", stats.refunded, "bg-warning"], ["Cancelled", stats.cancelled, "bg-border"]] as const;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <ScreenHeader eyebrow="YOUR PERFORMANCE" title="Analytics" description="Understand your completed orders, activity and counterparties using your own recorded TES history. No estimated trends or invented figures." />
      {!hasAnything ? <EmptyState icon={BarChart3} title="Nothing to analyse yet" description="Once you have orders, your spend or sales, trends and counterparties are worked out here from your real activity." /> : (
        <>
          {stats.total > 0 && (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Stat label={label.value} value={money(stats.valueSettled, stats.currency)} hint="Completed orders only" />
                <Stat label="Orders" value={String(stats.total)} hint={`${stats.open} in progress`} />
                <Stat label="Average order" value={stats.settled ? money(stats.avgSettledValue, stats.currency) : "—"} hint="Completed orders" />
                <Stat label="Problem rate" value={pct(stats.disputeRate)} hint={stats.disputeRate == null ? "Nothing finished yet" : "Disputed or refunded, of finished orders"} />
              </div>
              {stats.otherCurrencyOrders > 0 && <p className="text-[12.5px] text-body">Figures are in {stats.currency}. {stats.otherCurrencyOrders} order{stats.otherCurrencyOrders === 1 ? "" : "s"} in another currency {stats.otherCurrencyOrders === 1 ? "isn't" : "aren't"} included — currencies are never added together.</p>}

              <Card className="space-y-3">
                <h2>Last 6 months</h2>
                <ul className="space-y-1.5" aria-label={`${label.value} by month`}>
                  {stats.months.map((m) => (
                    <li key={m.key} className="flex items-center gap-3 text-[13px]">
                      <span className="w-9 shrink-0 text-body">{m.label}</span>
                      <span className="h-3 flex-1 overflow-hidden rounded-full bg-canvas" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${(m.value / monthMax) * 100}%` }} /></span>
                      <span className="w-40 shrink-0 text-right">{m.count ? `${money(m.value, stats.currency)} · ${m.count} order${m.count === 1 ? "" : "s"}` : <span className="text-body">no orders</span>}</span>
                    </li>
                  ))}
                </ul>
              </Card>

              <div className="grid gap-4 md:grid-cols-2">
                <Card className="space-y-3">
                  <h2>Where your orders stand</h2>
                  <div className="flex h-3 overflow-hidden rounded-full bg-canvas" role="img" aria-label={seg.map(([l, n]) => `${l} ${n}`).join(", ")}>
                    {seg.filter(([, n]) => n > 0).map(([l, n, c]) => <span key={l} className={c} style={{ width: `${(n / stats.total) * 100}%` }} />)}
                  </div>
                  <ul className="grid grid-cols-2 gap-1 text-[13px]">{seg.map(([l, n, c]) => <li key={l} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${c}`} aria-hidden />{l} <b>{n}</b></li>)}</ul>
                </Card>
                <Card className="space-y-2">
                  <h2>{label.party}</h2>
                  {stats.counterparties.length === 0 ? <p className="text-[13px] text-body">None yet.</p> : (
                    <ol className="space-y-1.5">{stats.counterparties.map((c) => <li key={c.name} className="flex items-center justify-between gap-2 text-[13.5px]"><span className="truncate">{c.name}</span><span className="shrink-0 text-body">{money(c.value, stats.currency)} · {c.count}</span></li>)}</ol>
                  )}
                </Card>
              </div>
            </>
          )}

          {src.total > 0 && (
            <Card className="space-y-3">
              <h2>Sourcing</h2>
              <div className="grid gap-3 text-[13.5px] sm:grid-cols-4">
                <p><span className="block text-meta uppercase text-body">Requests</span><b className="text-[20px]">{src.total}</b></p>
                <p><span className="block text-meta uppercase text-body">Active</span><b className="text-[20px]">{src.active}</b></p>
                <p><span className="block text-meta uppercase text-body">Completed</span><b className="text-[20px]">{src.completed}</b></p>
                <p><span className="block text-meta uppercase text-body">Completion rate</span><b className="text-[20px]">{pct(src.completionRate)}</b></p>
              </div>
            </Card>
          )}

          <p className="text-[12px] text-body">Money received in the last 30 days (wallet): <b className="text-ink">{money(received30, "NGN")}</b></p>
        </>
      )}
    </div>
  );
}
