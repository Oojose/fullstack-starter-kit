import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ShieldCheck } from "lucide-react";

/** Off-platform managed accounts are disabled until their bank-payout workflow receives separate approval. */
export function ClaimAccountCard() {
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-body" aria-hidden="true" /><h2>Transporter payout account</h2></div>
        <StatusBadge tone="neutral">Not enabled</StatusBadge>
      </div>
      <p className="text-[13px] text-body">Transporter payouts are not enabled on this deployment. No bank details are collected or stored here.</p>
      <p className="rounded-control border border-border bg-canvas p-3 text-[12.5px] text-body">A separate EscrowPay delivery transaction and a verified payout destination are required before a transporter payout can be initiated. No payout is initiated from this screen.</p>
    </Card>
  );
}
