import { useState } from "react";
import { useIdempotencyKey } from "@/lib/useIdempotencyKey";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ordersRepository, paymentsRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import { contractSettlementClause, isInspectionActive, feeShares } from "@/lib/contract";
import { deliveryFeeSharesFunded } from "@/shared/escrowpayMultiPayee";
import { toMinor } from "@/lib/settlement";
import type { Order } from "@/types/domain";

const errMsg = (e: Error) => e.message;
function useRefresh(orderId: string) {
  const qc = useQueryClient();
  return () => { qc.invalidateQueries({ queryKey: ["order", orderId] }); qc.invalidateQueries({ queryKey: ["orders"] }); qc.invalidateQueries({ queryKey: ["payments"] }); qc.invalidateQueries({ queryKey: ["notifications"] }); };
}
export const inspectionActive = (o: Order) => isInspectionActive({ buyerAgreedAt: o.inspectionBuyerAgreedAt ?? null, sellerAgreedAt: o.inspectionSellerAgreedAt ?? null });

/** The settlement clause, verbatim, so nobody is surprised about when money moves. */
export function ContractClause({ order }: { order: Order }) {
  const c = contractSettlementClause(inspectionActive(order));
  return (
    <Card className="space-y-1">
      <p className="text-[13px] font-semibold">{c.title}</p>
      <p className="text-[13px] text-body">{c.body}</p>
    </Card>
  );
}

/** Before payment only: each side opts in. The provider-managed 24-hour hold applies ONLY if both agree — silence is never agreement. */
export function InspectionAgreementCard({ order, role }: { order: Order; role: "buyer" | "seller" }) {
  const refresh = useRefresh(order.id);
  const mine = role === "buyer" ? order.inspectionBuyerAgreedAt : order.inspectionSellerAgreedAt;
  const theirs = role === "buyer" ? order.inspectionSellerAgreedAt : order.inspectionBuyerAgreedAt;
  const active = inspectionActive(order);
  const agree = useMutation({
    mutationFn: (v: boolean) => ordersRepository.agreeInspection(order.id, v),
    onSuccess: (r, v) => { refresh(); pushToast("success", v ? (r.inspectionActive ? "Both agreed — the 24-hour inspection period is on." : "Agreed. It applies only if the other side agrees too.") : "Agreement withdrawn."); },
    onError: (e: Error) => pushToast("error", errMsg(e)),
  });
  const c = contractSettlementClause(active);
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div><h2>Settlement terms</h2><p className="text-[12.5px] text-body">Choose before payment is made — the terms lock once the provider confirms payment.</p></div>
        <StatusBadge tone={active ? "success" : "info"}>{active ? "24h inspection ON" : "Immediate settlement"}</StatusBadge>
      </div>
      <p className="text-[13px]"><b>{c.title}.</b> <span className="text-body">{c.body}</span></p>
      <div className="grid gap-2 text-[13px] sm:grid-cols-2">
        <p><span className="text-body">You: </span>{mine ? "agreed to a 24-hour inspection" : "not requested"}</p>
        <p><span className="text-body">{role === "buyer" ? "Seller" : "Buyer"}: </span>{theirs ? "agreed to a 24-hour inspection" : "not requested"}</p>
      </div>
      {mine
        ? <Button variant="secondary" loading={agree.isPending} onClick={() => agree.mutate(false)}>Withdraw my agreement</Button>
        : <Button variant="secondary" loading={agree.isPending} onClick={() => agree.mutate(true)}>Agree to a 24-hour inspection period</Button>}
      {mine && !theirs && <p className="text-[12.5px] text-body">Waiting for the {role === "buyer" ? "seller" : "buyer"}. Until they agree, in live mode the payment provider releases the order payment as soon as the buyer confirms receipt.</p>}
    </Card>
  );
}

/** Each non-zero delivery-fee share is funded separately by the agreed payer before shipping. */
export function FeeShareControl({ order, role, userId, transporterClaimed, transporterStatusLoading }: { order: Order; role: "buyer" | "seller"; userId: string; transporterClaimed: boolean; transporterStatusLoading: boolean }) {
  const feeMinor = toMinor(order.deliveryFee ?? 0);
  const payer = order.feePayer ?? "seller_pays";
  const shares = feeShares(feeMinor, payer);
  const dueMinor = role === "buyer" ? shares.buyerMinor : shares.sellerMinor;
  const transporterAgreed = order.deliverySelectionMode !== "buyer_seller_agree"
    || (order.deliveryAgentAgreedByBuyer && order.deliveryAgentAgreedBySeller);
  const transporterReady = Boolean(order.agentId) && transporterAgreed;
  const payments = useQuery({
    queryKey: ["payments", order.id],
    queryFn: () => paymentsRepository.listForOrder(order.id),
    enabled: feeMinor > 0,
  });
  const deliveryPayments = (payments.data ?? []).filter((p) => p.payeeRole === "delivery_agent");
  const allSharesFunded = deliveryFeeSharesFunded({
    feeMinor, payer, buyerId: order.buyerId, sellerId: order.sellerId, deliveryAgentId: order.agentId ?? "",
    payments: deliveryPayments.map((p) => ({
      payerId: p.payerId ?? "", payeeId: p.payeeId ?? "", providerFeePayer: p.providerFeePayer, amount: p.amount, payeeRole: p.payeeRole, status: p.status,
      providerLastStatus: p.providerStatus, providerFundedAmount: p.providerFundedAmount,
      providerFundingFeeDeductedAmount: p.providerFundingFeeDeductedAmount,
      providerReleasedAmount: p.providerReleasedAmount, providerRefundedAmount: p.providerRefundedAmount,
    })),
  });
  const ownPayment = deliveryPayments.find((p) => p.payerId === userId);
  const ownFunded = Boolean(ownPayment && (
    String(ownPayment.providerStatus ?? "").toLowerCase() === "funded"
    && ownPayment.status !== "funding_review"
    && Number(ownPayment.providerFundingFeeDeductedAmount ?? 0) === 0
    && Number(ownPayment.providerFundedAmount ?? 0) === ownPayment.amount
    && Number(ownPayment.providerReleasedAmount ?? 0) === 0
    && Number(ownPayment.providerRefundedAmount ?? 0) === 0
  ));
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const key = useIdempotencyKey();
  const refresh = useRefresh(order.id);
  const pay = useMutation<{ checkoutUrl?: string; amountMinor: number; alreadyFunded?: boolean; notRequired?: boolean }, Error, void>({
    mutationFn: () => ordersRepository.payFeeShare(order.id, key.current()),
    onSuccess: (result) => { key.renew(); if (result.checkoutUrl) setCheckoutUrl(result.checkoutUrl); else pushToast("success", "Your delivery-fee share is already funded."); refresh(); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (feeMinor === 0 || !["FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK"].includes(order.status)) return null;
  if (!transporterReady) return (
    <Card className="space-y-2">
      <h2>Delivery fee payment</h2>
      <p className="text-[13px] text-body">{order.agentId ? "Both parties must agree to the selected transporter before payment can begin." : "The selected transporter must accept the delivery assignment before payment can begin."}</p>
    </Card>
  );
  if (transporterStatusLoading) return <Card className="space-y-2"><h2>Delivery fee payment</h2><p className="text-[13px] text-body">Checking the transporter's TES account status…</p></Card>;
  if (!transporterClaimed) return <Card className="space-y-2"><h2>Delivery fee payment unavailable</h2><p className="text-[13px] text-body">The selected transporter has not claimed an active TES account. Choose an active TES transporter before using in-app delivery-fee payment.</p></Card>;
  if (shares.platformMinor > 0) return (
    <Card className="space-y-2">
      <h2>Delivery fee payment unavailable</h2>
      <p className="text-[13px] text-body">TES-funded delivery is not enabled. The buyer and seller must agree on who pays this fee before shipping.</p>
    </Card>
  );
  if (allSharesFunded) return <p className="rounded-control bg-success-subtle px-3 py-2 text-[13px] text-body">All required delivery-fee shares are provider-confirmed and held for settlement.</p>;
  if (ownFunded) return <p className="rounded-control bg-success-subtle px-3 py-2 text-[13px] text-body">Your delivery-fee share is provider-confirmed and held until delivery is accepted.</p>;
  const providerAttemptFailed = Boolean(ownPayment && (["expired", "cancelled", "failed", "refunded", "overpaid", "partially_refunded"].includes(String(ownPayment.providerStatus ?? "").toLowerCase()) || ownPayment.status === "failed" || ownPayment.status === "refunded" || ownPayment.status === "funding_review"));
  if (providerAttemptFailed) return <Card className="space-y-2"><h2>Delivery-fee payment needs review</h2><p className="text-[13px] text-body">This provider transaction cannot be reused. Contact support for reconciliation before starting another payment. Do not make a manual transfer.</p></Card>;
  if (dueMinor === 0) return (
    <Card className="space-y-2">
      <h2>Delivery fee</h2>
      <p className="text-[13px] text-body">The {role === "buyer" ? "seller" : "buyer"} is responsible for the delivery-fee payment.</p>
      {payments.isError && <p role="alert" className="text-[12px] text-danger">Payment status could not be checked. No delivery-fee payment was changed.</p>}
    </Card>
  );

  return (
    <Card className="space-y-3">
      <div>
        <h2>Delivery fee payment</h2>
        <p className="text-[13px] text-body">Your agreed share is {money(dueMinor / 100, order.currency)}. It must be confirmed by EscrowPay before the goods can ship.</p>
      </div>
      {payments.isError && <p role="alert" className="text-[12px] text-danger">Your payment status could not be checked. Retry before starting another checkout.</p>}
      <Button loading={pay.isPending} disabled={pay.isPending || payments.isError || payments.isLoading} onClick={() => pay.mutate()}>
        Prepare delivery-fee checkout
      </Button>
      {checkoutUrl && <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex text-[13px] font-medium text-primary hover:underline">Open EscrowPay checkout</a>}
    </Card>
  );
}

/** Buyer: the one-time code to read to the transporter — only when the goods are in hand. */
export function HandoverCodeCard({ order }: { order: Order }) {
  return (
    <Card className="space-y-2">
      <h2>Your handover code</h2>
      {order.handoverOtp
        ? <p aria-label={`Handover code ${order.handoverOtp.split("").join(" ")}`} className="font-mono text-[28px] font-semibold tracking-[0.3em] text-ink">{order.handoverOtp}</p>
        : <p className="text-[13px] text-body">Your handover code was sent to you in your inbox when the order shipped.</p>}
      <p className="text-[12.5px] text-body">Give this code to the transporter <b>only when you have the goods in your hands</b>. They can't record the delivery without it.</p>
    </Card>
  );
}
