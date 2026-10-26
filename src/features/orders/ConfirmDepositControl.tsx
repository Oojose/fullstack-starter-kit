import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import type { VehicleMode, FeePayer } from "@/types/domain";
import { DeliveryPicker, selectionComplete, type Selection } from "@/features/orders/DeliveryPicker";

const MODES: { id: VehicleMode; label: string }[] = [
  { id: "bicycle", label: "Bicycle" }, { id: "bike", label: "Motorbike" }, { id: "car", label: "Car" }, { id: "van", label: "Van" }, { id: "truck", label: "Truck" },
];
const PAYERS: { id: FeePayer; label: string }[] = [
  { id: "seller_pays", label: "I pay the delivery fee" }, { id: "buyer_pays", label: "Buyer pays" }, { id: "split", label: "Split it" }, { id: "platform_absorbs", label: "TES covers it" },
];

/** docs/JOURNEYS.md Stage 3, seller half + Stage 4 trigger. Confirming moves the order to
 *  FUNDED (the "contract is now set" moment) and immediately starts agent matching. */
export function ConfirmDepositControl({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<VehicleMode>("bike");
  const [payer, setPayer] = useState<FeePayer>("seller_pays");
  const [readyAt, setReadyAt] = useState("");
  const [sel, setSel] = useState<Selection>({ mode: "tes_auto", agentId: null });
  const [notes, setNotes] = useState("");

  const confirm = useMutation({
    mutationFn: () => ordersRepository.confirmDeposit(orderId, { deliveryMode: mode, feePayer: payer, readyAt: readyAt || undefined, selectionMode: sel.mode, selectedAgentId: sel.agentId, specialHandling: notes.trim() || undefined }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["order", orderId] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", sel.mode === "buyer_seller_agree" && sel.agentId ? "Confirmed — the buyer has been asked to agree to your transporter." : res.agentsOffered > 0 ? `Confirmed — ${res.agentsOffered} transporter(s) notified.` : "Confirmed — no matching transporters available yet, we'll keep looking.");
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <Card className="space-y-3">
      <h2>Confirm deposit</h2>
      <p className="text-[12.5px] text-body">Confirming locks in the contract and starts looking for a transporter in your city.</p>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">What's it going by?</p>
        <div className="flex flex-wrap gap-2">
          {MODES.map((m) => (
            <button key={m.id} type="button" onClick={() => setMode(m.id)} className={`rounded-control border px-3 py-1.5 text-[13px] font-medium ${mode === m.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body"}`}>{m.label}</button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">Who covers the delivery fee?</p>
        <div className="flex flex-wrap gap-2">
          {PAYERS.map((p) => (
            <button key={p.id} type="button" onClick={() => setPayer(p.id)} className={`rounded-control border px-3 py-1.5 text-[13px] font-medium ${payer === p.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body"}`}>{p.label}</button>
          ))}
        </div>
      </div>
      <DeliveryPicker orderId={orderId} deliveryMode={mode} value={sel} onChange={setSel} />
      <div>
        <label className="mb-1 block text-[13px] font-medium" htmlFor="handling">Special handling (optional)</label>
        <input id="handling" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. keep refrigerated, fragile" className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]" />
      </div>
      <div>
        <label className="mb-1 block text-[13px] font-medium" htmlFor="ready-at">Ready for pickup</label>
        <input id="ready-at" type="datetime-local" value={readyAt} onChange={(e) => setReadyAt(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
      </div>
      <Button className="w-full justify-center" loading={confirm.isPending} disabled={!selectionComplete(sel)} onClick={() => confirm.mutate()}>{sel.mode === "seller_selects" || sel.mode === "buyer_seller_agree" ? "Confirm & offer to this transporter" : "Confirm & find a transporter"}</Button>
    </Card>
  );
}
