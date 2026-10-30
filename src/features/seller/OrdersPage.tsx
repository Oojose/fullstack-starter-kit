import { useQuery } from "@tanstack/react-query";
import { Tabs } from "@/components/ui/Tabs";
import { OrdersListPage } from "@/features/orders/pages";
import { SellerRequestsPage } from "./RequestsPage";
import { SellerShipmentsPage } from "./ShipmentsPage";
import { ordersRepository } from "@/lib/repositories";

/** One place for everything a seller is doing with orders: new requests to accept, the full order list, and what is out for delivery. (Was three separate menu items over the same orders.) */
export function SellerOrdersPage() {
  const requests = useQuery({ queryKey: ["requests"], queryFn: () => ordersRepository.listRequests() });
  return (
    <div className="space-y-4">
      <h1>Orders</h1>
      <Tabs label="Orders" tabs={[
        { id: "requests", label: "New requests", badge: requests.data?.length ?? 0, panel: <SellerRequestsPage embedded /> },
        { id: "all", label: "All orders", panel: <OrdersListPage embedded /> },
        { id: "shipping", label: "Out for delivery", panel: <SellerShipmentsPage embedded /> },
      ]} />
    </div>
  );
}
