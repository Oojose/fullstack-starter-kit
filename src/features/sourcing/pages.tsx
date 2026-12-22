import { CategorySelect } from "@/components/ui/CategoryPicker";
import { useDraftState, useClearDrafts } from "@/lib/useDraft";
import { useIdempotencyKey } from "@/lib/useIdempotencyKey";
import { SourcingTransporterPanel } from "@/features/transporters/SourcingTransporterPanel";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShoppingBasket, Truck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { sourcingRepository, sourcerRepository } from "@/lib/repositories";
import { DEFAULT_CATEGORY_SCHEMAS, getCategorySchema, visibleFields, validateCategoryAttributes, SEED_MARKETS, SOURCING_LABEL, type SourcingStatus } from "@/lib/sourcing";
import { useRole } from "@/app/RoleContext";
import { money } from "@/lib/format";
import { MoneyBreakdown } from "@/components/ui/MoneyBreakdown";
import { sourcingBreakdown, sourcingStage } from "@/lib/breakdown";
import { pushToast } from "@/lib/toast-store";
import { LocationPicker, type PickedLocation } from "@/components/ui/LocationPicker";
import { DisputeThread } from "@/features/orders/DisputeThread";
import { mergeTimeline, OUTCOME_LABEL, ACK_LABEL, type VerificationOutcome, type ClientAck } from "@/lib/collaboration";
import { useRealtimeSourcing } from "@/lib/realtime/hooks";
import { EvidencePicker, EvidenceList, VerificationSection, MessagesPanel } from "./Collaboration";
import type { EvidenceItem } from "@/lib/repositories";
import { routeBase } from "@/app/nav";
import { InAppNotice } from "@/components/ui/InAppNotice";

const CCY = "NGN";
const major = (m: number) => m / 100;
const toneFor = (s: SourcingStatus): StatusTone =>
  ["SETTLED", "CLOSED", "FUNDED", "RESOLVED"].includes(s) ? "success" : ["REJECTED", "CANCELLED", "EXPIRED", "DISPUTED", "PROCUREMENT_FAILED", "DELIVERY_FAILED", "REFUNDED"].includes(s) ? "danger" : ["QUOTE_READY", "CLIENT_APPROVAL_REQUIRED", "SOURCER_OFFERED", "PAYMENT_PENDING"].includes(s) ? "warning" : "info";
const inputCls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";

// ------------------------------------------------------------------ list
export function SourcingListPage() {
  useRealtimeSourcing();
  const { role, userId } = useRole();
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["sourcing"], queryFn: () => sourcingRepository.list(role ?? undefined), enabled: Boolean(role) });
  if (isLoading) return <SkeletonRows />;
  if (isError) return <ErrorState message="Sourcing requests couldn't load." onRetry={() => refetch()} />;
  if (!role) return null;
  const isSourcer = role === "sourcer";
  const isTransporter = role === "agent";
  const visibleRequests = (data?.requests ?? []).filter((r) => !isTransporter || r.transporterId === userId);
  const waiting = isSourcer ? visibleRequests.filter((r) => data!.offeredToMe.includes(r.id)) : [];
  const rest = isTransporter ? visibleRequests : visibleRequests.filter((r) => !data!.offeredToMe.includes(r.id));
  const activeCount = visibleRequests.filter((r) => !["SETTLED", "CLOSED", "CANCELLED", "REJECTED", "EXPIRED", "REFUNDED"].includes(r.status)).length;
  const completedCount = visibleRequests.filter((r) => ["SETTLED", "CLOSED"].includes(r.status)).length;
  const row = (r: (typeof rest)[number]) => (
    <li key={r.id}><Link to={`/${routeBase(role)}/sourcing/${r.id}`} className="block"><Card className="flex items-center justify-between gap-3 hover:bg-canvas">
      <div className="min-w-0"><p className="truncate text-[13.5px] font-medium">{r.productType} · {r.quantity}{r.unit ? ` ${r.unit}` : ""}</p><p className="text-[12.5px] text-body">{isTransporter ? `${r.marketName ?? "Market"} · ${r.quotedDeliveryFeeMinor > 0 ? `delivery fee ${money(major(r.quotedDeliveryFeeMinor), r.currency)}` : "delivery coordinated by the Sourcer"}` : `${r.marketName ?? "Any market"} · budget ceiling ${money(major(r.budgetMinor), r.currency)}${isSourcer ? ` · for ${r.clientName}` : ""}`}</p></div>
      <StatusBadge tone={toneFor(r.status)}>{SOURCING_LABEL[r.status]}</StatusBadge>
    </Card></Link></li>
  );
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow={isTransporter ? "TRANSPORTER WORKSPACE" : "SOURCING WORKSPACE"} title={isTransporter ? "Sourcing deliveries" : isSourcer ? "Sourcing requests" : "Sourcing"} description={isTransporter ? "View funded delivery assignments selected for you and track the provider-held delivery fee." : isSourcer ? "Review matched requests, respond with clear quotes and record each purchase milestone." : "Ask a trusted Sourcer to find goods in a market. Your budget is a ceiling; funds are collected through EscrowPay only after you approve a quote."}>
        {!isSourcer && !isTransporter && (waiting.length > 0 || rest.length > 0) && <Link to={`/${routeBase(role)}/sourcing/new`} className="inline-flex min-h-11 items-center rounded-control bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary-hover">Request a Sourcer</Link>}
      </ScreenHeader>
      <section aria-label="Sourcing overview" className="grid grid-cols-3 gap-2 sm:gap-3">
        <Card className="h-full min-w-0 p-3 sm:p-[18px]"><p className="text-[9px] font-semibold uppercase leading-tight tracking-wide text-body sm:text-[10.5px]">{isTransporter ? "Assigned to you" : isSourcer ? "Offered to you" : "Awaiting a Sourcer"}</p><p className="mt-1.5 text-[23px] font-semibold tracking-tight text-ink tabular-nums sm:mt-2 sm:text-[26px]">{waiting.length}</p><p className="mt-1 hidden text-[12px] text-body sm:block">{isTransporter ? "Funded delivery assignments" : "Requests needing a response"}</p></Card>
        <Card className="h-full min-w-0 p-3 sm:p-[18px]"><p className="text-[9px] font-semibold uppercase leading-tight tracking-wide text-body sm:text-[10.5px]">In progress</p><p className="mt-1.5 text-[23px] font-semibold tracking-tight text-ink tabular-nums sm:mt-2 sm:text-[26px]">{activeCount}</p><p className="mt-1 hidden text-[12px] text-body sm:block">Open sourcing work</p></Card>
        <Card className="h-full min-w-0 p-3 sm:p-[18px]"><p className="text-[9px] font-semibold uppercase leading-tight tracking-wide text-body sm:text-[10.5px]">Completed</p><p className="mt-1.5 text-[23px] font-semibold tracking-tight text-ink tabular-nums sm:mt-2 sm:text-[26px]">{completedCount}</p><p className="mt-1 hidden text-[12px] text-body sm:block">Closed sourcing requests</p></Card>
      </section>
      {waiting.length > 0 && <section aria-label="Waiting for your reply" className="space-y-2"><h2>Waiting for your reply</h2><ul className="space-y-2">{waiting.map(row)}</ul></section>}
      {rest.length === 0 && waiting.length === 0
        ? <EmptyState icon={isTransporter ? Truck : ShoppingBasket} title={isTransporter ? "No sourcing deliveries yet" : isSourcer ? "No requests yet" : "No sourcing requests yet"} description={isTransporter ? "When a client or Sourcer selects you for delivery and all required payee funding is confirmed, the assignment appears here." : isSourcer ? "Requests matched to you appear here and in your inbox." : "Ask a Sourcer to find and buy something in a market for you."} actionLabel={isSourcer || isTransporter ? undefined : "Request a Sourcer"} onAction={isSourcer || isTransporter ? undefined : () => navigate(`/${routeBase(role)}/sourcing/new`)} />
        : rest.length > 0 && <section aria-label="Requests" className="space-y-2">{waiting.length > 0 && <h2>All requests</h2>}<ul className="space-y-2">{rest.map(row)}</ul></section>}
    </div>
  );
}

// ------------------------------------------------------------------ new request
export function NewSourcingPage() {
  const { role } = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const schemasQ = useQuery({ queryKey: ["category-schemas"], queryFn: () => sourcerRepository.listCategorySchemas(), enabled: role !== "agent" });
  const schemas = schemasQ.data ?? DEFAULT_CATEGORY_SCHEMAS;
  const [params] = useSearchParams();   // a broadcast request a Sourcer took arrives here pre-filled (?category=&product=&qty=&budget=&sourcer=)
  const remember = params.toString() === "";   // a link that pre-fills the form wins over an old draft
  const [category, setCategory] = useDraftState("sourcing.category", params.get("category") ?? "", remember);
  const [attrs, setAttrs] = useDraftState<Record<string, string | boolean>>("sourcing.attrs", {}, remember);
  const [productType, setProductType] = useDraftState("sourcing.product", params.get("product") ?? "", remember);
  const [quantity, setQuantity] = useDraftState("sourcing.quantity", Number(params.get("qty")) > 0 ? Number(params.get("qty")) : 1, remember);
  const [unit, setUnit] = useDraftState("sourcing.unit", "", remember);
  const [marketId, setMarketId] = useDraftState("sourcing.market", "", remember);
  const [place, setPlace] = useState<PickedLocation | null>(null);
  const [budget, setBudget] = useDraftState("sourcing.budget", Number(params.get("budget")) > 0 ? String(Number(params.get("budget"))) : "", remember);
  const clearDraft = useClearDrafts("sourcing.");
  const [requiredBy, setRequiredBy] = useDraftState("sourcing.requiredBy", "", remember);
  const [bargaining, setBargaining] = useDraftState<"sourcer" | "client" | "both">("sourcing.bargaining", "sourcer", remember);
  const [instructions, setInstructions] = useDraftState("sourcing.instructions", "", remember);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const schema = getCategorySchema(category || "general", schemas);
  const fields = visibleFields(schema, attrs);
  const budgetMinor = Math.round(Number(budget) * 100);
  const schemasReady = !schemasQ.isLoading && !schemasQ.isError && Boolean(schemasQ.data?.length);

  const key = useIdempotencyKey();
  const create = useMutation({
    mutationFn: () => sourcingRepository.create({ category: schema.id, productType, quantity, unit: unit || undefined, attributes: attrs, marketId: marketId || null, location: place?.latitude != null && place.longitude != null ? { text: place.label, lat: place.latitude, lng: place.longitude } : null, currency: CCY, maxBudget: Number(budget), requiredBy: requiredBy || null, bargainingMode: bargaining, instructions, preferredSourcerId: params.get("sourcer") || undefined }, key.current()),
    onSuccess: (r) => { if (!role) return; key.renew(); clearDraft(); qc.invalidateQueries({ queryKey: ["sourcing"] }); pushToast("success", r.sourcersMatched ? "Request sent to a Sourcer. No funds are taken until you approve a quote and complete EscrowPay checkout." : "Request created. No funds have been taken."); navigate(`/${routeBase(role)}/sourcing/${r.requestId}`); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const submit = () => {
    const v = validateCategoryAttributes(schema, attrs); setErrors(v.errors);
    if (!v.ok) return;
    if (!category) return setErrors({ cat: "Choose a category, or “Something else”." });
    if (!productType.trim()) return setErrors({ product: "Say what you want bought." });
    if (!Number.isFinite(quantity) || !(quantity > 0)) return setErrors({ quantity: "Enter a quantity greater than zero." });
    if (!(budgetMinor > 0)) return setErrors({ budget: "Enter the most you're prepared to spend." });
    setErrors({}); create.mutate();
  };
  const err = (k: string) => errors[k] && <p role="alert" className="mt-0.5 text-[12px] text-danger">{errors[k]}</p>;
  if (!role) return null;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <Link to={`/${routeBase(role)}/sourcing`} className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← Sourcing</Link>
      <ScreenHeader eyebrow="BUYER WORKSPACE" title="Request a Sourcer" description="Describe what you need, set the maximum budget and let TES match you with someone who knows the market." />
      <InAppNotice compact />
      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><CategorySelect id="cat" value={category} allowed={schemas.map((c) => c.id)} productText={productType} onChange={(id) => { setCategory(id); setAttrs({}); setErrors({}); }} />{err("cat")}</div>
          <div><label htmlFor="prod" className="mb-1 block text-[13px] font-medium">What do you want bought?</label><input id="prod" className={inputCls} value={productType} onChange={(e) => setProductType(e.target.value)} placeholder="Anything: a product, a market item or a service" maxLength={200} />{err("product")}</div>
          <div className="grid grid-cols-2 gap-3">
            <div><label htmlFor="qty" className="mb-1 block text-[13px] font-medium">Quantity</label><input id="qty" type="number" min={0.01} step="any" className={inputCls} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />{err("quantity")}</div>
            <div><label htmlFor="unit" className="mb-1 block text-[13px] font-medium">Unit (optional)</label><input id="unit" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg, crate…" /></div>
          </div>
          <div><label htmlFor="mkt" className="mb-1 block text-[13px] font-medium">Market</label>
            <select id="mkt" className={inputCls} value={marketId} onChange={(e) => setMarketId(e.target.value)}><option value="">Any (let TES match)</option>{SEED_MARKETS.filter((m) => m.country === "NG").map((m) => <option key={m.id} value={m.id}>{m.name} — {m.city}</option>)}</select></div>
          {!marketId && <LocationPicker id="req-place" label="Where are you? (optional)" placeholder="Street, area or city" value={place} onChange={setPlace} hint="If you don't pick a market, we match you to the nearest one to this place." />}
        </div>

        <fieldset className="space-y-3 border-t border-border pt-3"><legend className="px-1 text-[13px] font-semibold">{schema.label} details</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => (
              <div key={f.key} className={f.type === "textarea" ? "sm:col-span-2" : ""}>
                {f.type === "boolean"
                  ? <label className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="checkbox" checked={Boolean(attrs[f.key])} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.checked })} />{f.label}</label>
                  : <><label htmlFor={`f-${f.key}`} className="mb-1 block text-[13px] font-medium">{f.label}{f.required && <span className="text-danger"> *</span>}{f.unit && <span className="font-normal text-body"> ({f.unit})</span>}</label>
                    {f.type === "select" ? <select id={`f-${f.key}`} className={inputCls} value={String(attrs[f.key] ?? "")} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.value })}><option value="">Choose…</option>{f.options?.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                      : f.type === "textarea" ? <textarea id={`f-${f.key}`} rows={2} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" value={String(attrs[f.key] ?? "")} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.value })} />
                      : <input id={`f-${f.key}`} type={f.type === "number" ? "number" : "text"} className={inputCls} value={String(attrs[f.key] ?? "")} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.value })} />}
                    {f.help && <p className="mt-0.5 text-[11.5px] text-body">{f.help}</p>}</>}
                {err(f.key)}
              </div>
            ))}
          </div>
        </fieldset>

        {schemasQ.isLoading && <p role="status" className="text-[12.5px] text-body">Loading the current category requirements…</p>}
        {schemasQ.isError && <ErrorState message="Current category requirements could not load. You can keep this draft, but don't submit until they are available." onRetry={() => void schemasQ.refetch()} />}
        {!schemasQ.isLoading && !schemasQ.isError && !schemasQ.data?.length && <ErrorState message="No active category definitions are available yet. Please try again later." onRetry={() => void schemasQ.refetch()} />}
        <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
          <div><label htmlFor="budget" className="mb-1 block text-[13px] font-medium">Most you'll spend ({CCY})</label><input id="budget" type="number" min={0} className={inputCls} value={budget} onChange={(e) => setBudget(e.target.value)} />{err("budget")}
            <p className="mt-0.5 text-[12px] text-body">This is a budget ceiling, not a charge. After you approve a quote, EscrowPay collects separate payee transactions. Procurement begins only after all required payments are confirmed.</p></div>
          <div><label htmlFor="by" className="mb-1 block text-[13px] font-medium">Needed by (optional)</label><input id="by" type="date" className={inputCls} value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} /></div>
          <div className="sm:col-span-2" role="radiogroup" aria-label="Who negotiates the price">
            <p className="mb-1 text-[13px] font-medium">Who negotiates the price?</p>
            <div className="flex flex-wrap gap-2">{([["sourcer", "Let the Sourcer"], ["client", "I will"], ["both", "Either of us"]] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={bargaining === v} onClick={() => setBargaining(v)} className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium ${bargaining === v ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{l}</button>)}</div>
          </div>
          <div className="sm:col-span-2"><label htmlFor="ins" className="mb-1 block text-[13px] font-medium">Instructions (optional)</label><textarea id="ins" rows={2} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
        </div>

        <Button loading={create.isPending} disabled={!schemasReady} onClick={submit}>Send request</Button>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ detail
function QuoteForm({ requestId, label }: { requestId: string; label: string }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ goods: "", fee: "", delivery: "", note: "" });
  const amounts = [f.goods, f.fee, f.delivery].map((v) => v === "" ? 0 : Number(v));
  const validAmounts = amounts.every((v) => Number.isFinite(v) && v >= 0) && amounts.some((v) => v > 0);
  const total = amounts.reduce((sum, v) => sum + v, 0);
  const send = useMutation({
    mutationFn: () => sourcingRepository.submitQuote({ requestId, goodsCostMinor: Math.round((Number(f.goods) || 0) * 100), sourcerFeeMinor: Math.round((Number(f.fee) || 0) * 100), deliveryFeeMinor: Math.round((Number(f.delivery) || 0) * 100), note: f.note || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcing"] }); setF({ goods: "", fee: "", delivery: "", note: "" }); pushToast("success", "Quote sent."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const field = (k: "goods" | "fee" | "delivery", l: string) => <div><label htmlFor={`q-${k}`} className="mb-1 block text-[12.5px] font-medium">{l} ({CCY})</label><input id={`q-${k}`} type="number" min={0} step="0.01" className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>;
  return (
    <Card className="space-y-3">
      <h2>{label}</h2>
      <div className="grid gap-3 sm:grid-cols-3">{field("goods", "Cost of the goods")}{field("fee", "Sourcer fee")}{field("delivery", "Delivery")}</div>
      <input aria-label="Note" className={inputCls} placeholder="Note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      <p className="text-[13px]" aria-live="polite">Total the client pays: <b>{money(total, CCY)}</b></p>
      {!validAmounts && <p role="alert" className="text-[12px] text-danger">Enter non-negative amounts and make sure the quote total is greater than zero.</p>}
      <Button disabled={!validAmounts} loading={send.isPending} onClick={() => send.mutate()}>Send quote</Button>
    </Card>
  );
}

const PAY_METHODS = [["cash", "Cash"], ["bank_transfer", "Bank transfer"], ["pos", "POS"], ["other", "Other"]] as const;

/** Sourcer: record what was ACTUALLY paid to the market seller. It can't exceed the approved quote; any saving returns to the client. */
function PurchaseForm({ requestId, quotedMinor, currency }: { requestId: string; quotedMinor: number; currency: string }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ seller: "", amount: "", method: "cash", receipt: "", notes: "", phone: "", location: "" });
  const [ev, setEv] = useState<EvidenceItem[]>([]);
  const sellers = useQuery({ queryKey: ["external-sellers"], queryFn: () => sourcingRepository.listExternalSellers() });
  const known = sellers.data?.find((x) => x.name.toLowerCase() === f.seller.trim().toLowerCase());
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState("");
  const amountMinor = Math.round(Number(f.amount) * 100);
  const over = amountMinor > quotedMinor;
  const amountValid = f.amount !== "" && Number.isFinite(amountMinor) && amountMinor >= 0;
  const done = () => { qc.invalidateQueries({ queryKey: ["sourcing"] }); };
  const save = useMutation({ mutationFn: () => sourcingRepository.progress(requestId, "record_purchase", { sellerName: f.seller, amountMinor, paymentMethod: f.method, receiptNumber: f.receipt, notes: f.notes, evidence: ev, sellerPhone: f.phone, sellerLocation: f.location }), onSuccess: () => { done(); qc.invalidateQueries({ queryKey: ["external-sellers"] }); pushToast("success", "Purchase recorded."); }, onError: (e: Error) => pushToast("error", e.message) });
  const fail = useMutation({ mutationFn: () => sourcingRepository.progress(requestId, "procurement_failed", { reason }), onSuccess: (r) => { done(); pushToast("success", r.blocked ? "The refund instructions are saved, but EscrowPay refund execution is waiting for sandbox verification." : r.pending ? "EscrowPay refund processing has started. The client is credited after provider confirmation." : "EscrowPay confirmed the full refund to the client."); }, onError: (e: Error) => pushToast("error", e.message) });
  return (
    <Card className="space-y-3">
      <h2>Record your purchase</h2>
      <p className="text-[13px] text-body">Enter what you actually paid the market seller. The client approved up to {money(major(quotedMinor), currency)} — you're reimbursed what you really paid plus your fee, and any saving goes back to them.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="p-seller" className="mb-1 block text-[12.5px] font-medium">Who did you buy from?</label><input id="p-seller" list="known-sellers" className={inputCls} value={f.seller} onChange={(e) => setF({ ...f, seller: e.target.value })} /><datalist id="known-sellers">{(sellers.data ?? []).map((x) => <option key={x.id} value={x.name} />)}</datalist>{known && <p className="mt-0.5 text-[12px] text-body">Saved seller{known.location ? ` · ${known.location}` : ""}</p>}{sellers.isError && <p role="status" className="mt-0.5 text-[12px] text-warning">Saved seller suggestions are unavailable. You can still enter the seller details manually.</p>}</div>
        <div><label htmlFor="p-amt" className="mb-1 block text-[12.5px] font-medium">Amount you paid ({currency})</label><input id="p-amt" type="number" min={0} step="0.01" className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />{over && <p role="alert" className="mt-0.5 text-[12px] text-danger">That's above the approved quote — ask the client for a revised quote first.</p>}</div>
        <div><label htmlFor="p-method" className="mb-1 block text-[12.5px] font-medium">How did you pay?</label><select id="p-method" className={inputCls} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{PAY_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div><label htmlFor="p-rcpt" className="mb-1 block text-[12.5px] font-medium">Receipt number (optional)</label><input id="p-rcpt" className={inputCls} value={f.receipt} onChange={(e) => setF({ ...f, receipt: e.target.value })} /></div>
      </div>
      {!known && f.seller.trim() && <div className="grid gap-3 sm:grid-cols-2"><div><label htmlFor="p-loc" className="mb-1 block text-[12.5px] font-medium">Where is the stall? (optional)</label><input id="p-loc" className={inputCls} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></div><div><label htmlFor="p-phone" className="mb-1 block text-[12.5px] font-medium">Their phone (optional)</label><input id="p-phone" inputMode="tel" className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div></div>}
      <div><p className="mb-1 text-[12.5px] font-medium">Proof of payment {f.method === "bank_transfer" || f.method === "pos" ? "(required)" : "(receipt photo, or a receipt number above)"}</p><EvidencePicker requestId={requestId} items={ev} onChange={setEv} kind={f.method === "bank_transfer" ? "bank_transfer_proof" : f.method === "pos" ? "pos_receipt" : f.method === "cash" ? "cash_receipt" : "receipt"} label="Attach receipt or transfer proof" max={6} /></div>
      <div className="flex flex-wrap gap-2"><Button loading={save.isPending} disabled={!f.seller.trim() || !amountValid || over} onClick={() => save.mutate()}>Save purchase</Button><Button variant="ghost" onClick={() => setFailing((v) => !v)}>I couldn't buy it</Button></div>
      {failing && <div className="space-y-2 rounded-control bg-warning-subtle p-3"><label htmlFor="p-why" className="block text-[13px] font-medium">Why couldn't you buy it? (a full refund is requested)</label><input id="p-why" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /><Button variant="destructive" disabled={!reason.trim()} loading={fail.isPending} onClick={() => fail.mutate()}>Request a full refund</Button></div>}
    </Card>
  );
}

const SOURCER_NEXT: Record<string, { action: "start_procurement" | "arrange_delivery" | "in_transit" | "mark_delivered"; label: string; hint: string }> = {
  FUNDED: { action: "start_procurement", label: "Start buying", hint: "The money is in escrow. Go and buy the goods — you pay the market seller yourself." },
  PURCHASED: { action: "arrange_delivery", label: "Arrange delivery", hint: "You've bought the goods. Now get them to the client." },
  DELIVERY_PENDING: { action: "in_transit", label: "Mark as on the way", hint: "Tell the client the goods are on their way." },
  IN_TRANSIT: { action: "mark_delivered", label: "Mark as delivered", hint: "The client confirms receipt — only then are you paid." },
};

function SourcerSteps({ r }: { r: { id: string; status: SourcingStatus; quotedGoodsMinor: number; currency: string } }) {
  const qc = useQueryClient();
  const next = SOURCER_NEXT[r.status];
  const step = useMutation({ mutationFn: () => sourcingRepository.progress(r.id, next!.action), onSuccess: () => qc.invalidateQueries({ queryKey: ["sourcing"] }), onError: (e: Error) => pushToast("error", e.message) });
  if (r.status === "PROCUREMENT_IN_PROGRESS") return <PurchaseForm requestId={r.id} quotedMinor={r.quotedGoodsMinor} currency={r.currency} />;
  if (!next) return null;
  return <Card className="space-y-2"><p className="text-[13px] text-body">{next.hint}</p><Button loading={step.isPending} onClick={() => step.mutate()}>{next.label}</Button></Card>;
}

/** Client: only YOUR confirmation releases the money — the Sourcer saying "delivered" never does. */
function ReceiptPanel({ requestId, savingMinor, currency }: { requestId: string; savingMinor: number | null; currency: string }) {
  const qc = useQueryClient();
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const confirm = useMutation({ mutationFn: () => sourcingRepository.confirmReceipt(requestId), onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["sourcing"] }); qc.invalidateQueries({ queryKey: ["wallet"] }); pushToast("success", r.blocked ? "Receipt confirmed. Provider release/refund execution is waiting for sandbox verification; balances update after EscrowPay confirms the payees." : r.pending ? "Receipt confirmed. EscrowPay is processing the payee releases and any unused-budget refund." : r.savingMinor > 0 ? `Receipt confirmed. ${money(major(r.savingMinor), currency)} was returned to your TES balance.` : "Receipt confirmed. Your Sourcer has been paid."); }, onError: (e: Error) => pushToast("error", e.message) });
  const dispute = useMutation({ mutationFn: () => sourcingRepository.confirmReceipt(requestId, { dispute: true, reason }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcing"] }); pushToast("success", "Dispute opened. The funds are held."); }, onError: (e: Error) => pushToast("error", e.message) });
  return (
    <Card className="space-y-3">
      <h2>Confirm you received your goods</h2>
      <p className="text-[13px] text-body">Check the goods first. Confirming records receipt and starts provider settlement for your Sourcer{savingMinor ? `; ${money(major(savingMinor), currency)} of the goods budget is due back to your TES balance after EscrowPay confirms the refund` : ""}.</p>
      {!reporting ? <div className="flex flex-wrap gap-2"><Button loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirm receipt</Button><Button variant="destructive" onClick={() => setReporting(true)}>Report a problem</Button></div>
        : <div className="space-y-2"><label htmlFor="r-why" className="block text-[13px] font-medium">What went wrong?</label><input id="r-why" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /><div className="flex gap-2"><Button variant="destructive" disabled={!reason.trim()} loading={dispute.isPending} onClick={() => dispute.mutate()}>Open dispute</Button><Button variant="ghost" onClick={() => setReporting(false)}>Back</Button></div></div>}
    </Card>
  );
}

/** §36: one ordered record of everything on the request — status changes, verification rounds and messages together. */
function RequestTimeline({ requestId, events, verifications, canSeeMessages }: { requestId: string; events: { to: SourcingStatus; reason?: string | null; at: string }[]; verifications: { id: string; targetItem: string; outcome: string; clientAck: string; createdAt: string }[]; canSeeMessages: boolean }) {
  const msgs = useQuery({ queryKey: ["sourcing-messages", requestId], queryFn: () => sourcingRepository.listMessages(requestId), enabled: canSeeMessages });
  const items = mergeTimeline(
    events.map((e) => ({ at: e.at, kind: "status" as const, actorId: null, text: `${SOURCING_LABEL[e.to]}${e.reason ? ` — ${e.reason}` : ""}` })),
    verifications.map((v) => ({ at: v.createdAt, kind: "verification" as const, actorId: null, text: `Verification: ${v.targetItem} — ${OUTCOME_LABEL[v.outcome as VerificationOutcome] ?? v.outcome}${v.clientAck !== "pending" ? ` (client: ${ACK_LABEL[v.clientAck as ClientAck] ?? v.clientAck})` : ""}` })),
    (msgs.data ?? []).map((m) => ({ at: m.createdAt, kind: "message" as const, actorId: m.senderId, text: `${m.senderName}: ${m.body.length > 140 ? `${m.body.slice(0, 139)}…` : m.body}` })),
  );
  return (
    <section aria-label="History"><h2 className="mb-2">History</h2>
      <ol className="space-y-1.5">{items.map((e, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2 text-[13px]"><span><span className="mr-1.5 rounded-full bg-canvas px-2 py-0.5 text-[11.5px] text-body">{e.kind}</span>{e.text}</span><span className="text-body">{new Date(e.at).toLocaleString()}</span></li>)}</ol></section>
  );
}

export function SourcingDetailPage() {
  useRealtimeSourcing(useParams().requestId);
  const { requestId } = useParams();
  const { role, userId } = useRole();
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["sourcing", requestId], queryFn: () => sourcingRepository.get(requestId!, role ?? undefined), enabled: Boolean(requestId && role) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["sourcing"] }); qc.invalidateQueries({ queryKey: ["wallet"] }); };
  const respond = useMutation({ mutationFn: (d: "accept" | "reject") => sourcingRepository.respond(requestId!, d, reason), onSuccess: (_r, d) => { refresh(); setRejecting(false); pushToast("success", d === "accept" ? "You accepted this request." : "Request passed on."); }, onError: (e: Error) => pushToast("error", e.message) });
  const schemasQ = useQuery({ queryKey: ["category-schemas"], queryFn: () => sourcerRepository.listCategorySchemas(), enabled: role !== "agent" });
  const approve = useMutation({
    mutationFn: (quoteId: string) => sourcingRepository.approveQuote(requestId!, quoteId),
    onSuccess: (result) => {
      refresh();
      if (result.needsReview) pushToast("error", "EscrowPay held less than the approved payee amount. Procurement is blocked pending reconciliation.");
      else pushToast("success", result.allFunded
        ? "EscrowPay confirmed every payee transaction. Your Sourcer can begin."
        : "Quote approved. Complete each EscrowPay checkout below to fund the request.");
    },
    onError: (e: Error) => { refresh(); pushToast("error", e.message); },
  });
  const reconcilePayments = useMutation({
    mutationFn: () => sourcingRepository.reconcilePayments(requestId!),
    onSuccess: (result) => {
      refresh();
      if (result.settlement?.settled) pushToast("success", "EscrowPay provider settlement is complete.");
      else if (result.blocked) pushToast("success", "Provider instructions are saved. Settlement execution is waiting for sandbox verification.");
      else if (result.settlement?.pending) pushToast("success", "Provider status refreshed. Settlement is still processing.");
      else if (result.needsReview) pushToast("error", "The provider-held amount needs manual reconciliation before procurement can continue.");
      else pushToast("success", result.allFunded
        ? "Every sourcing payee transaction is funded."
        : "Payment status refreshed. Some payee transactions are still outstanding.");
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (isLoading) return <Skeleton className="h-48" />;
  if (isError) return <ErrorState message="This request couldn't load." onRetry={() => refetch()} />;
  if (!data) return <EmptyState icon={ShoppingBasket} title="Request not found" description="It may not be available to you." />;
  if (!role) return null;
  const { request: r, quotes, events, myOffer, verifications, payments } = data;
  const isClient = r.clientId === userId; const isMySourcing = r.sourcerId === userId; const isAssignedTransporter = role === "agent" && r.transporterId === userId;
  const latest = quotes[quotes.length - 1];
  const canQuote = ["SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY"].includes(r.status);
  const sourcerMayQuote = isMySourcing && canQuote && r.bargainingMode !== "client";
  const clientMayCounter = isClient && canQuote && r.bargainingMode !== "sourcer" && quotes.length > 0;
  const clientMayProposeFirst = isClient && canQuote && r.bargainingMode === "client" && quotes.length === 0;
  const clientMayApprove = isClient && ["QUOTE_READY", "CLIENT_APPROVAL_REQUIRED"].includes(r.status) && latest && !latest.accepted;
  const schema = getCategorySchema(r.category, schemasQ.data ?? DEFAULT_CATEGORY_SCHEMAS);
  const schemaReady = !schemasQ.isLoading && !schemasQ.isError && Boolean(schemasQ.data?.length);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <Link to={`/${routeBase(role)}/sourcing`} className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← {role === "sourcer" ? "Requests" : "Sourcing"}</Link>
      <ScreenHeader eyebrow="SOURCING REQUEST" title={r.productType} description={isAssignedTransporter ? `${r.quantity}${r.unit ? ` ${r.unit}` : ""} · ${r.marketName ?? "Market"} · Delivery assignment` : `${r.quantity}${r.unit ? ` ${r.unit}` : ""} · ${r.marketName ?? "Any market"} · Shared quote, purchase and delivery record`}>
        <StatusBadge tone={toneFor(r.status)}>{SOURCING_LABEL[r.status]}</StatusBadge>
      </ScreenHeader>

      {!isAssignedTransporter && schemasQ.isLoading && <p role="status" className="text-[12.5px] text-body">Checking the current category requirements…</p>}
      {!isAssignedTransporter && schemasQ.isError && <ErrorState message="Category-specific field labels could not load. The saved request details remain available; quote actions are paused until the schema can be checked." onRetry={() => void schemasQ.refetch()} />}
      {!isAssignedTransporter && !schemasQ.isLoading && !schemasQ.isError && !schemasQ.data?.length && <ErrorState message="No active category definitions are available. Quote actions are paused." onRetry={() => void schemasQ.refetch()} />}
      {!isAssignedTransporter && (
        <Card className="space-y-2 text-[13.5px]">
          <div className="flex justify-between"><span className="text-body">Quantity</span><span>{r.quantity}{r.unit ? ` ${r.unit}` : ""}</span></div>
          <div className="flex justify-between"><span className="text-body">Market</span><span>{r.marketName ?? "Any"}{r.marketAutoResolved ? " (nearest to your location)" : ""}</span></div>
          <div className="flex justify-between"><span className="text-body">{isClient ? "Your budget ceiling" : "Client's budget ceiling"}</span><span>{money(major(r.budgetMinor), r.currency)}</span></div>
          <div className="flex justify-between"><span className="text-body">{isClient ? "Sourcer" : "Client"}</span><span>{(isClient ? r.sourcerName : r.clientName) ?? "Being matched"}</span></div>
          <div className="flex justify-between"><span className="text-body">Price negotiated by</span><span>{r.bargainingMode === "sourcer" ? "The Sourcer" : r.bargainingMode === "client" ? "The client" : "Either"}</span></div>
          {Object.entries(r.attributes).filter(([, v]) => v !== "" && v !== false).map(([k, v]) => <div key={k} className="flex justify-between"><span className="text-body">{schema.fields.find((f) => f.key === k)?.label ?? k}</span><span>{String(v)}</span></div>)}
          {r.instructions && <p className="border-t border-border pt-2 text-body">{r.instructions}</p>}
        </Card>
      )}
      {isAssignedTransporter && (
        <Card className="space-y-3">
          <h2>Delivery assignment</h2>
          <div className="flex justify-between gap-3 text-[13.5px]"><span className="text-body">Item</span><span className="text-right font-medium">{r.productType}</span></div>
          <div className="flex justify-between gap-3 text-[13.5px]"><span className="text-body">Quantity</span><span>{r.quantity}{r.unit ? ` ${r.unit}` : ""}</span></div>
          <div className="flex justify-between gap-3 text-[13.5px]"><span className="text-body">Market</span><span className="text-right">{r.marketName ?? "Market"}</span></div>
          {r.locationText && <div className="flex justify-between gap-3 text-[13.5px]"><span className="text-body">Delivery area</span><span className="text-right">{r.locationText}</span></div>}
          {r.deliveryDestination && Object.entries(r.deliveryDestination).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([key, value]) => (
            <div key={key} className="flex justify-between gap-3 text-[13.5px]"><span className="text-body capitalize">{key.replace(/_/g, " ")}</span><span className="max-w-[65%] text-right">{String(value)}</span></div>
          ))}
          <div className="flex justify-between gap-3 border-t border-border pt-2 text-[13.5px]"><span className="text-body">Agreed delivery fee</span><span className="font-semibold">{money(major(r.quotedDeliveryFeeMinor), r.currency)}</span></div>
          <p className="text-[12px] text-body">Client budget, Sourcer pricing, negotiation notes and procurement records are private to the client and Sourcer.</p>
        </Card>
      )}
        <div className="flex justify-between"><span className="text-body">Market</span><span>{r.marketName ?? "Any"}{r.marketAutoResolved ? " (nearest to your location)" : ""}</span></div>
        <div className="flex justify-between"><span className="text-body">{isClient ? "Your budget ceiling" : "Client's budget ceiling"}</span><span>{money(major(r.budgetMinor), r.currency)}</span></div>
        <div className="flex justify-between"><span className="text-body">{isClient ? "Sourcer" : "Client"}</span><span>{(isClient ? r.sourcerName : r.clientName) ?? "Being matched"}</span></div>
        <div className="flex justify-between"><span className="text-body">Price negotiated by</span><span>{r.bargainingMode === "sourcer" ? "The Sourcer" : r.bargainingMode === "client" ? "The client" : "Either"}</span></div>
        {Object.entries(r.attributes).filter(([, v]) => v !== "" && v !== false).map(([k, v]) => <div key={k} className="flex justify-between"><span className="text-body">{schema.fields.find((f) => f.key === k)?.label ?? k}</span><span>{String(v)}</span></div>)}
        {r.instructions && <p className="border-t border-border pt-2 text-body">{r.instructions}</p>}
      </Card>

      {(isClient || isMySourcing || isAssignedTransporter) && ["SETTLEMENT_READY", "PROCUREMENT_FAILED", "DISPUTED", "RESOLVED"].includes(r.status) && payments.length > 0 && (
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2"><h2>Provider settlement</h2><StatusBadge tone="warning">Awaiting confirmation</StatusBadge></div>
          <p className="text-[13px] text-body">{r.status === "DISPUTED" ? "A dispute is open. Provider funds remain held until an admin records a decision; refresh to check the latest provider funding state." : "EscrowPay settlement instructions are recorded. Release and refund execution remains gated on sandbox verification; TES updates the internal ledger only after provider confirmation."}</p>
          {!isAssignedTransporter && <Button variant="secondary" loading={reconcilePayments.isPending} onClick={() => reconcilePayments.mutate()}>{r.status === "DISPUTED" ? "Refresh provider status" : "Refresh settlement status"}</Button>}
          {isAssignedTransporter && <p className="text-[12px] text-body">TES will update this status after the provider confirms the settlement.</p>}
        </Card>
      )}
      {isClient && r.status === "PAYMENT_PENDING" && (
        <Card className="space-y-3">
          <div className="flex items-center justify-between gap-2"><h2>Complete EscrowPay payments</h2><StatusBadge tone="warning">Payment pending</StatusBadge></div>
          <p className="text-[13px] text-body">Each payee is funded in a separate EscrowPay transaction. The Sourcer cannot begin procurement until every required transaction is confirmed. Do not make manual transfers.</p>
          {payments.length === 0 ? <p role="status" className="text-[12.5px] text-body">Preparing the provider checkouts… Refresh in a moment.</p> : (
            <div className="space-y-2">
              {payments.map((payment) => {
                const status = String(payment.providerStatus ?? "").toLowerCase();
                const funded = status === "funded" && payment.fundedMinor === payment.amountMinor && payment.releasedMinor === 0 && payment.refundedMinor === 0;
                const failed = ["expired", "cancelled", "failed", "overpaid", "refunded", "partially_released", "released", "partially_refunded", "settled"].includes(status) || payment.status === "failed" || payment.status === "refunded" || payment.status === "funding_review";
                const label = payment.payeeRole === "delivery_agent" ? "Transporter" : payment.payeeRole === "platform" ? "TES platform" : "Sourcer";
                return (
                  <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border p-3">
                    <div><p className="text-[13px] font-medium">{label}</p><p className="text-[12px] text-body">{money(major(payment.amountMinor), payment.currency)}</p></div>
                    {funded ? <StatusBadge tone="success">Funded — held</StatusBadge> : failed ? <StatusBadge tone="warning">Needs review</StatusBadge> : payment.checkoutUrl ? <a href={payment.checkoutUrl} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold text-primary underline">Pay with EscrowPay</a> : <StatusBadge tone="warning">Preparing checkout</StatusBadge>}
                  </div>
                );
              })}
            </div>
          )}
          <Button variant="secondary" loading={reconcilePayments.isPending} disabled={payments.length === 0} onClick={() => reconcilePayments.mutate()}>Refresh payment status</Button>
        </Card>
      )}
      {!isAssignedTransporter && (isClient || isMySourcing) && r.quotedGoodsMinor > 0 && <MoneyBreakdown breakdown={sourcingBreakdown({ ...r, hasDeliveryAgent: Boolean(r.transporterId) })} stage={sourcingStage(r.status)} currency={r.currency} />}
      {!isAssignedTransporter && (isClient || isMySourcing) && <SourcingTransporterPanel requestId={r.id} status={r.status} />}
      {!isAssignedTransporter && isClient && r.reservedMinor > 0 && <p className="rounded-control bg-canvas px-3 py-2 text-[13px] text-body">{money(major(r.reservedMinor), r.currency)} is provider-funded and mirrored in the internal sourcing reservation and settlement ledger. It remains held for this request and is not available to spend or withdraw.</p>}

      {!isAssignedTransporter && myOffer?.status === "offered" && r.status === "SOURCER_OFFERED" && (
        <Card className="space-y-3">
          <h2>Will you take this request?</h2>
          {myOffer.expiresAt && <p className="text-[12.5px] text-warning">Reply by {new Date(myOffer.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} — then it passes to the next Sourcer.</p>}
          {!rejecting ? <div className="flex gap-2"><Button loading={respond.isPending} onClick={() => respond.mutate("accept")}>Accept</Button><Button variant="secondary" onClick={() => setRejecting(true)}>Decline…</Button></div> : (
            <div className="space-y-2"><label htmlFor="why" className="block text-[13px] font-medium">Why are you declining?</label><input id="why" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2"><Button variant="destructive" disabled={!reason.trim()} loading={respond.isPending} onClick={() => respond.mutate("reject")}>Decline request</Button><Button variant="ghost" onClick={() => setRejecting(false)}>Back</Button></div></div>
          )}
        </Card>
      )}

      {!isAssignedTransporter && <VerificationSection requestId={r.id} status={r.status} verifications={verifications} isClient={isClient} isSourcer={isMySourcing} />}

      {!isAssignedTransporter && quotes.length > 0 && (
        <section aria-label="Quotes" className="space-y-2"><h2>Quotes</h2>
          {quotes.map((q, i) => (
            <Card key={q.id} className={i === quotes.length - 1 ? "border-primary/40" : "opacity-70"}>
              <div className="flex items-center justify-between"><p className="text-[13px] font-semibold">v{q.version} · from the {q.proposerRole}</p>{q.accepted && <StatusBadge tone="success">approved</StatusBadge>}</div>
              <div className="mt-1 grid gap-1 text-[13px] sm:grid-cols-3"><span><span className="text-body">Goods </span>{money(major(q.goodsCostMinor), r.currency)}</span><span><span className="text-body">Sourcer fee </span>{money(major(q.sourcerFeeMinor), r.currency)}</span><span><span className="text-body">Delivery </span>{money(major(q.deliveryFeeMinor), r.currency)}</span></div>
              <p className="mt-1 text-[13.5px] font-medium">Total {money(major(q.totalMinor), r.currency)}</p>{q.note && <p className="text-[12.5px] text-body">{q.note}</p>}
            </Card>
          ))}
          {clientMayApprove && latest && (
            <div className="space-y-1.5">
              <Button loading={approve.isPending} onClick={() => approve.mutate(latest.id)}>Approve quote and prepare EscrowPay checkout</Button>
              <p className="text-[12.5px] text-body">Your Sourcer pays the market seller. Any unspent goods budget is refunded after you confirm receipt. Separate transporter fees are paid only to an assigned, verified TES transporter.</p>
            </div>
          )}
        </section>
      )}

      {!isAssignedTransporter && sourcerMayQuote && schemaReady && <QuoteForm requestId={r.id} label={latest ? "Send a revised quote" : "Send your quote"} />}
      {!isAssignedTransporter && (clientMayCounter || clientMayProposeFirst) && schemaReady && <QuoteForm requestId={r.id} label={quotes.length ? "Counter with your own price" : "Propose a price"} />}
      {!isAssignedTransporter && isMySourcing && <SourcerSteps r={r} />}
      {isClient && r.status === "DELIVERED_PENDING_RECEIPT" && <ReceiptPanel requestId={r.id} savingMinor={r.savingMinor} currency={r.currency} />}
      {isMySourcing && r.status === "DELIVERED_PENDING_RECEIPT" && <p role="status" className="rounded-control bg-canvas px-3 py-2 text-[13px] text-body">Delivered — waiting for the client to confirm they received it. You're paid when they do.</p>}
      {isClient && r.status === "FUNDED" && <p role="status" className="rounded-control bg-success-subtle px-3 py-2 text-[13px] text-body">Funded — your payment is in escrow and your Sourcer can start buying.</p>}
      {!isAssignedTransporter && r.actualGoodsMinor != null && (
        <Card className="space-y-1 text-[13.5px]"><h2>Purchase</h2>
          {r.purchase && <p><span className="text-body">Bought from </span>{r.purchase.sellerName} <span className="text-body">· paid by {r.purchase.paymentMethod.replace("_", " ")}{r.purchase.receiptNumber ? ` · receipt ${r.purchase.receiptNumber}` : ""}</span></p>}
          <p><span className="text-body">Cost of the goods </span>{money(major(r.actualGoodsMinor), r.currency)} <span className="text-body">(approved up to {money(major(r.quotedGoodsMinor), r.currency)})</span></p>
          {r.purchase?.evidence && r.purchase.evidence.length > 0 && <div><p className="mb-1 text-body">Proof of payment</p><EvidenceList items={r.purchase.evidence} /></div>}
          {r.savingMinor != null && r.savingMinor > 0 && <p className="text-success">{isClient ? `You'll get ${money(major(r.savingMinor), r.currency)} back when you confirm receipt.` : `${money(major(r.savingMinor), r.currency)} saving goes back to the client.`}</p>}
        </Card>
      )}
      {r.status === "DISPUTED" && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">Under dispute — the funds are held until TES operations review it and resolve it with a written note. Add your side below, and use Messages for anything else.</p>}
      {(r.status === "DISPUTED" || r.status === "RESOLVED" || r.status === "REFUNDED") && (role === "buyer" || role === "seller" || role === "agent" || role === "sourcer") && (userId === r.clientId || userId === r.sourcerId) && <DisputeThread subject={{ id: r.id, kind: "sourcing", status: r.status }} viewer={userId === r.sourcerId ? "sourcer" : "client"} />}
      {r.status === "REFUNDED" && <p role="status" className="rounded-control bg-canvas px-3 py-2 text-[13px] text-body">Refunded — the goods couldn't be bought, so the client's payment was returned in full.</p>}
      {r.status === "CLOSED" && <p role="status" className="rounded-control bg-success-subtle px-3 py-2 text-[13px] text-body">Completed and settled.</p>}
      {r.status === "REJECTED" && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">No Sourcer took this request{isClient ? " — no funds were taken." : "."}</p>}

      {(isClient || isMySourcing) && <MessagesPanel requestId={r.id} status={r.status} userId={userId} />}

      {!isAssignedTransporter && <RequestTimeline requestId={r.id} events={events} verifications={verifications} canSeeMessages={isClient || isMySourcing} />}
    </div>
  );
}
