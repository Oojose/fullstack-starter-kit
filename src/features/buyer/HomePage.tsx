import { useQuery } from "@tanstack/react-query";
import { ShoppingCart, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { ordersRepository, notificationsRepository } from "@/lib/repositories";
import { Link, useNavigate } from "@/lib/router-compat";
import { money } from "@/lib/format";
import { PendingDealsCard } from "@/features/communication/PendingDealsCard";
import { Button } from "@/components/ui/Button";

export function BuyerHomePage() {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["buyer-home"],
    queryFn: async () => ({ orders: await ordersRepository.listForBuyer(), inbox: await notificationsRepository.list() }),
  });

  if (isLoading) return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (isError || !data) return <ErrorState message="Home couldn't load. Your orders and inbox are unaffected." onRetry={() => refetch()} />;

  const unread = data.inbox.filter((n) => !n.readAt).slice(0, 5);
  const atRisk = data.orders.filter((o) => o.riskState === "at_risk");
  // Orders where the buyer's own action (approve / dispute / deposit) is what is holding things up.
  const needsMe = data.orders.filter((o) => o.status === "DELIVERED_PENDING_REVIEW" || o.status === "SUBMITTED");
  const committed = data.orders.reduce((sum, o) => sum + o.total, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1>Overview</h1>
        <Link to="/buyer/deals/new"><Button variant="secondary">Propose a deal</Button></Link>
      </div>

      <PendingDealsCard />

      <section aria-label="Priority actions" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {unread.length === 0 && atRisk.length === 0 && needsMe.length === 0 ? (
          <Card className="sm:col-span-2 lg:col-span-3"><p className="text-[13.5px] text-body">Nothing needs your attention right now.</p></Card>
        ) : (
          <>
            {needsMe.filter((o) => !atRisk.includes(o)).map((o) => <Card key={o.id}>
              <StatusBadge tone="pending">Waiting on you</StatusBadge>
              <p className="my-2 text-body font-medium text-ink">{o.itemSummary}</p>
              <Link to={`/buyer/orders/${o.id}`} className="text-primary">Review order →</Link>
            </Card>)}
            {atRisk.map((o) => (
              <Card key={o.id} className="border-warning/30">
                <div className="mb-1 flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" /><StatusBadge tone="warning">At risk</StatusBadge></div>
                <p className="text-[13.5px] font-medium">{o.itemSummary}</p>
                <Link to={`/buyer/orders/${o.id}`} className="text-[13px] font-medium text-primary hover:underline">Review order →</Link>
              </Card>
            ))}
            {unread.map((n) => (
              <Link key={n.id} to={n.relatedOrderId ? `/buyer/orders/${n.relatedOrderId}` : "/buyer/inbox"} className="block">
                <Card className="h-full transition-colors hover:bg-canvas">
                  <StatusBadge tone={/dispute|exception|risk/.test(n.eventType) ? "warning" : "info"}>{n.eventType.replace(/_/g, " ")}</StatusBadge>
                  <p className="mt-1 text-[13.5px] font-medium">{n.title}</p>
                  <p className="text-[13px] text-body">{n.body}</p>
                </Card>
              </Link>
            ))}
          </>
        )}
      </section>

      <section aria-label="Business snapshot" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><p className="text-meta uppercase text-body">Orders in flight</p><p className="text-[26px] font-semibold">{data.orders.length}</p></Card>
        <Card><p className="text-meta uppercase text-body">Committed spend</p><p className="text-[26px] font-semibold">{money(committed, "NGN")}</p></Card>
        <Card><p className="text-meta uppercase text-body">At risk</p><p className="text-[26px] font-semibold text-warning">{atRisk.length}</p></Card>
        <Card><p className="text-meta uppercase text-body">Waiting on you</p><p className="text-[26px] font-semibold">{needsMe.length}</p></Card>
      </section>

      {data.orders.length === 0 && (
        <EmptyState icon={ShoppingCart} title="No orders yet" description="Create your first order to start tracking spend and delivery here." actionLabel="Browse sellers" onAction={() => navigate("/buyer/sellers")} />
      )}
    </div>
  );
}
