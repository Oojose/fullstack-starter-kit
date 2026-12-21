import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, ScrollText, Plus, Trash2, ArrowUp, ArrowDown } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { adminRepository } from "@/lib/repositories";
import { reviewProblem, validateSourcerWeights, validateCategorySchema, schemaDiff, NOTE_REQUIRED_ACTIONS, type VerificationAction, type VerificationStatus } from "@/lib/governance";
import { rankSourcers, SEED_MARKETS, DEFAULT_SOURCER_WEIGHTS, validateCategoryAttributes, type SourcerWeights, type SourcerCandidate, type CategorySchema, type SchemaField } from "@/lib/sourcing";
import type { SourcerProfileRec } from "@/types/records";
import { pushToast } from "@/lib/toast-store";
import { PublishBar, NumberField } from "./PublishBar";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const inputCls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";
const TONE: Record<VerificationStatus, StatusTone> = { unverified: "neutral", pending: "pending", verified: "success", rejected: "danger", suspended: "danger" };
const marketName = (id: string | null) => SEED_MARKETS.find((m) => m.id === id)?.name ?? id ?? "";

// ------------------------------------------------------------------ Sourcer verification queue
const ACTION_LABEL: Record<VerificationAction, string> = { submit: "Submit", approve: "Approve", reject: "Reject", suspend: "Suspend", reinstate: "Reinstate" };
const ACTIONS_FOR: Record<VerificationStatus, VerificationAction[]> = { pending: ["approve", "reject", "suspend"], verified: ["suspend"], suspended: ["reinstate"], rejected: [], unverified: [] };

function SourcerRow({ s, onDone }: { s: SourcerProfileRec; onDone: () => void }) {
  const [action, setAction] = useState<VerificationAction | null>(null);
  const [note, setNote] = useState("");
  const problem = action ? reviewProblem(s.verification, action, note, true) : null;
  const run = useMutation({
    mutationFn: () => adminRepository.reviewSourcer(s.userId, action!, note.trim()),
    onSuccess: () => { pushToast("success", `${s.displayName}: ${ACTION_LABEL[action!].toLowerCase()}${action === "reject" || action === "suspend" ? "ed" : "d"}.`); setAction(null); setNote(""); onDone(); },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="text-[15px] font-semibold text-ink">{s.displayName}</p>
          <p className="text-[13px] text-body">{s.categories.join(", ")} · {s.areas.length ? s.areas.map((a) => (a.marketId ? marketName(a.marketId) : a.state)).join(", ") : "no areas yet"} · {s.languages.join(", ")}</p></div>
        <StatusBadge tone={TONE[s.verification]}>{s.verification}</StatusBadge>
      </div>
      {s.applicationNote && <p className="rounded-control bg-canvas p-3 text-[13.5px]"><span className="font-medium">Their application: </span>{s.applicationNote}{s.submittedAt && <span className="text-body"> · {new Date(s.submittedAt).toLocaleDateString()}</span>}</p>}
      {s.verificationNote && <p className="text-[13px] text-body">Last decision note: {s.verificationNote}</p>}
      {ACTIONS_FOR[s.verification].length > 0 && !action && (
        <div className="flex flex-wrap gap-2">{ACTIONS_FOR[s.verification].map((a) => <Button key={a} variant={a === "approve" || a === "reinstate" ? "primary" : "secondary"} onClick={() => setAction(a)}>{ACTION_LABEL[a]}</Button>)}</div>
      )}
      {action && (
        <div className="space-y-2 rounded-control border border-border p-3">
          <label htmlFor={`n-${s.userId}`} className="block text-[13px] font-medium">{NOTE_REQUIRED_ACTIONS.includes(action) ? "Reason (the Sourcer will see this and it is kept in the audit log)" : "Note (optional — kept in the audit log)"}</label>
          <input id={`n-${s.userId}`} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder={action === "reject" ? "e.g. Couldn't confirm the market stall" : ""} />
          {note.trim() !== "" || !NOTE_REQUIRED_ACTIONS.includes(action) ? (problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>) : null}
          <div className="flex gap-2"><Button variant={action === "approve" || action === "reinstate" ? "primary" : "destructive"} disabled={Boolean(problem)} loading={run.isPending} onClick={() => run.mutate()}>Confirm {ACTION_LABEL[action].toLowerCase()}</Button><Button variant="ghost" onClick={() => { setAction(null); setNote(""); }}>Cancel</Button></div>
        </div>
      )}
    </Card>
  );
}

export function AdminSourcersPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"review" | "all" | "verified" | "blocked">("review");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-sourcers"], queryFn: () => adminRepository.listSourcers() });
  const counts = useMemo(() => ({ review: data?.filter((s) => s.verification === "pending").length ?? 0 }), [data]);
  if (isLoading) return <Skeleton className="h-48" />;
  if (isError) return <ErrorState message="Sourcers couldn't load." onRetry={() => refetch()} />;
  const rows = (data ?? []).filter((s) => filter === "all" || (filter === "review" && s.verification === "pending") || (filter === "verified" && s.verification === "verified") || (filter === "blocked" && (s.verification === "rejected" || s.verification === "suspended")));
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Sourcers" description="Review applications and verification status. Only operations can approve, reject or suspend; every decision is recorded in the audit log." />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
        {([["review", `Needs review${counts.review ? ` (${counts.review})` : ""}`], ["verified", "Verified"], ["blocked", "Rejected / suspended"], ["all", "Everyone"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium ${filter === k ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body"}`}>{l}</button>
        ))}
      </div>
      {rows.length === 0 ? <EmptyState icon={ShieldCheck} title={filter === "review" ? "Nothing waiting for review" : "No Sourcers here"} description={filter === "review" ? "New applications appear here as soon as a Sourcer submits their profile." : "Try another filter."} />
        : <div className="space-y-3">{rows.map((s) => <SourcerRow key={s.userId} s={s} onDone={() => qc.invalidateQueries({ queryKey: ["admin-sourcers"] })} />)}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ Sourcer dispatch weights
const W_FIELDS: { key: keyof SourcerWeights; label: string; hint: string; suffix?: string }[] = [
  { key: "availability", label: "Availability", hint: "Marked available" },
  { key: "marketMatch", label: "Market match", hint: "Serves this exact market" },
  { key: "categoryMatch", label: "Category match", hint: "Buys this category" },
  { key: "proximity", label: "Proximity", hint: "Distance to the market" },
  { key: "acceptance", label: "Acceptance rate", hint: "Accepts offers they get" },
  { key: "completion", label: "Completion rate", hint: "Finishes accepted jobs" },
  { key: "rating", label: "Rating", hint: "Client rating" },
  { key: "responseTime", label: "Response time", hint: "Answers quickly" },
  { key: "languageMatch", label: "Language match", hint: "Speaks the requested language" },
  { key: "verification", label: "Verification", hint: "Verified badge" },
  { key: "disputePenalty", label: "Dispute penalty", hint: "Subtracted by dispute rate" },
  { key: "workloadPenalty", label: "Workload penalty", hint: "Per active job" },
  { key: "recentFailurePenalty", label: "Recent-failure penalty", hint: "Fades over 72 hours" },
  { key: "proximityScaleKm", label: "Proximity scale", hint: "Distance at which proximity reaches 0", suffix: "km" },
  { key: "maxWorkload", label: "Workload cap", hint: "Jobs counted for the penalty" },
  { key: "offerTimeoutMinutes", label: "Offer timeout", hint: "Before the next Sourcer is offered", suffix: "min" },
];
const none = { offered: 0, accepted: 0, rejected: 0, expired: 0, cancelledAfterAccept: 0, completed: 0, failed: 0, disputes: 0, avgResponseMinutes: null, rating: null, activeJobs: 0, lastFailureAt: null };
const area = (marketId: string) => ({ marketId, country: "NG", state: "Lagos", lga: null, city: null, radiusKm: null });
const SAMPLE: SourcerCandidate[] = [
  { id: "Verified veteran", name: "Verified veteran", verificationStatus: "verified", categories: ["electronics"], areas: [area("mkt_computer_village")], languages: ["en"], handling: [], isAvailable: true, stats: { ...none, offered: 50, accepted: 46, rejected: 3, expired: 1, completed: 44, failed: 2, avgResponseMinutes: 6, rating: 4.8, activeJobs: 1 } },
  { id: "Fast but unreliable", name: "Fast but unreliable", verificationStatus: "unverified", categories: ["electronics"], areas: [area("mkt_computer_village")], languages: ["en"], handling: [], isAvailable: true, stats: { ...none, offered: 30, accepted: 29, rejected: 0, expired: 1, completed: 18, failed: 9, disputes: 4, avgResponseMinutes: 2, rating: 3.9, activeJobs: 0 } },
  { id: "Brand new", name: "Brand new", verificationStatus: "pending", categories: ["electronics"], areas: [area("mkt_computer_village")], languages: ["en"], handling: [], isAvailable: true, stats: { ...none } },
  { id: "Busy top performer", name: "Busy top performer", verificationStatus: "verified", categories: ["electronics"], areas: [area("mkt_computer_village")], languages: ["en"], handling: [], isAvailable: true, stats: { ...none, offered: 90, accepted: 88, rejected: 1, expired: 1, completed: 86, failed: 1, avgResponseMinutes: 4, rating: 4.9, activeJobs: 5 } },
];
const SAMPLE_REQUEST = { category: "electronics", market: SEED_MARKETS.find((m) => m.id === "mkt_computer_village")!, country: "NG", state: "Lagos", lga: null, city: null, languages: [], handling: [], requireVerified: false };

export function AdminSourcerDispatchPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-sourcer-weights"], queryFn: () => adminRepository.getActiveSourcerWeights() });
  const hist = useQuery({ queryKey: ["admin-sourcer-weights-history"], queryFn: () => adminRepository.listSourcerWeightHistory() });
  const [w, setW] = useState<SourcerWeights | null>(null);
  useEffect(() => { if (data) setW(data); }, [data]);
  const problem = w ? validateSourcerWeights(w) : null;
  const ranked = useMemo(() => (w && !problem ? rankSourcers(SAMPLE, SAMPLE_REQUEST, w) : []), [w, problem]);
  if (isError) return <ErrorState message="Sourcer weights couldn't load." onRetry={() => void refetch()} />;
  if (isLoading || !w) return <Skeleton className="h-64" />;
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Sourcer dispatch" description="Tune and review the factors that rank eligible Sourcers for new requests." />
      <p className="text-[13.5px] text-body">Decides which Sourcer is offered a request first. Offers go to one Sourcer at a time; if they decline or time out, the next is offered. Only Sourcers who serve the market and category are ranked at all.</p>
      <Card className="grid gap-3 sm:grid-cols-3">
        {W_FIELDS.map((f) => <div key={f.key}><NumberField id={`sw-${f.key}`} label={f.label} value={w[f.key]} suffix={f.suffix} onChange={(n) => setW({ ...w, [f.key]: n })} /><p className="mt-0.5 text-[11.5px] text-body">{f.hint}</p></div>)}
      </Card>
      {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
      <div><h2 className="mb-2">Who would be offered first</h2>
        <ol className="space-y-1.5" aria-live="polite">{ranked.map((r) => (
          <li key={r.candidate.id} className="flex items-center justify-between rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]"><span><b className="mr-2 text-primary">#{r.rank}</b>{r.candidate.name}</span><span className="text-body">score {r.score.toFixed(1)}</span></li>))}</ol>
        <p className="mt-1.5 text-[12px] text-body">Previewed against four sample Sourcers for an electronics request at Computer Village, using the same scoring code dispatch runs.</p>
      </div>
      <button className="text-[13px] text-primary underline" onClick={() => setW(DEFAULT_SOURCER_WEIGHTS)}>Reset the fields to the shipped defaults</button>
      <PublishBar label="Publish Sourcer weights" disabled={Boolean(problem)} onPublish={async (note) => { try { await adminRepository.publishSourcerWeights(w, note); await qc.invalidateQueries({ queryKey: ["admin-sourcer-weights"] }); await qc.invalidateQueries({ queryKey: ["admin-sourcer-weights-history"] }); pushToast("success", "Sourcer weights published."); } catch (e) { pushToast("error", errMsg(e)); } }} />
      {(hist.data?.length ?? 0) > 1 && <div><h2 className="mb-2">History</h2><ul className="space-y-1.5">{hist.data!.slice(0, 8).map((h) => (
        <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2 text-[13px]"><span>Timeout {h.weights.offerTimeoutMinutes} min · market {h.weights.marketMatch} · rating {h.weights.rating}{h.note && <span className="text-body"> — {h.note}</span>}</span><span className="flex items-center gap-2 text-body">{new Date(h.createdAt).toLocaleDateString()}{h.isActive && <StatusBadge tone="success">active</StatusBadge>}</span></li>))}</ul></div>}
    </div>
  );
}

// ------------------------------------------------------------------ Category forms
const FIELD_TYPES: { v: SchemaField["type"]; l: string }[] = [{ v: "text", l: "Short text" }, { v: "textarea", l: "Long text" }, { v: "number", l: "Number" }, { v: "select", l: "Choice" }, { v: "boolean", l: "Yes / no" }];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
const camel = (s: string) => { const w = s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); return w.map((x, i) => (i === 0 ? x : x[0]!.toUpperCase() + x.slice(1))).join("").slice(0, 40); };

function FieldEditor({ f, i, n, all, lockedKeys, onChange, onMove, onRemove }: { f: SchemaField; i: number; n: number; all: SchemaField[]; lockedKeys: string[]; onChange: (f: SchemaField) => void; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  const before = all.slice(0, i).filter((x) => x.type === "select" || x.type === "boolean");
  const dep = f.showIf ? all.find((x) => x.key === f.showIf!.key) : undefined;
  return (
    <div className="space-y-2 rounded-control border border-border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[10rem] flex-1"><label htmlFor={`fl-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">Label clients see</label><input id={`fl-${i}`} className={inputCls} value={f.label} onChange={(e) => onChange({ ...f, label: e.target.value, key: lockedKeys.includes(f.key) || (f.key && f.key !== camel(f.label)) ? f.key : camel(e.target.value) })} /></div>
        <div><label htmlFor={`ft-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">Type</label><select id={`ft-${i}`} className={inputCls} value={f.type} onChange={(e) => { const type = e.target.value as SchemaField["type"]; const { options: _o, min: _m, unit: _u, ...rest } = f; onChange({ ...rest, type, ...(type === "select" ? { options: ["", ""] } : {}) }); }}>{FIELD_TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select></div>
        <label className="flex min-h-10 items-center gap-2 text-[13px]"><input type="checkbox" checked={Boolean(f.required)} onChange={(e) => onChange({ ...f, required: e.target.checked })} />Required</label>
        <div className="flex gap-1"><Button variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button><Button variant="ghost" aria-label="Move down" disabled={i === n - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button><Button variant="ghost" aria-label="Remove field" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button></div>
      </div>
      <p className="text-[12px] text-body">Stored as <code>{f.key || "—"}</code> (requests keep this key, so don't rename it once clients are using it).</p>
      {f.type === "select" && <div><label htmlFor={`fo-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">Options (one per line, at least two)</label><textarea id={`fo-${i}`} rows={3} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" value={(f.options ?? []).join("\n")} onChange={(e) => onChange({ ...f, options: e.target.value.split("\n") })} /></div>}
      <div className="grid gap-2 sm:grid-cols-3">
        {f.type === "number" && <><NumberField id={`fm-${i}`} label="Minimum" value={f.min ?? NaN} onChange={(v) => onChange({ ...f, min: Number.isFinite(v) ? v : undefined })} /><div><label htmlFor={`fu-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">Unit</label><input id={`fu-${i}`} className={inputCls} value={f.unit ?? ""} onChange={(e) => onChange({ ...f, unit: e.target.value || undefined })} placeholder="kg, days…" /></div></>}
        <div className="sm:col-span-2"><label htmlFor={`fh-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">Help text (optional)</label><input id={`fh-${i}`} className={inputCls} value={f.help ?? ""} onChange={(e) => onChange({ ...f, help: e.target.value || undefined })} /></div>
      </div>
      {before.length > 0 && <div className="flex flex-wrap items-end gap-2"><div><label htmlFor={`fs-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">Only show when…</label>
        <select id={`fs-${i}`} className={inputCls} value={f.showIf?.key ?? ""} onChange={(e) => { const k = e.target.value; if (!k) { const { showIf: _s, ...rest } = f; onChange(rest); return; } const d = all.find((x) => x.key === k)!; onChange({ ...f, showIf: { key: k, equals: d.type === "boolean" ? true : (d.options ?? [""])[0] ?? "" } }); }}><option value="">Always show</option>{before.map((b) => <option key={b.key} value={b.key}>{b.label || b.key}</option>)}</select></div>
        {f.showIf && dep && <div><label htmlFor={`fe-${i}`} className="mb-1 block text-[12.5px] font-medium text-body">is</label>{dep.type === "boolean" ? <select id={`fe-${i}`} className={inputCls} value={String(f.showIf.equals)} onChange={(e) => onChange({ ...f, showIf: { key: dep.key, equals: e.target.value === "true" } })}><option value="true">Yes</option><option value="false">No</option></select> : <select id={`fe-${i}`} className={inputCls} value={String(f.showIf.equals)} onChange={(e) => onChange({ ...f, showIf: { key: dep.key, equals: e.target.value } })}>{(dep.options ?? []).map((o) => <option key={o}>{o}</option>)}</select>}</div>}</div>}
    </div>
  );
}

export function AdminCategoriesPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-categories"], queryFn: () => adminRepository.listCategoryVersions() });
  const active = useMemo(() => (data ?? []).filter((c) => c.isActive).map((c) => c.schema), [data]);
  const [sel, setSel] = useState<string>("");
  const [draft, setDraft] = useState<CategorySchema | null>(null);
  const [isNew, setIsNew] = useState(false);
  useEffect(() => { if (!draft && active.length && !isNew) { const s = active.find((c) => c.id === sel) ?? active[0]!; setSel(s.id); setDraft(JSON.parse(JSON.stringify(s))); } }, [active, draft, isNew, sel]);
  if (isLoading) return <Skeleton className="h-64" />;
  if (isError) return <ErrorState message="Category forms couldn't load." onRetry={() => refetch()} />;
  const existingIds = active.map((c) => c.id);
  const original = isNew ? undefined : active.find((c) => c.id === draft?.id);
  const problems = draft ? validateCategorySchema(draft, { isNew, existingIds }) : [];
  const diff = draft ? schemaDiff(original, draft) : { added: [], removed: [], changed: [] };
  const dirty = Boolean(draft) && (isNew || JSON.stringify(original) !== JSON.stringify(draft));
  const pick = (id: string) => { setIsNew(false); setSel(id); setDraft(JSON.parse(JSON.stringify(active.find((c) => c.id === id)!))); };
  const setField = (i: number, f: SchemaField) => setDraft((d) => d && { ...d, fields: d.fields.map((x, j) => (j === i ? f : x)) });
  const move = (i: number, dlt: -1 | 1) => setDraft((d) => { if (!d) return d; const a = [...d.fields]; const j = i + dlt; if (j < 0 || j >= a.length) return d; [a[i], a[j]] = [a[j]!, a[i]!]; return { ...d, fields: a }; });
  const history = (data ?? []).filter((c) => c.categoryId === draft?.id).slice(0, 6);
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Request forms" description="Build the category forms clients use when they request a Sourcer. Published changes apply to new requests; existing requests keep their original answers." />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Category">
        {active.map((c) => <button key={c.id} onClick={() => pick(c.id)} aria-pressed={!isNew && sel === c.id} className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium ${!isNew && sel === c.id ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body"}`}>{c.label}</button>)}
        <button onClick={() => { setIsNew(true); setSel(""); setDraft({ id: "", label: "", allowCustomAttributes: true, fields: [] }); }} aria-pressed={isNew} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-dashed border-border px-3.5 text-[13px] font-medium text-primary"><Plus className="h-4 w-4" aria-hidden />New category</button>
      </div>
      {draft && (<>
        <Card className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor="cat-label" className="mb-1 block text-[12.5px] font-medium text-body">Category name</label><input id="cat-label" className={inputCls} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value, id: isNew ? slug(e.target.value) : draft.id })} /></div>
          <div><label htmlFor="cat-id" className="mb-1 block text-[12.5px] font-medium text-body">Id {isNew ? "" : "(fixed)"}</label><input id="cat-id" className={inputCls} value={draft.id} disabled={!isNew} onChange={(e) => setDraft({ ...draft, id: e.target.value })} /></div>
          <label className="flex min-h-10 items-center gap-2 self-end text-[13px]"><input type="checkbox" checked={draft.allowCustomAttributes} onChange={(e) => setDraft({ ...draft, allowCustomAttributes: e.target.checked })} />Clients may add their own details</label>
        </Card>
        <div className="space-y-2">
          {draft.fields.map((f, i) => <FieldEditor key={i} f={f} i={i} n={draft.fields.length} all={draft.fields} lockedKeys={(original?.fields ?? []).map((x) => x.key)} onChange={(nf) => setField(i, nf)} onMove={(d) => move(i, d)} onRemove={() => setDraft({ ...draft, fields: draft.fields.filter((_, j) => j !== i) })} />)}
          <Button variant="secondary" onClick={() => setDraft({ ...draft, fields: [...draft.fields, { key: "", label: "", type: "text" }] })}><Plus className="h-4 w-4" aria-hidden />Add a field</Button>
        </div>
        <FormPreview schema={draft} />
        {problems.length > 0 && <ul role="alert" className="list-disc space-y-0.5 rounded-control bg-danger/5 p-3 pl-6 text-[13px] text-danger">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {dirty && !isNew && (diff.added.length + diff.removed.length + diff.changed.length > 0) && <p className="text-[13px] text-body" aria-live="polite">This change: {[diff.added.length && `adds ${diff.added.join(", ")}`, diff.removed.length && `removes ${diff.removed.join(", ")}`, diff.changed.length && `changes ${diff.changed.join(", ")}`].filter(Boolean).join("; ")}.</p>}
        <PublishBar label={isNew ? "Publish new category" : "Publish this form"} disabled={problems.length > 0 || !dirty} summary={`${draft.label}: ${draft.fields.length} field${draft.fields.length === 1 ? "" : "s"}`}
          onPublish={async (note) => { try { await adminRepository.publishCategorySchema({ ...draft, fields: draft.fields.map((f) => ({ ...f, options: f.type === "select" ? (f.options ?? []).map((o) => o.trim()) : undefined })) }, note, existingIds, isNew); await qc.invalidateQueries({ queryKey: ["admin-categories"] }); await qc.invalidateQueries({ queryKey: ["category-schemas"] }); pushToast("success", "Form published."); setDraft(null); setIsNew(false); } catch (e) { pushToast("error", errMsg(e)); } }} />
        {history.length > 0 && <div><h2 className="mb-2">History</h2><ul className="space-y-1.5">{history.map((h) => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface px-3 py-2 text-[13px]"><span>{h.schema.fields.length} fields{h.note && <span className="text-body"> — {h.note}</span>}</span><span className="flex items-center gap-2 text-body">{new Date(h.createdAt).toLocaleDateString()}{h.isActive && <StatusBadge tone="success">active</StatusBadge>}</span></li>)}</ul></div>}
      </>)}
    </div>
  );
}

/** What the client will see — rendered from the same visibility and validation rules the request form uses. */
function FormPreview({ schema }: { schema: CategorySchema }) {
  const [attrs, setAttrs] = useState<Record<string, unknown>>({});
  const vis = schema.fields.filter((f) => !f.showIf || attrs[f.showIf.key] === f.showIf.equals);
  const res = validateCategoryAttributes(schema, attrs);
  return (
    <Card className="space-y-2">
      <h2 className="text-[14px]">Preview</h2>
      {vis.length === 0 ? <p className="text-[13px] text-body">No extra fields — clients just describe what they want.</p> : (
        <div className="grid gap-3 sm:grid-cols-2">{vis.map((f) => (
          <div key={f.key || f.label}><label className="mb-1 block text-[12.5px] font-medium text-body">{f.label || "(unnamed)"}{f.required && " *"}{f.unit && ` (${f.unit})`}</label>
            {f.type === "select" ? <select className={inputCls} value={String(attrs[f.key] ?? "")} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.value })}><option value="">Choose…</option>{(f.options ?? []).filter(Boolean).map((o) => <option key={o}>{o}</option>)}</select>
              : f.type === "boolean" ? <label className="flex min-h-10 items-center gap-2 text-[13px]"><input type="checkbox" checked={Boolean(attrs[f.key])} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.checked })} />Yes</label>
              : f.type === "textarea" ? <textarea rows={2} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.value })} />
              : <input className={inputCls} type={f.type === "number" ? "number" : "text"} onChange={(e) => setAttrs({ ...attrs, [f.key]: e.target.value })} />}
            {f.help && <p className="mt-0.5 text-[11.5px] text-body">{f.help}</p>}</div>))}</div>)}
      <p className="text-[12px] text-body" aria-live="polite">{res.ok ? "Would pass validation." : `Would be blocked: ${Object.values(res.errors)[0]}`}</p>
    </Card>
  );
}

// ------------------------------------------------------------------ Audit log
const TYPES = [["", "Everything"], ["sourcer", "Sourcers"], ["order", "Orders"], ["sourcing_request", "Sourcing"], ["fee_rule", "Delivery fees"], ["commission_config", "Commission"], ["dispatch_config", "Delivery dispatch"], ["sourcer_dispatch_config", "Sourcer dispatch"], ["category_schema", "Request forms"], ["payout_profile", "Payout accounts"]] as const;
export function AdminAuditPage() {
  const [type, setType] = useState(""); const [q, setQ] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-audit", type, q], queryFn: () => adminRepository.listAudit({ entityType: type || undefined, query: q || undefined }) });
  return (
    <div className="space-y-5">
      <ScreenHeader eyebrow="ADMIN WORKSPACE" title="Audit log" description="A read-only record of decisions, published settings and resolutions. Entries cannot be edited from this screen." />
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="audit-type">Type</label>
        <select id="audit-type" className="min-h-10 rounded-control border border-border px-3 text-[13.5px]" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <label className="sr-only" htmlFor="audit-q">Search</label>
        <input id="audit-q" type="search" className="min-h-10 min-w-[14rem] flex-1 rounded-control border border-border px-3 text-[13.5px]" placeholder="Search by person, action or reason" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {isLoading ? <Skeleton className="h-48" /> : isError ? <ErrorState message="The audit log couldn't load." onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={ScrollText} title="Nothing recorded yet" description="Decisions and published settings will appear here as they happen." /> : (
        <ul className="space-y-1.5">{data.map((a) => (
          <li key={a.id} className="rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-ink">{a.action.replace(/_/g, " ").toLowerCase()}</span><span className="text-[12px] text-body">{new Date(a.at).toLocaleString()}</span></div>
            <p className="text-body">{a.summary}</p>
            <p className="text-[12px] text-body">{a.actorName ?? "System"} · {a.entityType}{a.entityId ? ` · ${a.entityId.slice(0, 12)}` : ""}</p>
          </li>))}</ul>)}
    </div>
  );
}
