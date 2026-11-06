import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Navigation, Truck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { logisticsRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRole } from "@/app/RoleContext";
import type { Order } from "@/types/domain";

const NEXT: Record<string, { to: string; label: string }> = { assigned: { to: "picked_up", label: "I've collected the goods" }, picked_up: { to: "in_transit", label: "I'm on my way" }, in_transit: { to: "arrived", label: "I've arrived" } };
const LABEL: Record<string, string> = { assigned: "Assigned", picked_up: "Collected", in_transit: "On the way", arrived: "Arrived", delivered: "Delivered", cancelled: "Cancelled" };

/** A rough position plot, not a street map: it shows the last shared position against the destination so people can see whether the delivery is getting closer. */
function PositionPlot({ last, dest }: { last: { lat: number; lng: number }; dest?: { lat: number; lng: number } | null }) {
  const pts = [last, ...(dest ? [dest] : [])];
  const minLat = Math.min(...pts.map((p) => p.lat)), maxLat = Math.max(...pts.map((p) => p.lat)), minLng = Math.min(...pts.map((p) => p.lng)), maxLng = Math.max(...pts.map((p) => p.lng));
  const padLat = Math.max((maxLat - minLat) * 0.25, 0.002), padLng = Math.max((maxLng - minLng) * 0.25, 0.002);
  const x = (lng: number) => 20 + ((lng - (minLng - padLng)) / (maxLng - minLng + 2 * padLng)) * 260;
  const y = (lat: number) => 130 - ((lat - (minLat - padLat)) / (maxLat - minLat + 2 * padLat)) * 110;
  return (
    <svg viewBox="0 0 300 150" role="img" aria-label="Approximate position of the delivery relative to the destination" className="h-40 w-full rounded-control border border-border bg-canvas">
      {dest && <><line x1={x(last.lng)} y1={y(last.lat)} x2={x(dest.lng)} y2={y(dest.lat)} className="stroke-body" strokeDasharray="4 4" /><rect x={x(dest.lng) - 6} y={y(dest.lat) - 6} width="12" height="12" className="fill-ink" /><text x={x(dest.lng) + 10} y={y(dest.lat) + 4} fontSize="11" className="fill-body">Destination</text></>}
      <circle cx={x(last.lng)} cy={y(last.lat)} r="7" className="fill-primary stroke-surface" strokeWidth="2" /><text x={x(last.lng) + 11} y={y(last.lat) + 4} fontSize="11" className="fill-body">Delivery</text>
    </svg>
  );
}

export function TrackingPanel({ order, role }: { order: Order; role: "buyer" | "seller" | "agent" }) {
  const { userId } = useRole();
  const qc = useQueryClient();
  const viewer = role === "agent" ? "transporter" : role;
  const isMyDelivery = role === "agent" && order.agentId === userId;
  const relevant = ["FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK", "DELIVERED_PENDING_REVIEW"].includes(order.status);
  const { data } = useQuery({ queryKey: ["shipment", order.id, viewer], queryFn: () => logisticsRepository.view(order.id, viewer), enabled: relevant, refetchInterval: 20_000 });
  const [sharing, setSharing] = useState(false);
  const watchId = useRef<number | null>(null); const lastSent = useRef(0);
  const refresh = () => qc.invalidateQueries({ queryKey: ["shipment", order.id] });
  const start = useMutation({ mutationFn: () => logisticsRepository.start(order.id, { origin: undefined, dest: order.deliveryLat != null && order.deliveryLng != null ? { lat: order.deliveryLat, lng: order.deliveryLng } : undefined }), onSuccess: refresh, onError: (e: Error) => pushToast("error", e.message) });
  const advance = useMutation({ mutationFn: (to: string) => logisticsRepository.setStatus(data!.shipment_id!, to), onSuccess: refresh, onError: (e: Error) => pushToast("error", e.message) });

  useEffect(() => () => { if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); }, []);
  const toggleShare = () => {
    if (sharing) { if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); watchId.current = null; setSharing(false); return; }
    if (!("geolocation" in navigator)) { pushToast("error", "This device can't share its location."); return; }
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => { const t = Date.now(); if (t - lastSent.current < 15_000 || !data?.shipment_id) return; lastSent.current = t; logisticsRepository.sendPoint(data.shipment_id, { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }).then(refresh).catch(() => { /* try again on the next fix */ }); },
      (err) => { pushToast("error", err.code === err.PERMISSION_DENIED ? "Location is blocked for this site. Allow it in your browser settings to share your position." : "Couldn't read your location."); setSharing(false); },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 });
    setSharing(true);
  };

  if (!relevant) return null;
  const hasShipment = data && data.tracking !== "none";
  if (!hasShipment && !isMyDelivery) return null;
  const next = data?.status ? NEXT[data.status] : undefined;
  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-2"><Truck className="h-4 w-4 text-primary" aria-hidden /><h2 className="text-[15px]">Delivery tracking</h2>{data?.status && <StatusBadge tone={data.status === "arrived" ? "success" : "active"}>{LABEL[data.status] ?? data.status}</StatusBadge>}</div>
      {!hasShipment && isMyDelivery && (
        <div className="space-y-2"><p className="text-[13px] text-body">Start tracking when you're ready to collect. Your position is shared only with the buyer, only while you're delivering, and is deleted after the retention period.</p><Button loading={start.isPending} onClick={() => start.mutate()}>Start tracking</Button></div>
      )}
      {hasShipment && data.events && data.events.length > 0 && (
        <ol className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-body">{data.events.map((e) => <li key={e.kind}><span className="font-medium text-ink">{LABEL[e.kind] ?? e.kind}</span> · {new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</li>)}</ol>
      )}
      {hasShipment && role === "seller" && <p className="text-[13px] text-body">You can see progress here. The live position is shared with the buyer and the transporter only.</p>}
      {hasShipment && role !== "seller" && (data.last_location
        ? <div className="space-y-1"><PositionPlot last={data.last_location} dest={data.dest} /><p className="flex items-center gap-1.5 text-[12.5px] text-body"><MapPin className="h-3.5 w-3.5" aria-hidden />Last shared {new Date(data.last_location.recorded_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{data.last_location.accuracy_m ? ` · accurate to about ${Math.round(data.last_location.accuracy_m)} m` : ""}. Approximate position, not a street map.</p></div>
        : data.status && ["picked_up", "in_transit", "arrived"].includes(data.status) ? <p className="text-[13px] text-body">No location has been shared yet. The transporter can still update the status.</p> : null)}
      {data?.stale && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px] text-body">We haven't had a location update for a while. This can happen with a weak signal. Our team is notified if it continues.</p>}
      {isMyDelivery && hasShipment && (
        <div className="flex flex-wrap gap-2">
          {next && <Button loading={advance.isPending} onClick={() => advance.mutate(next.to)}>{next.label}</Button>}
          {["picked_up", "in_transit"].includes(data.status ?? "") && <Button variant={sharing ? "destructive" : "secondary"} onClick={toggleShare}><Navigation className="h-4 w-4" aria-hidden />{sharing ? "Stop sharing location" : "Share my location"}</Button>}
        </div>
      )}
    </Card>
  );
}
