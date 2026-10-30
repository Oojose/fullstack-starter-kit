import type { ReactNode } from "react";
import { Link } from "@/lib/router-compat";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { NextStep } from "./nextStep";

/** The few things a person can start from Home. Real links, so they work with keyboard, screen readers and "open in new tab". */
export function QuickActions({ actions }: { actions: { label: string; href: string; primary?: boolean }[] }) {
  return (
    <nav aria-label="Start something" className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Link key={a.href} to={a.href} className={a.primary
          ? "inline-flex min-h-10 items-center rounded-control bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-primary-hover"
          : "inline-flex min-h-10 items-center rounded-control border border-border bg-surface px-4 text-[13.5px] font-medium hover:bg-canvas"}>{a.label}</Link>
      ))}
    </nav>
  );
}

/** A number with a plain-English label. `help` says exactly what is counted, so nobody has to guess. */
export function Stat({ label, value, help, tone }: { label: string; value: ReactNode; help?: string; tone?: "warning" }) {
  return (
    <Card>
      <p className="text-meta uppercase text-body">{label}</p>
      <p className={`text-[26px] font-semibold ${tone === "warning" ? "text-warning" : ""}`}>{value}</p>
      {help && <p className="text-[12px] text-body">{help}</p>}
    </Card>
  );
}

export function StepBadge({ step }: { step: NextStep }) {
  return <StatusBadge tone={step.tone === "risk" ? "warning" : step.tone === "action" ? "pending" : step.tone === "done" ? "success" : "neutral"}>{step.label}</StatusBadge>;
}

/** "Needs you" list: each row says what to do and links straight to where to do it. Empty state is a calm sentence, not a blank space. */
export function AttentionList({ title, rows, empty }: { title: string; rows: { id: string; title: string; subtitle?: string; step: NextStep; href: string }[]; empty: string }) {
  return (
    <section aria-labelledby="attention-h" className="space-y-2">
      <h2 id="attention-h">{title}{rows.length > 0 && <span className="ml-2 text-[13px] font-medium text-primary">{rows.length}</span>}</h2>
      {rows.length === 0 ? <Card><p className="text-[13.5px] text-body">{empty}</p></Card> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={r.href} className="block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <Card className="flex flex-wrap items-center justify-between gap-2 transition-colors hover:bg-canvas">
                  <div className="min-w-0"><p className="truncate text-[13.5px] font-medium">{r.title}</p>{r.subtitle && <p className="truncate text-[12.5px] text-body">{r.subtitle}</p>}</div>
                  <div className="flex items-center gap-2"><StepBadge step={r.step} /><span className="text-[13px] font-medium text-primary" aria-hidden>Open →</span></div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
