import { useState } from "react";
import { useDraftState, useClearDrafts } from "@/lib/useDraft";
import { useIdempotencyKey } from "@/lib/useIdempotencyKey";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, CreditCard, Smartphone } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { InAppNotice } from "@/components/ui/InAppNotice";
import { CategorySelect } from "@/components/ui/CategoryPicker";
import { LocationPicker, type PickedLocation } from "@/components/ui/LocationPicker";
import { Link, useNavigate } from "@/lib/router-compat";
import { sourcerRepository } from "@/lib/repositories";
import { broadcastsRepository } from "@/lib/repositories/broadcasts";
import { pushToast } from "@/lib/toast-store";
import { cleanFreeText } from "@/shared/catalog";
import { EXPIRY_OPTIONS, RADIUS_OPTIONS, composerProblems, sentMessage } from "./helpers";
import { PickPeopleDialog } from "./PickPeopleDialog";

const inputCls = "w-full rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]";
const RAILS = [{ id: "bank_transfer", label: "Bank transfer", icon: Landmark }, { id: "card", label: "Card", icon: CreditCard }, { id: "mobile_money", label: "Mobile money", icon: Smartphone }] as const;

/** Tell TES what you need once. Matching sellers nearby are notified; the first to accept (at your price or lower) gets the order. */
export function NewRequestPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const schemas = useQuery({ queryKey: ["category-schemas"], queryFn: () => sourcerRepository.listCategorySchemas() });
  const [item, setItem] = useDraftState("request.item", "");
  const [category, setCategory] = useDraftState("request.category", "");
  const [quantity, setQuantity] = useDraftState("request.quantity", 1);
  const [unit, setUnit] = useDraftState("request.unit", "");
  const [maxPrice, setMaxPrice] = useDraftState("request.maxPrice", "");
  const [place, setPlace] = useState<PickedLocation | null>(null);
  const [state, setState] = useState("");
  const [radius, setRadius] = useState<number>(25);
  const [details, setDetails] = useDraftState("request.details", "");
  const [audience, setAudience] = useDraftState<"sellers" | "both">("request.audience", "sellers");
  const [expires, setExpires] = useDraftState<number>("request.expires", 30);
  const [rail, setRail] = useDraftState<"bank_transfer" | "card" | "mobile_money">("request.rail", "bank_transfer");
  const clearDraft = useClearDrafts("request.");
  const [invited, setInvited] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const city = place?.city ?? "";
  const price = Number(maxPrice);

  const key = useIdempotencyKey();
  const send = useMutation({
    mutationFn: () => broadcastsRepository.create({
      itemSummary: cleanFreeText(item, 300), category, quantity, unit: unit || undefined, maxUnitPrice: price, city, state: state || undefined,
      latitude: place?.latitude ?? null, longitude: place?.longitude ?? null, radiusKm: radius, details: details || undefined,
      audience: invited.length > 0 ? "both" : audience, inviteUserIds: invited, expiresInMinutes: expires, rail,
    }, key.current()),
    onSuccess: (r) => {
      clearDraft(); key.renew();
      qc.invalidateQueries({ queryKey: ["my-broadcasts"] });
      const m = sentMessage(r.recipients);
      pushToast(m.ok ? "success" : "error", m.text);
      navigate(`/buyer/orders?tab=requests`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  const submit = () => {
    const e = composerProblems({ item, category, quantity, maxUnitPrice: price, city });
    setErrors(e);
    if (Object.keys(e).length === 0) send.mutate();
  };
  const err = (k: string) => errors[k] ? <p role="alert" className="mt-1 text-[12px] text-danger">{errors[k]}</p> : null;

  return (
    <div className="max-w-2xl space-y-4">
      <div><Link to="/buyer/orders" className="text-[13px] text-primary hover:underline">← Orders</Link></div>
      <h1>New order</h1>
      <p className="text-[13.5px] text-body">Say what you need and the most you'll pay. Sellers near you are told at once, and the first to accept gets the order. <Link to="/buyer/sellers" className="text-primary hover:underline">Prefer to pick one seller yourself?</Link></p>
      <InAppNotice compact />

      <Card className="space-y-4">
        <div>
          <label htmlFor="rq-item" className="mb-1 block text-[13px] font-medium">What do you need?</label>
          <input id="rq-item" className={inputCls} value={item} maxLength={300} onChange={(e) => setItem(e.target.value)} placeholder="Anything — a product, a market item or a service" aria-invalid={!!errors.item} />
          {err("item")}
        </div>
        <div><CategorySelect id="rq-cat" label="Category" value={category} onChange={setCategory} allowed={schemas.data?.map((c) => c.id)} productText={item} />{err("category")}</div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="rq-qty" className="mb-1 block text-[13px] font-medium">How many</label><input id="rq-qty" type="number" min={1} inputMode="decimal" className={inputCls} value={quantity || ""} onChange={(e) => setQuantity(Number(e.target.value))} />{err("quantity")}</div>
          <div><label htmlFor="rq-unit" className="mb-1 block text-[13px] font-medium">Unit <span className="font-normal text-body">(optional)</span></label><input id="rq-unit" className={inputCls} value={unit} maxLength={30} onChange={(e) => setUnit(e.target.value)} placeholder="bags, crates, hours…" /></div>
          <div><label htmlFor="rq-max" className="mb-1 block text-[13px] font-medium">Most you'll pay each (₦)</label><input id="rq-max" type="number" min={1} inputMode="decimal" className={inputCls} value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} aria-invalid={!!errors.maxUnitPrice} />{err("maxUnitPrice")}</div>
        </div>
        {quantity > 0 && price > 0 && <p className="text-[12.5px] text-body">Most this can cost: <b className="text-ink">₦{(quantity * price).toLocaleString()}</b>. Sellers can only accept at this price or lower. Delivery is arranged after a seller accepts.</p>}

        <div>
          <LocationPicker id="rq-place" label="Deliver to" placeholder="Street, area or city" value={place} onChange={setPlace} hint="Sellers see only the city, never your exact address." />
          {err("city")}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="rq-state" className="mb-1 block text-[13px] font-medium">State <span className="font-normal text-body">(optional)</span></label><input id="rq-state" className={inputCls} value={state} onChange={(e) => setState(e.target.value)} placeholder="e.g. Edo" /></div>
          <div><label htmlFor="rq-radius" className="mb-1 block text-[13px] font-medium">How far sellers can be</label>
            <select id="rq-radius" className={inputCls} value={radius} onChange={(e) => setRadius(Number(e.target.value))}>{RADIUS_OPTIONS.map((r) => <option key={r} value={r}>{r} km from your delivery point</option>)}</select></div>
        </div>
        <div><label htmlFor="rq-details" className="mb-1 block text-[13px] font-medium">Anything else sellers should know <span className="font-normal text-body">(optional)</span></label><textarea id="rq-details" rows={2} maxLength={1000} className={inputCls} value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Brand, size, grade, when you need it…" /></div>
      </Card>

      <Card className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Who should see it?</legend>
          <div className="space-y-1">
            <label className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="radio" name="aud" checked={audience === "sellers"} onChange={() => setAudience("sellers")} disabled={invited.length > 0} />Sellers near me</label>
            <label className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="radio" name="aud" checked={audience === "both"} onChange={() => setAudience("both")} disabled={invited.length > 0} />Sellers and Sourcers <span className="text-[12px] text-body">(Sourcers find scarce items)</span></label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setPicking(true)}>{invited.length > 0 ? `${invited.length} chosen — change` : "Choose people myself"}</Button>
          </div>
        </fieldset>
        <div><label htmlFor="rq-exp" className="mb-1 block text-[13px] font-medium">Keep it open for</label>
          <select id="rq-exp" className={inputCls} value={expires} onChange={(e) => setExpires(Number(e.target.value))}>{EXPIRY_OPTIONS.map((o) => <option key={o.minutes} value={o.minutes}>{o.label}</option>)}</select></div>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">How you'll pay once a seller accepts</legend>
          <div className="flex flex-wrap gap-2">
            {RAILS.map((r) => (
              <label key={r.id} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-control border px-3 text-[13.5px] ${rail === r.id ? "border-primary bg-primary-subtle" : "border-border"}`}>
                <input type="radio" name="rail" className="sr-only" checked={rail === r.id} onChange={() => setRail(r.id)} /><r.icon className="h-4 w-4" aria-hidden />{r.label}
              </label>
            ))}
          </div>
        </fieldset>
      </Card>

      <Button className="w-full justify-center" loading={send.isPending} onClick={submit}>Send request</Button>
      <PickPeopleDialog open={picking} onClose={() => setPicking(false)} selected={invited} onChange={setInvited} />
    </div>
  );
}
