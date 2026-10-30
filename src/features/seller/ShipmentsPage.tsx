import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";

const NEXT_LABEL: Record<string, string> = { IN_FULFILLMENT: "Mark shipped", SHIPPED: "Mark delivered" };

/** Shipment updates and delivery evidence. */
export function SellerShipmentsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["orders"], queryFn: () => ordersRepository.listForSeller() });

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

  if (isLoading || !data) return null;
  const shipping = data.filter((o) => ["SHIPPED", "IN_FULFILLMENT", "AT_RISK"].includes(o.status));

  return (
    <div className="space-y-4">
      {!embedded && <h1>Shipments</h1>}
      {shipping.length === 0 ? (
        <EmptyState icon={Truck} title="Nothing in transit" description="Orders you dispatch will show their shipment status here." />
      ) : (
        <div className="space-y-2">
          {shipping.map((o) => (
            <Card key={o.id} className="flex items-center justify-between">
              <div><p className="text-[13.5px] font-medium">{o.itemSummary}</p><p className="text-[12.5px] text-body">To {o.buyerName} · due {o.deliveryDeadline}</p></div>
              <div className="flex items-center gap-2">
                <StatusBadge tone={o.riskState === "at_risk" ? "warning" : "active"}>{o.status.replaceAll("_", " ").toLowerCase()}</StatusBadge>
                {NEXT_LABEL[o.status] && (
                  <Button variant="secondary" loading={advance.isPending} onClick={() => advance.mutate({ id: o.id, status: o.status })}>{NEXT_LABEL[o.status]}</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
