import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ordersRepository, transportersRepository } from "@/lib/repositories";
import { Link } from "@/lib/router-compat";
import { transporterBadge } from "@/features/transporters/helpers";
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

/** Seller: use a transporter from YOUR list — someone you know and trust, on TES or not. No area or vehicle screening: you vouch for them. */
function KnownTransporterChooser({ order, onDone }: { order: Order; onDone: () => void }) {
  const refresh = useRefresh(order.id);
  const list = useQuery({ queryKey: ["my-transporters"], queryFn: () => transportersRepository.mine() });
  const [pick, setPick] = useState<string>("");
  const chosen = list.data?.find((t) => t.agentId === pick);
  const assign = useMutation({
    mutationFn: () => ordersRepository.selectDeliveryAgent(order.id, { mode: "seller_selects", agentId: pick }),
    onSuccess: () => { refresh(); onDone(); pushToast("success", chosen && !chosen.onApp ? `${chosen.name} is assigned. TES cannot verify or pay an off-platform transporter. Use an on-platform transporter with verified EscrowPay setup for in-app payment.` : `The job was offered to ${chosen?.name ?? "your transporter"}. They'll confirm in the app.`); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-medium">Someone I know</legend>
      {list.isLoading && <div className="space-y-2" role="status" aria-label="Loading saved transporters"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>}
      {list.isError && <ErrorState message="Your saved transporters could not load." onRetry={() => void list.refetch()} />}
      {!list.isLoading && !list.isError && list.data && list.data.length === 0 && <p className="text-[13px] text-body">Your list is empty. <Link to="/seller/transporters" className="text-primary hover:underline">Add a transporter</Link> by name and phone number; they don't need to be on TES.</p>}
      {!list.isError && list.data?.map((t) => {
        const b = transporterBadge(t);
        return (
          <label key={t.agentId} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-control border border-border px-3 py-2 hover:bg-canvas">
            <input type="radio" name="known-transporter" className="mt-1 h-4 w-4" checked={pick === t.agentId} onChange={() => setPick(t.agentId)} />
            <span className="min-w-0"><span className="block text-[13.5px] font-medium">{t.name} <span className="font-normal text-body">· {b.label}</span></span><span className="block text-[12px] text-body">{b.detail}</span></span>
          </label>
        );
      })}
      {!list.isError && list.data && list.data.length > 0 && <div className="flex flex-wrap items-center gap-2"><Button loading={assign.isPending} disabled={!pick} onClick={() => assign.mutate()}>Use {chosen ? chosen.name.split(" ")[0] : "this transporter"}</Button><Link to="/seller/transporters" className="text-[13px] text-primary hover:underline">Manage my list</Link></div>}
    </fieldset>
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
          <KnownTransporterChooser order={order} onDone={() => setOpen(false)} />
          <p className="border-t border-border pt-3 text-[13px] font-medium">Or let TES find one</p>
          <DeliveryPicker orderId={order.id} deliveryMode={order.deliveryMode} value={sel} onChange={setSel} />
          <Button loading={assign.isPending} disabled={!selectionComplete(sel)} onClick={() => assign.mutate()}>{sel.mode === "buyer_seller_agree" ? "Propose to the buyer" : "Offer the job"}</Button>
        </div>
      )}
    </Card>
  );
}
