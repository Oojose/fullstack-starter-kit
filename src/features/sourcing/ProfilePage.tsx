import { CategoryMultiPicker } from "@/components/ui/CategoryPicker";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Clock, ShieldAlert, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { sourcerRepository } from "@/lib/repositories";
import { validateSourcerProfile, KNOWN_LANGUAGES, KNOWN_HANDLING, type SourcerProfileInput, type VerificationStatus } from "@/lib/governance";
import { pushToast } from "@/lib/toast-store";

const inputCls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";
const LANG: Record<string, string> = { en: "English", yo: "Yoruba", ig: "Igbo", ha: "Hausa", pcm: "Pidgin", fr: "French" };
const HANDLING: Record<string, string> = { cold_chain: "Cold chain", fragile: "Fragile goods", heavy: "Heavy loads" };
const TONE: Record<VerificationStatus, StatusTone> = { unverified: "neutral", pending: "pending", verified: "success", rejected: "danger", suspended: "danger" };
const STATUS_COPY: Record<VerificationStatus, string> = {
  unverified: "Not verified yet. You can still be offered requests, but verified Sourcers rank higher and clients see the badge. Tell operations about your business to apply.",
  pending: "Your application is with TES operations. You'll get a notification when there's a decision.",
  verified: "You're verified — clients see the badge and you rank higher for offers.",
  rejected: "Your application wasn't approved. You won't be offered requests until you fix the issue below and re-apply.",
  suspended: "Your account is suspended and you won't be offered requests. Contact TES operations to resolve this.",
};
const toggle = (a: string[], v: string) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]);

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-pressed={on} className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium ${on ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{children}</button>;
}

const offeringsOf = (x: unknown): string[] => (x as { offerings?: string[] } | null | undefined)?.offerings ?? [];

/** Sourcer self-service (spec §14–§16): register, choose what you buy and where, apply for verification. Verification itself is only ever changed by operations. */
export function SourcerProfilePage() {
  const qc = useQueryClient();
  const profileQ = useQuery({ queryKey: ["sourcer-profile"], queryFn: () => sourcerRepository.getMine() });
  const cats = useQuery({ queryKey: ["category-schemas"], queryFn: () => sourcerRepository.listCategorySchemas() });
  const markets = useQuery({ queryKey: ["markets"], queryFn: () => sourcerRepository.listMarkets() });
  const [form, setForm] = useState<SourcerProfileInput | null>(null);
  const [apply, setApply] = useState("");
  const [addMarket, setAddMarket] = useState("");
  const [addState, setAddState] = useState("");
  useEffect(() => {
    if (profileQ.isLoading || profileQ.isError || form) return;
    const p = profileQ.data;
    setForm(p ? { displayName: p.displayName, categories: p.categories, offerings: offeringsOf(p), languages: p.languages, handling: p.handling, isAvailable: p.isAvailable, areas: p.areas } : { displayName: "", categories: [], offerings: [], languages: ["en"], handling: [], isAvailable: true, areas: [] });
  }, [profileQ.data, profileQ.isLoading, profileQ.isError, form]);

  const save = useMutation({
    mutationFn: () => sourcerRepository.saveMine(form!),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcer-profile"] }); pushToast("success", profileQ.data ? "Profile saved." : "Welcome aboard — your profile is set up."); setForm(null); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const submit = useMutation({
    mutationFn: () => sourcerRepository.submitVerification(apply),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcer-profile"] }); setApply(""); pushToast("success", "Submitted. Operations will review your application."); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (profileQ.isLoading || !form || cats.isLoading || markets.isLoading) return <Skeleton className="h-64" />;
  if (profileQ.isError) return <ErrorState message="Your profile could not load." onRetry={() => void profileQ.refetch()} />;
  if (cats.isError || markets.isError) return <ErrorState message="Market and category options could not load. Your saved profile has not changed." onRetry={() => { void cats.refetch(); void markets.refetch(); }} />;
  const p = profileQ.data;
  const catList = cats.data ?? [], mkts = markets.data ?? [];
  const errs = validateSourcerProfile(form, catList.map((c) => c.id), mkts.map((m) => m.id));
  const dirty = !p || JSON.stringify({ displayName: p.displayName, categories: p.categories, offerings: offeringsOf(p), languages: p.languages, handling: p.handling, isAvailable: p.isAvailable, areas: p.areas }) !== JSON.stringify(form);
  const states = [...new Set(mkts.map((m) => m.state))].sort();
  const areaLabel = (a: SourcerProfileInput["areas"][number]) => (a.marketId ? mkts.find((m) => m.id === a.marketId)?.name ?? a.marketId : `All of ${a.state}`);
  const addArea = (a: SourcerProfileInput["areas"][number]) => setForm({ ...form, areas: [...form.areas, a] });
  const status = p?.verification;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <ScreenHeader eyebrow="SOURCER WORKSPACE" title={p ? "Your Sourcer profile" : "Set up your Sourcer profile"} description="Show clients what you can source, which markets you serve and how you handle different kinds of goods. Operations reviews verification applications here." />

      {p && status && (
        <Card className="space-y-2">
          <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-1.5 text-[14px]">{status === "verified" ? <BadgeCheck className="h-4 w-4 text-success" aria-hidden /> : status === "pending" ? <Clock className="h-4 w-4 text-warning" aria-hidden /> : <ShieldAlert className="h-4 w-4 text-body" aria-hidden />}Verification</h2><StatusBadge tone={TONE[status]}>{status}</StatusBadge></div>
          <p className="text-[13.5px] text-body">{STATUS_COPY[status]}</p>
          {p.verificationNote && (status === "rejected" || status === "suspended") && <p role="note" className="rounded-control bg-danger/5 p-3 text-[13.5px]"><span className="font-medium">From operations: </span>{p.verificationNote}</p>}
          {(status === "unverified" || status === "rejected") && (
            <div className="space-y-2 border-t border-border pt-3">
              <label htmlFor="apply" className="block text-[13px] font-medium">About your business (where you buy, how long, someone who can vouch for you)</label>
              <textarea id="apply" rows={3} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" value={apply} onChange={(e) => setApply(e.target.value)} placeholder="e.g. Stall B12 at Computer Village for 4 years; reference: Mr Ade" />
              <p className="text-[12px] text-body">Don't enter ID numbers or bank details here — operations will ask for anything else through the app.</p>
              <Button loading={submit.isPending} disabled={apply.trim().length < 10 || dirty} onClick={() => submit.mutate()}>{status === "rejected" ? "Re-apply for verification" : "Apply for verification"}</Button>
              {dirty && <p className="text-[12px] text-body">Save your profile changes first.</p>}
            </div>)}
          {status === "pending" && p.applicationNote && <p className="text-[13px] text-body">You wrote: “{p.applicationNote}”</p>}
        </Card>
      )}

      <Card className="space-y-5">
        <div><label htmlFor="sp-name" className="mb-1 block text-[13px] font-medium">Name clients will see</label><input id="sp-name" className={inputCls} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />{errs.displayName && <p role="alert" className="mt-0.5 text-[12px] text-danger">{errs.displayName}</p>}</div>

        <fieldset><legend className="mb-1.5 text-[13px] font-medium">What can you buy?</legend>
          <CategoryMultiPicker value={form.categories} onChange={(categories) => setForm({ ...form, categories })} offerings={form.offerings ?? []} onOfferingsChange={(offerings) => setForm({ ...form, offerings })} allowed={catList.map((c) => c.id)} error={errs.categories ?? errs.offerings} /></fieldset>

        <fieldset><legend className="mb-1.5 text-[13px] font-medium">Languages you work in</legend>
          <div className="flex flex-wrap gap-2">{KNOWN_LANGUAGES.map((l) => <Chip key={l} on={form.languages.includes(l)} onClick={() => setForm({ ...form, languages: toggle(form.languages, l) })}>{LANG[l] ?? l}</Chip>)}</div>
          {errs.languages && <p role="alert" className="mt-1 text-[12px] text-danger">{errs.languages}</p>}</fieldset>

        <fieldset><legend className="mb-1.5 text-[13px] font-medium">Special handling you can meet <span className="font-normal text-body">(optional)</span></legend>
          <div className="flex flex-wrap gap-2">{KNOWN_HANDLING.map((h) => <Chip key={h} on={form.handling.includes(h)} onClick={() => setForm({ ...form, handling: toggle(form.handling, h) })}>{HANDLING[h] ?? h}</Chip>)}</div></fieldset>

        <fieldset><legend className="mb-1.5 text-[13px] font-medium">Where you buy</legend>
          {form.areas.length > 0 && <ul className="mb-2 space-y-1.5">{form.areas.map((a, i) => (
            <li key={i} className="flex items-center justify-between rounded-control border border-border px-3 py-1.5 text-[13.5px]"><span>{areaLabel(a)}<span className="text-body"> · {a.state}</span>{errs[`area_${i}`] && <span role="alert" className="ml-2 text-danger">{errs[`area_${i}`]}</span>}</span>
              <button type="button" aria-label={`Remove ${areaLabel(a)}`} onClick={() => setForm({ ...form, areas: form.areas.filter((_, j) => j !== i) })} className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-control text-body hover:bg-canvas"><Trash2 className="h-4 w-4" aria-hidden /></button></li>))}</ul>}
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="add-market">Add a market</label>
            <select id="add-market" className="min-h-10 min-w-[12rem] flex-1 rounded-control border border-border px-3 text-[13.5px]" value={addMarket} onChange={(e) => { const m = mkts.find((x) => x.id === e.target.value); if (m && !form.areas.some((a) => a.marketId === m.id)) addArea({ marketId: m.id, country: m.country, state: m.state, lga: m.lga, city: m.city, radiusKm: null }); setAddMarket(""); }}>
              <option value="">Add a market…</option>{mkts.filter((m) => !form.areas.some((a) => a.marketId === m.id)).map((m) => <option key={m.id} value={m.id}>{m.name} — {m.city}, {m.state}</option>)}</select>
            <label className="sr-only" htmlFor="add-state">Add a whole state</label>
            <select id="add-state" className="min-h-10 min-w-[10rem] rounded-control border border-border px-3 text-[13.5px]" value={addState} onChange={(e) => { const st = e.target.value; if (st && !form.areas.some((a) => !a.marketId && a.state === st)) addArea({ marketId: null, country: "NG", state: st, lga: null, city: null, radiusKm: null }); setAddState(""); }}>
              <option value="">Or a whole state…</option>{states.map((st) => <option key={st} value={st}>{st}</option>)}</select>
          </div>
          {errs.areas && <p role="alert" className="mt-1 text-[12px] text-danger">{errs.areas}</p>}</fieldset>

        <label className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="checkbox" checked={form.isAvailable} onChange={(e) => setForm({ ...form, isAvailable: e.target.checked })} />I'm available for new requests <span className="text-body">(turn off when you're away — you won't be offered anything)</span></label>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <Button loading={save.isPending} disabled={!dirty || Object.keys(errs).length > 0} onClick={() => save.mutate()}>{p ? "Save changes" : "Create my profile"}</Button>
          {p && dirty && <Button variant="ghost" onClick={() => setForm(null)}>Discard changes</Button>}
          {Object.keys(errs).length > 0 && dirty && <span className="text-[12.5px] text-body">Complete the highlighted items to save.</span>}
        </div>
      </Card>
    </div>
  );
}
