import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ShieldCheck } from "lucide-react";

/** Bank payouts are deliberately unavailable; never imply that a delivery can trigger an off-platform transfer. */
export function TransporterPayoutPanel({ orderId }: { orderId: string }) {
  void orderId;
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-body" aria-hidden="true" /><h3 className="text-[13.5px] font-medium">Transporter payment</h3></div>
        <StatusBadge tone="neutral">TES wallet</StatusBadge>
      </div>
      <p className="text-[12.5px] text-body">Delivery earnings are handled through the TES wallet and its existing settlement flow. Direct bank payout details are not collected or changed from an order.</p>
    </Card>
  );
}
