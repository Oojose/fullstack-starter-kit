import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { supabase } from "@/lib/supabase";
import { pushToast } from "@/lib/toast-store";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ShieldCheck } from "lucide-react";
import { paymentsRepository } from "@/lib/repositories";
import { feeShares } from "@/lib/contract";
import { deliveryFeeSharesFunded } from "@/shared/escrowpayMultiPayee";
import type { FeePayer } from "@/types/domain";

export function TransporterPayoutPanel({
  orderId, role, isOnApp, deliveryFee, buyerId, sellerId, feePayer, orderStatus, transporterAssigned,
}: {
  orderId: string;
  role: "buyer" | "seller" | "agent";
  isOnApp: boolean;
  deliveryFee: number;
  orderStatus: string;
  transporterAssigned: boolean;
  buyerId: string;
  sellerId: string;
  feePayer: FeePayer;
}) {
  const query = useQuery({
    queryKey: ["payments", orderId],
    queryFn: () => paymentsRepository.listForOrder(orderId),
    enabled: deliveryFee > 0,
  });
  const qc = useQueryClient();
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const payerId = role === "buyer" ? buyerId : role === "seller" ? sellerId : "";
  const checkout = useMutation({
    mutationFn: async () => {
      if (!supabase) throw new Error("Payments are not configured.");
      const { data, error } = await supabase.functions.invoke("escrowpay-marketplace", {
        body: { action: "create_delivery_fee_checkout", orderId },
      });
      if (error) throw new Error(typeof data?.error === "string" ? data.error : error.message);
      if (typeof data?.checkoutUrl === "string" && data.checkoutUrl.startsWith("https://")) return data.checkoutUrl;
      if (data?.alreadyFunded || data?.notRequired) return null;
      throw new Error("EscrowPay did not return a valid delivery-fee checkout link.");
    },
    onSuccess: (url) => {
      setCheckoutUrl(url);
      void qc.invalidateQueries({ queryKey: ["payments", orderId] });
      if (url) pushToast("success", "EscrowPay checkout is ready. Complete the transporter-fee payment in the provider window.");
      else pushToast("success", "The transporter fee is already funded or not required.");
    },
    onError: (error: Error) => pushToast("error", error.message),
  });
  const rows = (query.data ?? []).filter((payment) => payment.payeeRole === "delivery_agent");
  const feeMinor = Math.round(deliveryFee * 100);
  const shares = feeShares(feeMinor, feePayer);
  const expected = [
    ...(shares.buyerMinor > 0 ? [{ payerId: buyerId, amountMinor: shares.buyerMinor }] : []),
    ...(shares.sellerMinor > 0 ? [{ payerId: sellerId, amountMinor: shares.sellerMinor }] : []),
  ];
  const myShare = expected.find((share) => share.payerId === payerId);
  const myPayment = rows.find((payment) => payment.payerId === payerId);
  const myShareFunded = Boolean(myShare && myPayment
    && myPayment.status !== "funding_review"
    && String(myPayment.providerStatus ?? "").toLowerCase() === "funded"
    && Math.round((Number(myPayment.providerFundedAmount ?? 0) + Number(myPayment.providerFundingFeeDeductedAmount ?? 0)) * 100) === Math.round(myPayment.amount * 100)
    && Number(myPayment.providerReleasedAmount ?? 0) === 0
    && Number(myPayment.providerRefundedAmount ?? 0) === 0);
  const allSharesFunded = !shares.platformMinor && deliveryFeeSharesFunded({
    feeMinor, payer: feePayer, buyerId, sellerId,
    payments: rows.map((payment) => ({
      payerId: payment.payerId ?? "", amount: payment.amount, payeeRole: payment.payeeRole, status: payment.status,
      providerLastStatus: payment.providerStatus, providerFundedAmount: payment.providerFundedAmount,
      providerFundingFeeDeductedAmount: payment.providerFundingFeeDeductedAmount,
      providerReleasedAmount: payment.providerReleasedAmount, providerRefundedAmount: payment.providerRefundedAmount,
    })),
  });
  const allSharesReleased = expected.length > 0 && expected.every((share) => rows.some((payment) =>
    payment.payerId === share.payerId && Math.round(payment.amount * 100) === share.amountMinor
      && (payment.status === "settled" || payment.providerSettlementStatus === "settled" || payment.providerStatus === "released")
  ));
  const refunded = rows.some((payment) => payment.status === "refunded" || ["refunded", "partially_refunded"].includes(String(payment.providerStatus ?? "").toLowerCase()));
  const fundingReview = rows.some((payment) => payment.status === "funding_review");
  const partiallyReleased = rows.some((payment) => payment.providerStatus === "partially_released")
    || (rows.some((payment) => payment.providerStatus === "released" || payment.status === "settled") && !allSharesReleased);
  const anyFunded = rows.some((payment) => ["funded", "partially_released", "released", "settled"].includes(String(payment.providerStatus ?? "").toLowerCase()) || payment.status === "settled");
  const partiallyFunded = anyFunded && !allSharesFunded;
  const held = allSharesFunded && !allSharesReleased;
  const noFeeDue = feeMinor === 0;
  const platformAbsorbed = shares.platformMinor > 0;
  const canPrepareCheckout = Boolean(
    myShare && !myShareFunded && role !== "agent" && isOnApp && transporterAssigned
    && !query.isLoading && !query.isError && !fundingReview && !refunded
    && ["FUNDED", "IN_FULFILLMENT"].includes(orderStatus) && !platformAbsorbed
  );

  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-body" aria-hidden="true" /><h3 className="text-[13.5px] font-medium">Transporter payment</h3></div>
        <StatusBadge tone={noFeeDue || allSharesReleased ? "success" : !isOnApp || platformAbsorbed || refunded ? "warning" : held || partiallyReleased ? "info" : "warning"}>
          {noFeeDue ? "No fee due" : !isOnApp ? "Off-platform" : platformAbsorbed ? "Unavailable" : fundingReview ? "Needs review" : refunded ? "Refunded" : allSharesReleased ? "Released" : partiallyReleased ? "Partially released" : held ? "Held in EscrowPay" : partiallyFunded ? "Partially funded" : "Awaiting funding"}
        </StatusBadge>
      </div>
      {query.isLoading ? (
        <p className="text-[12.5px] text-body">Checking provider payment status…</p>
      ) : query.isError ? (
        <p role="alert" className="text-[12.5px] text-danger">Transporter payment details could not be checked. No payout was initiated.</p>
      ) : noFeeDue ? (
        <p className="text-[12.5px] text-body">No delivery fee is due for this order. No transporter payment is required.</p>
      ) : !isOnApp ? (
        <p className="text-[12.5px] text-body">This transporter is not on TES. TES cannot verify or send a payment to an off-platform transporter. Do not make an off-platform transfer through TES.</p>
      ) : platformAbsorbed ? (
        <p className="text-[12.5px] text-body">Platform-funded delivery is not enabled. The buyer and seller must agree on a supported payer before shipping.</p>
      ) : fundingReview ? (
        <p className="text-[12.5px] text-body">A delivery-fee transaction needs provider reconciliation. Shipping remains blocked until the amount and provider status are verified.</p>
      ) : refunded ? (
        <p className="text-[12.5px] text-body">EscrowPay reports a delivery-fee refund. Do not ship until the order's payment and dispute state is reconciled.</p>
      ) : allSharesReleased ? (
        <p className="text-[12.5px] text-body">EscrowPay confirms that every delivery-fee share has been released.</p>
      ) : partiallyReleased ? (
        <p className="text-[12.5px] text-body">Part of the delivery-fee transaction has been released; any remaining amount stays subject to the order's receipt and dispute rules.</p>
      ) : held ? (
        <p className="text-[12.5px] text-body">All agreed delivery-fee shares are provider-confirmed and held until the order is accepted or a dispute is resolved.</p>
      ) : partiallyFunded ? (
        <p className="text-[12.5px] text-body">One or more delivery-fee shares are funded. The remaining payer must complete their EscrowPay checkout before shipping.</p>
      ) : role === "agent" ? (
        <p className="text-[12.5px] text-body">No funded delivery-fee transaction is recorded yet. The agreed payer must complete the in-app EscrowPay checkout before delivery can proceed.</p>
      ) : (
        <p className="text-[12.5px] text-body">The agreed delivery-fee shares must be funded in-app before the goods can ship. No off-platform payout will be initiated.</p>
      )}
      {canPrepareCheckout && (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-[12px] text-body">Your agreed delivery-fee share is ready for checkout. Test environment only; no live payment will be collected.</p>
          <Button size="sm" loading={checkout.isPending} disabled={checkout.isPending} onClick={() => checkout.mutate()}>
            {checkoutUrl ? "Refresh checkout link" : "Prepare EscrowPay checkout"}
          </Button>
          {checkoutUrl && <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center text-[13px] font-medium text-primary hover:underline">Open EscrowPay checkout</a>}
        </div>
      )}
      {role === "agent" && !allSharesFunded && !noFeeDue && <p className="text-[12px] text-body">The agreed payer must complete the EscrowPay checkout before shipping.</p>}
    </Card>
  );
}
