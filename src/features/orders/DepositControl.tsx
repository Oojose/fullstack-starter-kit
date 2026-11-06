import { useState } from "react";
import { useIdempotencyKey } from "@/lib/useIdempotencyKey";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Landmark, CreditCard, Smartphone } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { LocationPicker, type PickedLocation } from "@/components/ui/LocationPicker";
import type { PaymentRail } from "@/types/domain";

const RAILS: { id: PaymentRail; label: string; icon: typeof Landmark }[] = [
  { id: "bank_transfer", label: "Bank transfer", icon: Landmark }, { id: "card", label: "Card", icon: CreditCard }, { id: "mobile_money", label: "Mobile money", icon: Smartphone },
];

/** docs/JOURNEYS.md Stage 3, buyer half. Distinct, visible step — not folded into order creation. */
export function DepositControl({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const [place, setPlace] = useState<PickedLocation | null>(null);
  const [rail, setRail] = useState<PaymentRail>("bank_transfer");
  const [requirements, setRequirements] = useState("");

  const key = useIdempotencyKey();
  const deposit = useMutation({
    mutationFn: () => ordersRepository.deposit(orderId, { deliveryCity: place!.city, deliveryLat: place?.latitude, deliveryLng: place?.longitude, rail, deliveryRequirements: requirements.trim() || undefined }, key.current()),
    onSuccess: () => {
      key.renew();
      qc.invalidateQueries({ queryKey: ["order", orderId] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      pushToast("success", "Deposit made — waiting for the seller to confirm.");
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <Card className="space-y-3">
      <h2>Deposit funds</h2>
      <p className="text-[12.5px] text-body">Your money is held until you confirm delivery — the seller is notified the moment you deposit.</p>
      <LocationPicker id="delivery-place" label="Delivery address" placeholder="Street, area or city" value={place} onChange={setPlace} hint="Press Enter to look it up. We use it to work out distance, delivery fee and ETA." />
      <div>
        <label htmlFor="delivery-req" className="mb-1 block text-[13px] font-medium">Delivery instructions <span className="font-normal text-body">(optional)</span></label>
        <textarea id="delivery-req" rows={2} maxLength={500} value={requirements} onChange={(e) => setRequirements(e.target.value)} placeholder="e.g. Call before arriving. Gate B, ask for the store manager." className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        <p className="mt-0.5 text-right text-[11.5px] text-body">{requirements.length}/500</p>
      </div>
      <div>
        <p className="mb-1.5 text-[13px] font-medium">Pay with</p>
        <div className="grid grid-cols-3 gap-2">
          {RAILS.map((r) => (
            <button key={r.id} type="button" onClick={() => setRail(r.id)} className={`flex items-center justify-center gap-1.5 rounded-control border px-2 py-2 text-[12.5px] font-medium ${rail === r.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body"}`}>
              <r.icon className="h-3.5 w-3.5" />{r.label}
            </button>
          ))}
        </div>
      </div>
      <Button className="w-full justify-center" loading={deposit.isPending} disabled={!place} onClick={() => deposit.mutate()}>Deposit now</Button>
    </Card>
  );
}
