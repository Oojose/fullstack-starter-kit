import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ShieldCheck } from "lucide-react";
import { paymentsRepository } from "@/lib/repositories";

export function TransporterPayoutPanel({
  orderId, role, userId, isOnApp, deliveryFee, feeSharePaidAt,
}: {
  orderId: string;
  role: "buyer" | "seller" | "agent";
  userId: string;
  isOnApp: boolean;
  deliveryFee: number;
  feeSharePaidAt?: string | null;
}) {
  const query = useQuery({
    queryKey: ["payments", orderId],
    queryFn: () => paymentsRepository.listForOrder(orderId),
    enabled: deliveryFee > 0,
  });
  const rows = (query.data ?? []).filter((payment) => payment.payeeRole === "delivery_agent");
  const mine = rows.filter((payment) => payment.payeeId === userId || payment.payerId === userId);
  const providerStatuses = mine.map((payment) => String(payment.providerStatus ?? "").toLowerCase());
  const held = providerStatuses.includes("funded") || Boolean(feeSharePaidAt);
  const partiallyReleased = providerStatuses.includes("partially_released");
  const released = mine.some((payment) => payment.status === "settled" || payment.providerSettlementStatus === "settled") || providerStatuses.includes("released");
  const refunded = mine.some((payment) => payment.status === "refunded") || providerStatuses.includes("refunded");
  const noFeeDue = !Number.isFinite(deliveryFee) || deliveryFee <= 0;

  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-body" aria-hidden="true" /><h3 className="text-[13.5px] font-medium">Transporter payment</h3></div>
        <StatusBadge tone={noFeeDue || released ? "success" : refunded || !isOnApp ? "warning" : held || partiallyReleased ? "info" : "warning"}>{noFeeDue ? "No fee due" : !isOnApp ? "Off-platform" : refunded ? "Refunded" : released ? "Released" : partiallyReleased ? "Partially released" : held ? "Held in EscrowPay" : "Awaiting funding"}</StatusBadge>
      </div>
      {query.isLoading ? (
        <p className="text-[12.5px] text-body">Checking provider payment status…</p>
      ) : query.isError ? (
        <p role="alert" className="text-[12.5px] text-danger">Transporter payment details could not be checked. No payout was initiated.</p>
      ) : noFeeDue ? (
        <p className="text-[12.5px] text-body">No delivery fee is due for this order. No transporter payment is required.</p>
      ) : !isOnApp ? (
        <p className="text-[12.5px] text-body">This transporter is not on TES. TES cannot verify or send a payment to an off-platform transporter. Do not make an off-platform transfer through TES.</p>
      ) : refunded ? (
        <p className="text-[12.5px] text-body">The provider reports this delivery-fee transaction as refunded. The order cannot proceed until the dispute or refund state is reconciled.</p>
      ) : released ? (
        <p className="text-[12.5px] text-body">EscrowPay confirms that the delivery-fee transaction has been released.</p>
      ) : partiallyReleased ? (
        <p className="text-[12.5px] text-body">Part of the delivery-fee transaction has been released; any remaining amount stays subject to the order's receipt and dispute rules.</p>
      ) : role === "agent" ? (
        held
          ? <p className="text-[12.5px] text-body">Your delivery-fee transaction is held by EscrowPay. Release is controlled by the order's receipt and dispute rules.</p>
          : <p className="text-[12.5px] text-body">No funded delivery-fee transaction is recorded yet. The agreed payer must complete the in-app EscrowPay checkout before delivery can proceed.</p>
      ) : (
        held
          ? <p className="text-[12.5px] text-body">The agreed delivery-fee shares are provider-confirmed and held until the order is accepted or a dispute is resolved.</p>
          : <p className="text-[12.5px] text-body">The delivery-fee transaction must be funded in-app before the goods can ship. No off-platform payout will be initiated.</p>
      )}
    </Card>
  );
}
