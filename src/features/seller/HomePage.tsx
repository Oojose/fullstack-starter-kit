import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { PackageSearch } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { PendingDealsCard } from "@/features/communication/PendingDealsCard";
import { pushToast } from "@/lib/toast-store";

export function SellerHomePage() {
  const qc = useQueryClient();
  const { data: requests, isLoading: loadingReq } = useQuery({ queryKey: ["requests"], queryFn: () => ordersRepository.listRequests() });
  const { data: orders, isLoading: loadingOrders } = useQuery({ queryKey: ["orders"], queryFn: () => ordersRepository.listForSeller() });

  const accept = useMutation({
    mutationFn: (id: string) => ordersRepository.accept(id),
    onSuccess: (order) => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", `Accepted — ${order.itemSummary}. The buyer can now deposit; you'll be notified.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (loadingReq || loadingOrders) return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (!requests || !orders) return null;

  const dueSoon = orders.filter((o) => o.status === "SHIPPED" || o.status === "DELIVERED_PENDING_REVIEW");
  const amountDue = dueSoon.reduce((s, o) => s + o.total, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1>Home</h1>
        <Link to="/seller/deals/new"><Button variant="secondary">Propose a deal</Button></Link>
      </div>

      <PendingDealsCard />

      <section aria-label="New requests">
        <h2 className="mb-2">New requests</h2>
        {requests.length === 0 ? (
          <EmptyState icon={PackageSearch} title="No new requests" description="Buyer order requests will land here for you to accept or decline." />
        ) : (
          <div className="space-y-2">
            {requests.map((r) => (
              <Card key={r.id} className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[13.5px] font-medium">{r.itemSummary}</p>
                  <p className="text-[12.5px] text-body">{r.buyerName} · {money(r.total, r.currency)}</p>
                </div>
                <div className="flex gap-2">
                  <Link to="/seller/requests"><Button variant="secondary">Review</Button></Link>
                  <Button loading={accept.isPending} onClick={() => accept.mutate(r.id)}>Accept</Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Snapshot" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><p className="text-meta uppercase text-body">Active orders</p><p className="text-[26px] font-semibold">{orders.length}</p></Card>
        <Card><p className="text-meta uppercase text-body">Amount due to you</p><p className="text-[26px] font-semibold">{money(amountDue, "NGN")}</p></Card>
        <Card><p className="text-meta uppercase text-body">On-time rate</p><p className="text-[26px] font-semibold">96%</p></Card>
        <Card><p className="text-meta uppercase text-body">Trust score</p><p className="text-[26px] font-semibold">92</p></Card>
      </section>

      <section>
        <h2 className="mb-2">Recent orders</h2>
        <div className="space-y-2">
          {orders.slice(0, 3).map((o) => (
            <Link key={o.id} to={`/seller/orders/${o.id}`}>
              <Card className="flex items-center justify-between hover:bg-canvas">
                <div><p className="text-[13.5px] font-medium">{o.itemSummary}</p><p className="text-[12.5px] text-body">{o.buyerName}</p></div>
                <StatusBadge tone="active">{o.status.replaceAll("_", " ").toLowerCase()}</StatusBadge>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
