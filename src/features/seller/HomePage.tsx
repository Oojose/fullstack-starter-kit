import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { PackageSearch } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ServiceChargeNotice } from "@/components/ui/ServiceChargeNotice";
import { SkeletonCards } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { ordersRepository } from "@/lib/repositories";
import { broadcastsRepository } from "@/lib/repositories/broadcasts";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import { PendingDealsCard } from "@/features/communication/PendingDealsCard";
import { AttentionList, QuickActions, Stat, WorkspaceIntro } from "@/features/home/HomeParts";
import { isOpen, needsMyAction, nextStep } from "@/features/home/nextStep";
import { useRealtimeOrders } from "@/lib/realtime/hooks";

/** Seller home: requests you can accept right here, the other orders waiting on you, and three honest numbers. (Recent orders now live only on the Orders page.) */
export function SellerHomePage() {
  const qc = useQueryClient();
  useRealtimeOrders();
  const { data: requests, isLoading: loadingReq, refetch: reloadRequests } = useQuery({ queryKey: ["requests"], queryFn: () => ordersRepository.listRequests() });
  const { data: orders, isLoading: loadingOrders, refetch: reloadOrders } = useQuery({ queryKey: ["orders"], queryFn: () => ordersRepository.listForSeller() });

  const nearby = useQuery({ queryKey: ["broadcast-feed", "seller"], queryFn: () => broadcastsRepository.feed(), refetchInterval: 5000 });
  const nearbyOpen = nearby.data?.filter((i) => i.status === "open" && i.outcome === "notified").length ?? 0;

  const accept = useMutation({
    mutationFn: (id: string) => ordersRepository.accept(id),
    onSuccess: (order) => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", `Accepted — ${order.itemSummary}. The buyer can now pay; you'll be notified.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (loadingReq || loadingOrders) return <SkeletonCards />;
  if (!requests || !orders) return <ErrorState message="Your workspace couldn't load." onRetry={() => { void reloadRequests(); void reloadOrders(); }} />;

  const requestIds = new Set(requests.map((r) => r.id));
  const open = orders.filter(isOpen);
  const others = open.filter((o) => !requestIds.has(o.id) && needsMyAction(o, "seller"));
  const waiting = open.filter((o) => !requestIds.has(o.id) && !needsMyAction(o, "seller"));
  const currencies = new Set(open.map((o) => o.currency));

  return (
    <div className="space-y-6">
      <WorkspaceIntro eyebrow="SELLER WORKSPACE" title="Keep your business moving." description="Review incoming requests, follow active orders and stay on top of the work that needs you." />
      <QuickActions actions={[{ label: "Propose a deal", href: "/seller/deals/new", primary: true }, { label: "Request a Sourcer", href: "/seller/sourcing/new" }, { label: "What you sell", href: "/seller/settings/catalogue" }]} />
      <PendingDealsCard />
      <ServiceChargeNotice perspective="seller" />

      {nearbyOpen > 0 && (
        <Link to="/seller/orders?tab=nearby" className="block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <Card className="flex flex-wrap items-center justify-between gap-2 border-primary/40 bg-primary-subtle"><div><p className="text-[13.5px] font-semibold">{nearbyOpen} nearby {nearbyOpen === 1 ? "request" : "requests"} waiting</p><p className="text-[12.5px] text-body">First to accept gets the order.</p></div><span className="text-[13px] font-medium text-primary" aria-hidden>See them →</span></Card>
        </Link>
      )}

      <section aria-labelledby="req-h" className="space-y-2">
        <h2 id="req-h">New requests{requests.length > 0 && <span className="ml-2 text-[13px] font-medium text-primary">{requests.length}</span>}</h2>
        {requests.length === 0 ? (
          <EmptyState icon={PackageSearch} title="No new requests" description="When a buyer orders from you, it appears here to accept or decline." />
        ) : (
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0"><p className="truncate text-[13.5px] font-medium">{r.itemSummary}</p><p className="text-[12.5px] text-body">{r.buyerName} · {money(r.total, r.currency)}</p></div>
                  <div className="flex gap-2">
                    <Link to="/seller/orders?tab=requests"><Button variant="secondary">Review or decline</Button></Link>
                    <Button loading={accept.isPending && accept.variables === r.id} onClick={() => accept.mutate(r.id)}>Accept</Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {others.length > 0 && <AttentionList title="Also needs you" empty="" rows={others.map((o) => ({ id: o.id, title: o.itemSummary, subtitle: o.buyerName, step: nextStep(o, "seller"), href: `/seller/orders/${o.id}` }))} />}

      <section aria-label="At a glance" className="grid gap-3 sm:grid-cols-3">
        <Stat label="Open orders" value={open.length} help="Not yet completed or closed" />
        <Stat label="Value of open orders" value={currencies.size > 1 ? "Mixed currencies" : money(open.reduce((t, o) => t + o.total, 0), open[0]?.currency ?? "NGN")} help="Before fees; paid to your wallet when each order settles" />
        <Stat label="Waiting on others" value={waiting.length} help="Buyer, delivery or review" />
      </section>
    </div>
  );
}
