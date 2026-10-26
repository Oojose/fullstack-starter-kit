import { useState } from "react";
import { useSearchParams, useNavigate, Link } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, CreditCard, Smartphone, Link2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ordersRepository, sellersRepository } from "@/lib/repositories";
import { isCryptoEnabled } from "@/lib/payment-prefs";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import type { PaymentRail } from "@/types/domain";

const RAILS: { id: PaymentRail; label: string; icon: typeof Landmark }[] = [
  { id: "bank_transfer", label: "Bank transfer", icon: Landmark },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "mobile_money", label: "Mobile money", icon: Smartphone },
];

/** §7.1 steps 7–8. Buyer identity comes from the session server-side (or the demo persona in
 *  mock mode) — this form never sends a buyer ID itself. */
export function CreateOrderPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const cryptoOn = isCryptoEnabled();

  const [sellerId, setSellerId] = useState(params.get("seller") ?? "");
  const [item, setItem] = useState("");
  const [qty, setQty] = useState(50);
  const [unitPrice, setUnitPrice] = useState(1500);
  const [deadline, setDeadline] = useState("");
  const [rail, setRail] = useState<PaymentRail>("bank_transfer");

  const total = qty * unitPrice;
  const { data: sellers } = useQuery({ queryKey: ["sellers"], queryFn: () => sellersRepository.list() });
  const seller = sellers?.find((s) => s.id === sellerId);

  const submit = useMutation({
    mutationFn: () => ordersRepository.create({ sellerId, itemSummary: item, quantity: qty, unitPrice, currency: "NGN", deliveryDeadline: deadline, rail }),
    onSuccess: (order) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["payments"] });
      pushToast("success", "Order submitted — the seller has 24h to accept.");
      navigate(`/buyer/orders/${order.id}`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <div className="max-w-xl space-y-4">
      <div><Link to="/buyer/sellers" className="text-[13px] text-primary hover:underline">← Sellers</Link></div>
      <h1>New order</h1>

      <Card className="space-y-4">
        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="seller">Seller</label>
          <select id="seller" value={sellerId} onChange={(e) => setSellerId(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]">
            <option value="" disabled>Choose a seller…</option>
            {(sellers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} — {s.country}</option>)}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="item">Item</label>
          <input id="item" value={item} onChange={(e) => setItem(e.target.value)} placeholder="e.g. Tomatoes (crates)" className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[13px] font-medium" htmlFor="qty">Quantity</label>
            <input id="qty" type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium" htmlFor="price">Unit price (NGN)</label>
            <input id="price" type="number" min={1} value={unitPrice} onChange={(e) => setUnitPrice(Number(e.target.value))} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="deadline">Needed by</label>
          <input id="deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>

        <div>
          <p className="mb-1.5 text-[13px] font-medium">Payment method</p>
          <div className="grid grid-cols-2 gap-2">
            {RAILS.map((r) => (
              <button key={r.id} type="button" onClick={() => setRail(r.id)}
                className={`flex items-center gap-2 rounded-control border px-3 py-2 text-[13px] font-medium transition-colors duration-local ${rail === r.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body hover:bg-canvas"}`}>
                <r.icon className="h-4 w-4" />{r.label}
              </button>
            ))}
            {cryptoOn && (
              <button type="button" onClick={() => setRail("escrow_ton")}
                className={`flex items-center gap-2 rounded-control border px-3 py-2 text-[13px] font-medium transition-colors duration-local ${rail === "escrow_ton" ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body hover:bg-canvas"}`}>
                <Link2 className="h-4 w-4" />Crypto escrow (TON)
              </button>
            )}
          </div>
        </div>

        <div className="rounded-control bg-canvas p-3 text-[13.5px]">
          <div className="flex justify-between"><span className="text-body">Order total</span><span className="font-semibold">{money(total || 0, "NGN")}</span></div>
          {seller && <div className="mt-1 flex justify-between text-[12.5px] text-body"><span>Estimated lead time</span><span>{seller.leadTimeDays} days</span></div>}
        </div>

        <Button className="w-full justify-center" loading={submit.isPending} onClick={() => submit.mutate()}>Review &amp; submit order</Button>
        <p className="text-[12px] text-body">TES creates the order record first; the seller has 24 hours to accept or decline before you're notified.</p>
      </Card>
    </div>
  );
}
