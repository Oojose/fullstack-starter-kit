import { useQuery } from "@tanstack/react-query";
import { Tabs } from "@/components/ui/Tabs";
import { OrdersListPage } from "@/features/orders/pages";
import { BuyerRequestsPanel } from "@/features/broadcast/BuyerRequestsPanel";
import { NewRequestPage } from "@/features/broadcast/NewRequestPage";
import { CreateOrderPage } from "./CreateOrderPage";
import { broadcastsRepository } from "@/lib/repositories/broadcasts";
import { useSearchParams } from "@/lib/router-compat";

/** Buyer Orders: your orders, plus the requests you've broadcast that are still waiting for a seller. */
export function BuyerOrdersPage() {
  const open = useQuery({ queryKey: ["my-broadcasts"], queryFn: () => broadcastsRepository.mine(), refetchInterval: 8000 });
  const waiting = open.data?.filter((b) => b.status === "open" || b.status === "claimed" && !b.orderId).length ?? 0;
  return (
    <div className="space-y-4">
      <h1>Orders</h1>
      <Tabs label="Orders" tabs={[
        { id: "orders", label: "My orders", panel: <OrdersListPage embedded /> },
        { id: "requests", label: "Open requests", badge: waiting, panel: <BuyerRequestsPanel /> },
      ]} />
    </div>
  );
}

/** "New order": broadcast to sellers nearby by default; a specific seller (?seller=…) goes straight to a direct order. */
export function NewOrderRoute() {
  const [params] = useSearchParams();
  return params.get("seller") ? <CreateOrderPage /> : <NewRequestPage />;
}
