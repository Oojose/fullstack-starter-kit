import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Package, Clock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Link } from "@/lib/router-compat";
import { deliveryRepository, ordersRepository } from "@/lib/repositories";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";

/** docs/JOURNEYS.md Stage 4 — distinct from Deals (brokering). This is the fulfillment
 *  queue: jobs TES has matched to this transporter by city + vehicle + availability. */
export function AgentDeliveriesPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["delivery-offers"], queryFn: () => deliveryRepository.listOffers() });

  const { data: mine } = useQuery({ queryKey: ["orders", "agent"], queryFn: () => ordersRepository.listForAgent() });
  const active = (mine ?? []).filter((o) => ["IN_FULFILLMENT", "SHIPPED", "DELIVERED_PENDING_REVIEW"].includes(o.status));

  const accept = useMutation({
    mutationFn: (orderId: string) => deliveryRepository.accept(orderId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["delivery-offers"] }); qc.invalidateQueries({ queryKey: ["orders"] }); pushToast("success", "Delivery accepted — you're assigned."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const decline = useMutation({
    mutationFn: (orderId: string) => deliveryRepository.decline(orderId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["delivery-offers"] }); pushToast("info", "Declined."); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <div className="space-y-6">
      <ScreenHeader eyebrow="TRANSPORTER WORKSPACE" title="Deliveries" description="Accept matched jobs, follow active handovers and keep the buyer informed at every step." />
      {active.length > 0 && (
        <section aria-label="My active deliveries" className="space-y-2">
          <h2>My active deliveries</h2>
          {active.map((o) => (
            <Link key={o.id} to={`/transporter/orders/${o.id}`} className="block">
              <Card className="flex items-center justify-between gap-3 hover:bg-canvas">
                <div><p className="text-[13.5px] font-medium">{o.itemSummary}</p><p className="text-[12.5px] text-body">{o.deliveryCity ? `To ${o.deliveryCity}` : "Delivery"}{o.deliveryFee != null ? ` · ${money(o.deliveryFee, o.currency)}` : ""}</p></div>
                <StatusBadge tone={o.status === "SHIPPED" ? "info" : "pending"}>{o.status === "IN_FULFILLMENT" ? "pick up" : o.status === "SHIPPED" ? "hand over" : "awaiting buyer"}</StatusBadge>
              </Card>
            </Link>
          ))}
        </section>
      )}
      {isLoading && <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-20" />)}</div>}
      {data && data.length === 0 && (
        <EmptyState icon={Package} title="No delivery offers right now" description="Jobs matching your vehicle type and service city will appear here. Make sure you're set to available in Settings." />
      )}
      {data && data.length > 0 && (
        <div className="space-y-2">
          {data.map((o) => (
            <Card key={o.orderId} className="space-y-3 transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-subtle">
              <div className="mb-2 flex items-start justify-between">
                <p className="font-medium">{o.itemSummary}</p>
                {o.deliveryFee != null && <p className="font-medium text-success">{money(o.deliveryFee, "NGN")}</p>}
              </div>
              <p className="mb-1 text-[13px] text-body">{o.pickupCity ?? "Pickup city unknown"} → {o.deliveryCity ?? "Delivery city unknown"}</p>
              {o.expiresAt && <p className="mb-1 text-[12.5px] text-warning">Respond by {new Date(o.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} — then it passes to the next transporter.</p>}
              {o.distanceKm != null && (
                <p className="mb-3 flex items-center gap-1 text-[12.5px] text-body">
                  <Clock className="h-3.5 w-3.5" />
                  {o.distanceKm} km {o.estimatedMinutes != null ? `· ~${o.estimatedMinutes} min` : "· ETA to be negotiated"}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="secondary" loading={decline.isPending} onClick={() => decline.mutate(o.orderId)}>Decline</Button>
                <Button loading={accept.isPending} onClick={() => accept.mutate(o.orderId)}>Accept delivery</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
