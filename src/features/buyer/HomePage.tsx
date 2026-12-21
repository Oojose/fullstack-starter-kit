import { useQuery } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { SkeletonCards } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { ordersRepository, notificationsRepository } from "@/lib/repositories";
import { Link, useNavigate } from "@/lib/router-compat";
import { money } from "@/lib/format";
import { PendingDealsCard } from "@/features/communication/PendingDealsCard";
import { AttentionList, QuickActions, Stat, WorkspaceIntro } from "@/features/home/HomeParts";
import { isOpen, needsMyAction, nextStep } from "@/features/home/nextStep";
import { useRealtimeOrders } from "@/lib/realtime/hooks";

/** Buyer home: what needs you, what you can start, and three honest numbers. (Was: the same orders counted four ways plus a copy of the inbox.) */
export function BuyerHomePage() {
  const navigate = useNavigate();
  useRealtimeOrders();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["buyer-home"],
    queryFn: async () => ({ orders: await ordersRepository.listForBuyer(), inbox: await notificationsRepository.list() }),
  });

  if (isLoading) return <SkeletonCards />;
  if (isError || !data) return <ErrorState message="Home couldn't load. Your orders and inbox are unaffected." onRetry={() => refetch()} />;

  const open = data.orders.filter(isOpen);
  const mine = open.filter((o) => needsMyAction(o, "buyer"));
  const unread = data.inbox.filter((n) => !n.readAt).length;
  const currencies = new Set(open.map((o) => o.currency));
  const ccy = open[0]?.currency ?? "NGN";

  return (
    <div className="space-y-6">
      <WorkspaceIntro eyebrow="BUYER WORKSPACE" title="Your next trade starts here." description="See what needs your attention, keep track of committed orders and move your next purchase forward." />
      <QuickActions actions={[{ label: "New order", href: "/buyer/orders/new", primary: true }, { label: "Propose a deal", href: "/buyer/deals/new" }, { label: "Request a Sourcer", href: "/buyer/sourcing/new" }]} />
      <PendingDealsCard />
      <AttentionList title="Needs you" empty="Nothing needs you right now." rows={mine.map((o) => ({ id: o.id, title: o.itemSummary, subtitle: o.sellerName, step: nextStep(o, "buyer"), href: `/buyer/orders/${o.id}` }))} />
      <section aria-label="At a glance" className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <Stat label="Open orders" value={open.length} help="Not yet completed or closed" />
        <Stat label="Value of open orders" value={currencies.size > 1 ? "Mixed currencies" : money(open.reduce((t, o) => t + o.total, 0), ccy)} help="What you have committed on open orders" />
        <Stat label="Waiting on you" value={mine.length} tone={mine.length > 0 ? "warning" : undefined} help={unread > 0 ? `${unread} unread in your inbox` : "Your inbox is clear"} />
      </section>
      {unread > 0 && <p className="text-[13px]"><Link to="/buyer/inbox" className="font-medium text-primary hover:underline">Open your inbox ({unread} unread) →</Link></p>}
      {data.orders.length === 0 && <EmptyState icon={ShoppingCart} title="No orders yet" description="Tell TES what you need and sellers near you will respond." actionLabel="New order" onAction={() => navigate("/buyer/orders/new")} />}
    </div>
  );
}
