import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { DeliveryPicker, selectionComplete, type Selection } from "@/features/orders/DeliveryPicker";
import type { Order } from "@/types/domain";

function useRefresh(orderId: string) {
  const qc = useQueryClient();
  return () => { qc.invalidateQueries({ queryKey: ["order", orderId] }); qc.invalidateQueries({ queryKey: ["orders"] }); qc.invalidateQueries({ queryKey: ["delivery-candidates"] }); };
}

/** Buyer: the seller proposed a transporter (mode "buyer & seller agree"). Nothing is offered to the transporter until you agree. */
export function AgreeAgentPanel({ order }: { order: Order }) {
  const refresh = useRefresh(order.id);
  const answer = useMutation({
    mutationFn: (agree: boolean) => ordersRepository.agreeDeliveryAgent(order.id, agree),
    onSuccess: (r) => { refresh(); pushToast("success", r.outcome === "offered" ? "You agreed. The transporter has been offered the job." : "You declined. The seller will choose another transporter."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <Card className="space-y-3">
      <h2>Agree on the transporter</h2>
      <p className="text-[13px] text-body">The seller proposed <b className="text-ink">{order.selectedDeliveryAgentName ?? "a transporter"}</b> to deliver your order. The job is only offered to them once you both agree.</p>
      <div className="flex flex-wrap gap-2"><Button loading={answer.isPending} onClick={() => answer.mutate(true)}>Agree</Button><Button variant="secondary" disabled={answer.isPending} onClick={() => answer.mutate(false)}>Decline</Button></div>
    </Card>
  );
}

/** Seller: choose (or change) the transporter while the order is funded and nobody has taken it. The server refuses once an offer is live or accepted. */
export function ChooseAgentPanel({ order }: { order: Order }) {
  const refresh = useRefresh(order.id);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Selection>({ mode: "seller_selects", agentId: null });
  const waitingOnBuyer = order.deliverySelectionMode === "buyer_seller_agree" && order.selectedDeliveryAgentId && !order.deliveryAgentAgreedByBuyer;
  const assign = useMutation({
    mutationFn: () => ordersRepository.selectDeliveryAgent(order.id, { mode: sel.mode, agentId: sel.agentId }),
    onSuccess: () => { refresh(); setOpen(false); pushToast("success", sel.mode === "buyer_seller_agree" ? "Proposed — the buyer has been asked to agree." : "Done — the delivery job has been offered."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (!order.deliveryMode) return null;
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div><h2>Transporter</h2>
          <p className="text-[12.5px] text-body">{waitingOnBuyer ? `You proposed ${order.selectedDeliveryAgentName}. Waiting for the buyer to agree.` : order.selectedDeliveryAgentName ? `${order.selectedDeliveryAgentName} was offered the job.` : "Looking for a transporter. If nobody takes it, choose one yourself."}</p></div>
        <Button variant="ghost" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? "Close" : "Choose or change"}</Button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-border pt-3">
          <DeliveryPicker orderId={order.id} deliveryMode={order.deliveryMode} value={sel} onChange={setSel} />
          <Button loading={assign.isPending} disabled={!selectionComplete(sel)} onClick={() => assign.mutate()}>{sel.mode === "buyer_seller_agree" ? "Propose to the buyer" : "Offer the job"}</Button>
        </div>
      )}
    </Card>
  );
}
