import { useQuery } from "@tanstack/react-query";
import { Truck, MapPin, PackageCheck, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { agentActivityRepository, type CheckinStatus } from "@/lib/repositories/activity";
import { useRealtimeInvalidate } from "@/lib/realtime/useRealtimeInvalidate";

const LABEL: Record<CheckinStatus, string> = {
  assigned: "Assigned to this order", heading_to_seller: "Heading to seller", at_seller: "At seller",
  picked_up: "Picked up goods", heading_to_buyer: "Heading to buyer", at_buyer: "At buyer", delivered: "Delivered", issue: "Reported an issue",
};
const ICON: Record<CheckinStatus, typeof Truck> = {
  assigned: MapPin, heading_to_seller: Truck, at_seller: MapPin, picked_up: PackageCheck,
  heading_to_buyer: Truck, at_buyer: MapPin, delivered: PackageCheck, issue: AlertTriangle,
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * The "seller (and buyer) can monitor agent movement" feature — a discrete status trail like
 * a delivery app's courier tracker, read-only here. Only renders when a transporter is actually
 * assigned to the order; otherwise there's nothing to monitor.
 */
export function AgentActivityTrail({ orderId }: { orderId: string }) {
  const { data, isLoading } = useQuery({ queryKey: ["checkins", orderId], queryFn: () => agentActivityRepository.listForOrder(orderId) });
  useRealtimeInvalidate({ table: "agent_checkins", filter: `order_id=eq.${orderId}`, queryKey: ["checkins", orderId] });

  if (isLoading) return <Skeleton className="h-24" />;
  if (!data || data.length === 0) return null;

  return (
    <Card className="space-y-3">
      <h2>Transporter activity</h2>
      <div className="space-y-2.5">
        {data.map((c) => {
          const Icon = ICON[c.status];
          return (
            <div key={c.id} className="flex items-start gap-2.5">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${c.status === "issue" ? "text-danger" : "text-primary"}`} />
              <div>
                <p className="text-[13.5px] font-medium">{LABEL[c.status]}</p>
                <p className="text-[12px] text-body">{formatTime(c.createdAt)}{c.note ? ` · ${c.note}` : ""}</p>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
