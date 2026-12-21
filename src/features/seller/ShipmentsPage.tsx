import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";

const NEXT_LABEL: Record<string, string> = { IN_FULFILLMENT: "Mark shipped", SHIPPED: "Mark delivered" };

/** Shipment updates and delivery evidence. */
export function SellerShipmentsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["orders"], queryFn: () => ordersRepository.listForSeller() });

  const advance = useMutation({
    // The order's current status decides which command to call, matching the button label.
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      status === "SHIPPED" ? ordersRepository.markDelivered(id) : ordersRepository.markShipped(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", "Shipment updated.");
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  const shipping = (data ?? []).filter((o) => ["SHIPPED", "IN_FULFILLMENT", "AT_RISK"].includes(o.status));
  

  return (
    <div className="space-y-5">
      {!embedded && <ScreenHeader eyebrow="SELLER WORKSPACE" title="Shipments" description="Track dispatched orders and record the next delivery milestone when it is ready." />}
      {isLoading && <SkeletonRows />}
      {isError && <ErrorState message="Your shipment queue could not load." onRetry={() => void refetch()} />}
      {!isLoading && !isError && data && shipping.length === 0 ? (
        <EmptyState icon={Truck} title="Nothing in transit" description="Orders you dispatch will show their shipment status here." />
      ) : (
        <div className="space-y-2">
          {shipping.map((o) => (
            <Card key={o.id} className="flex flex-wrap items-center justify-between gap-3 transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-subtle">
              <div><p className="text-[13.5px] font-medium">{o.itemSummary}</p><p className="text-[12.5px] text-body">To {o.buyerName} · due {o.deliveryDeadline}</p></div>
              <div className="flex items-center gap-2">
                <StatusBadge tone={o.riskState === "at_risk" ? "warning" : "active"}>{o.status.replaceAll("_", " ").toLowerCase()}</StatusBadge>
                {NEXT_LABEL[o.status] && (
                  <Button variant="secondary" loading={advance.isPending && advance.variables?.id === o.id} disabled={advance.isPending} onClick={() => advance.mutate({ id: o.id, status: o.status })}>{NEXT_LABEL[o.status]}</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
