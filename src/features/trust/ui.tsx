import type { ReactNode } from "react";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const label = (s: string) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const TONES: Record<string, StatusTone> = { open: "pending", opened: "pending", assigned: "active", awaiting_user: "warning", under_investigation: "active", investigating: "active", escalated: "danger", resolved: "success", closed: "neutral", proposal_out: "info", accepted: "success", executing: "active", jury_voting: "info", decided: "info", appealed: "warning", withdrawn: "neutral", verified: "success", rejected: "danger", suspended: "danger", draft: "neutral", submitted: "pending", automated_pending: "pending", manual_review: "warning", info_requested: "warning", passed: "success", failed: "danger", pending: "pending", needs_review: "warning", expired: "danger", not_started: "neutral", uploaded: "pending" };
export function Status({ value }: { value: string }) { return <StatusBadge tone={TONES[value] ?? "neutral"}>{label(value)}</StatusBadge>; }

export function Field({ id, label: l, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div><label htmlFor={id} className="mb-1 block text-[13px] font-medium text-ink">{l}</label>{children}{hint && <p className="mt-1 text-[12px] text-body">{hint}</p>}</div>;
}
export const inputCls = "min-h-10 w-full rounded-control border border-border bg-surface px-3 text-[13.5px]";
export const areaCls = "w-full rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]";

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { key: T; label: string }[] }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-border/80">
      {items.map((i) => <button key={i.key} role="tab" aria-selected={value === i.key} onClick={() => onChange(i.key)} className={`min-h-11 whitespace-nowrap border-b-[2.5px] px-3.5 text-[13px] font-semibold ${value === i.key ? "border-primary text-primary" : "border-transparent text-body hover:text-ink"}`}>{i.label}</button>)}
    </div>
  );
}
export function PageHeader({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <header className="flex flex-col justify-between gap-4 rounded-[20px] border border-border/80 bg-surface px-5 py-6 shadow-subtle sm:flex-row sm:items-end sm:px-6">
      <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-primary">TRUST &amp; SUPPORT</p><h1 className="mt-1.5 !text-[25px] !font-semibold !leading-tight !tracking-[-0.035em] sm:!text-[29px]">{title}</h1>{sub && <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-body sm:text-[13.5px]">{sub}</p>}</div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}
