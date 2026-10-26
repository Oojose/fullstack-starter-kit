import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import { contractSettlementClause, isInspectionActive, feeShareStatus } from "@/lib/contract";
import { toMinor } from "@/lib/settlement";
import type { Order, PaymentRail } from "@/types/domain";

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

/** Before funding only: each side opts in. The 24-hour hold applies ONLY if both agree — silence is never agreement. */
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
        <div><h2>Settlement terms</h2><p className="text-[12.5px] text-body">Choose before the deposit is made — the contract locks once the order is funded.</p></div>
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
      {mine && !theirs && <p className="text-[12.5px] text-body">Waiting for the {role === "buyer" ? "seller" : "buyer"}. Until they agree, funds release as soon as the buyer confirms receipt.</p>}
    </Card>
  );
}

const RAILS: { id: PaymentRail; label: string }[] = [{ id: "bank_transfer", label: "Bank transfer" }, { id: "card", label: "Card" }, { id: "mobile_money", label: "Mobile money" }];

/** Buyer owes a share of the delivery fee (buyer_pays / split) → it must be paid in before the goods can ship. */
export function FeeShareControl({ order, role }: { order: Order; role: "buyer" | "seller" }) {
  const refresh = useRefresh(order.id);
  const [rail, setRail] = useState<PaymentRail>("bank_transfer");
  const pay = useMutation({ mutationFn: () => ordersRepository.payFeeShare(order.id, rail), onSuccess: () => { refresh(); pushToast("success", "Delivery fee share paid — the seller can ship."); }, onError: (e: Error) => pushToast("error", errMsg(e)) });
  const s = feeShareStatus({ feeMinor: toMinor(order.deliveryFee ?? 0), payer: order.feePayer ?? "seller_pays", paidAt: order.feeSharePaidAt ?? null });
  if (s.status === "not_required" || !["FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK"].includes(order.status)) return null;
  if (s.status === "paid") return role === "buyer" ? <p className="rounded-control bg-success-subtle px-3 py-2 text-[13px] text-body">Your share of the delivery fee is paid.</p> : null;
  if (role === "seller") return <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">Waiting for the buyer to pay their share of the delivery fee ({money(s.dueMinor / 100, order.currency)}). You can ship once it's paid.</p>;
  return (
    <Card className="space-y-3">
      <h2>Pay your delivery fee share</h2>
      <p className="text-[13px] text-body">You owe {money(s.dueMinor / 100, order.currency)} of the delivery fee. The seller can't ship until it's paid. It's held in escrow with the rest of your payment.</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Payment method">
        {RAILS.map((r) => <button key={r.id} type="button" aria-pressed={rail === r.id} onClick={() => setRail(r.id)} className={`min-h-10 rounded-control border px-3 text-[13px] font-medium ${rail === r.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{r.label}</button>)}
      </div>
      <Button loading={pay.isPending} onClick={() => pay.mutate()}>Pay {money(s.dueMinor / 100, order.currency)}</Button>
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
