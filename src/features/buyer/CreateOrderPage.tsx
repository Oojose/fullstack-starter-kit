import { useState } from "react";
import { useDraftState, useClearDrafts } from "@/lib/useDraft";
import { useIdempotencyKey } from "@/lib/useIdempotencyKey";
import { ServiceChargeNotice } from "@/components/ui/ServiceChargeNotice";
import { useSearchParams, useNavigate, Link } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, CreditCard, Smartphone } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { ordersRepository, sellersRepository, type PartyMatch } from "@/lib/repositories";
import { PartyFinder } from "@/components/ui/PartyFinder";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import type { PaymentRail } from "@/types/domain";
import { InAppNotice } from "@/components/ui/InAppNotice";
import { CategorySelect } from "@/components/ui/CategoryPicker";
import { cleanFreeText } from "@/shared/catalog";

const RAILS: { id: PaymentRail; label: string; icon: typeof Landmark }[] = [
  { id: "bank_transfer", label: "Bank transfer", icon: Landmark },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "mobile_money", label: "Mobile money", icon: Smartphone },
];

/** §7.1 steps 7–8. Buyer identity comes from the session, server-side. */
export function CreateOrderPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const presetSellerId = params.get("seller") ?? "";      // arriving from a seller's page: no search needed
  const [found, setFound] = useState<PartyMatch | null>(null);
  const [item, setItem] = useDraftState("order.item", "");
  const [category, setCategory] = useDraftState("order.category", "");
  const [qty, setQty] = useDraftState("order.qty", 1);
  const [unitPrice, setUnitPrice] = useDraftState("order.price", 0);
  const [deadline, setDeadline] = useDraftState("order.deadline", "");
  const [rail, setRail] = useDraftState<PaymentRail>("order.rail", "bank_transfer");
  const [acceptedMarketplaceTerms, setAcceptedMarketplaceTerms] = useState(false);
  const clearDraft = useClearDrafts("order.");

  const total = qty * unitPrice;
  const sellerId = found?.id ?? presetSellerId;
  const { data: seller } = useQuery({ queryKey: ["seller", sellerId], queryFn: () => sellersRepository.get(sellerId), enabled: Boolean(sellerId) });
  // Show the chosen seller whether they were searched for or came from a link.
  const chosen: PartyMatch | null = found ?? (seller ? { id: seller.id, name: seller.name, business: null, username: "", roles: ["seller"], verified: seller.verificationStatus === "verified" } : null);

  const key = useIdempotencyKey();
  const submit = useMutation({
    mutationFn: () => ordersRepository.create({ sellerId, itemSummary: cleanFreeText(item, 200), category: category || undefined, quantity: qty, unitPrice, currency: "NGN", deliveryDeadline: deadline, rail, acceptedMarketplaceTerms }, key.current()),
    onSuccess: (order) => {
      key.renew(); clearDraft();
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["payments"] });
      pushToast("success", "Order submitted — the seller has 24h to accept.");
      navigate(`/buyer/orders/${order.id}`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <div><Link to="/buyer/sellers" className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← Find a seller</Link></div>
      <ScreenHeader eyebrow="BUYER WORKSPACE" title="Create an order" description="Review the seller, exact goods or services, quantity, specifications, price and delivery arrangement before committing." />
      <InAppNotice compact />

      <Card className="space-y-5 p-5 sm:p-6">
        <PartyFinder role="seller" label="Seller" selected={chosen} onSelect={(p) => { setFound(p); if (!p && presetSellerId) navigate("/buyer/orders/new", { replace: true }); }} />

        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="item">What do you need?</label>
          <input id="item" value={item} maxLength={200} onChange={(e) => setItem(e.target.value)} placeholder="Anything — a product, a market item or a service" className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
          <p className="mt-1 text-[12px] text-body">Describe it in your own words. Add brand, size, grade or any detail the seller needs.</p>
        </div>
        <CategorySelect id="category" label="Category (helps the right sellers find your order)" value={category} onChange={setCategory} productText={item} />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-[13px] font-medium" htmlFor="qty">Quantity</label>
            <input id="qty" type="number" min={1} inputMode="decimal" value={qty || ""} onChange={(e) => setQty(Number(e.target.value))} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium" htmlFor="price">Unit price (NGN)</label>
            <input id="price" type="number" min={1} inputMode="decimal" value={unitPrice || ""} onChange={(e) => setUnitPrice(Number(e.target.value))} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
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
          </div>
        </div>

        <div className="rounded-[14px] border border-primary/15 bg-primary-subtle/50 p-4 text-[13.5px]">
          <div className="flex justify-between"><span className="text-body">Order total</span><span className="font-semibold">{money(total || 0, "NGN")}</span></div>
          {seller && <div className="mt-1 flex justify-between text-[12.5px] text-body"><span>Estimated lead time</span><span>{seller.leadTimeDays} days</span></div>}
        </div>
        <ServiceChargeNotice />

        <div className="rounded-control border border-border p-3 text-[12.5px] text-body">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={acceptedMarketplaceTerms} onChange={(e) => setAcceptedMarketplaceTerms(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
            <span>I have reviewed the seller and exact order details. I understand this is an order request, not a payment confirmation. TES will show the payment method and when the seller is paid before I am asked to pay. I will not transfer money outside the approved TES checkout. I will inspect the goods before acceptance and report material mismatches promptly. Ordinary change-of-mind returns after acceptance are subject to applicable law.</span>
          </label>
        </div>

        <Button className="w-full justify-center" loading={submit.isPending} onClick={() => { if (!sellerId) return pushToast("error", "Choose a seller."); if (cleanFreeText(item).length < 2) return pushToast("error", "Say what you need."); if (!category) return pushToast("error", "Choose a category, or “Something else”."); if (!(qty > 0) || !(unitPrice > 0)) return pushToast("error", "Enter a quantity and a unit price."); if (!acceptedMarketplaceTerms) return pushToast("error", "Please confirm that you have reviewed and accepted the marketplace terms."); submit.mutate(); }}>Review &amp; submit order</Button>
        <p className="text-[12px] text-body">The seller must accept the exact order terms before Paystack checkout becomes available. Transport is optional and arranged separately by the buyer and seller.</p>
      </Card>
    </div>
  );
}
