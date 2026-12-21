import { useQuery } from "@tanstack/react-query";
import { Tabs } from "@/components/ui/Tabs";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { OrdersListPage } from "@/features/orders/pages";
import { SellerRequestsPage } from "./RequestsPage";
import { SellerShipmentsPage } from "./ShipmentsPage";
import { ordersRepository } from "@/lib/repositories";
import { broadcastsRepository } from "@/lib/repositories/broadcasts";
import { NearbyFeed } from "@/features/broadcast/NearbyFeed";

/** One place for everything a seller is doing with orders: new requests to accept, the full order list, and what is out for delivery. (Was three separate menu items over the same orders.) */
export function SellerOrdersPage() {
  const requests = useQuery({ queryKey: ["requests"], queryFn: () => ordersRepository.listRequests() });
  const nearby = useQuery({ queryKey: ["broadcast-feed", "seller"], queryFn: () => broadcastsRepository.feed(), refetchInterval: 5000 });
  const nearbyOpen = nearby.data?.filter((i) => i.status === "open" && i.outcome === "notified").length ?? 0;
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="SELLER WORKSPACE" title="Orders" description="Review new requests, keep an eye on nearby demand and follow every order through delivery." />
      <Tabs label="Orders" tabs={[
        { id: "requests", label: "New requests", badge: requests.data?.length ?? 0, panel: <SellerRequestsPage embedded /> },
        { id: "nearby", label: "Nearby requests", badge: nearbyOpen, panel: <NearbyFeed /> },
        { id: "all", label: "All orders", panel: <OrdersListPage embedded /> },
        { id: "shipping", label: "Out for delivery", panel: <SellerShipmentsPage embedded /> },
      ]} />
    </div>
  );
}
