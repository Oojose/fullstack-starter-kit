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
        <StatusBadge tone="warning">Not enabled</StatusBadge>
      </div>
      <p className="text-[12.5px] text-body">TES wallet payouts have been retired. A transporter can be paid only after a separate EscrowPay delivery transaction and verified payout destination are configured. No transporter payout is initiated from this order at present.</p>
    </Card>
  );
}
