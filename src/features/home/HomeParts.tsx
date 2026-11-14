import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "@/lib/router-compat";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { NextStep } from "./nextStep";

/** A calm, consistent opening for every role workspace. */
export function WorkspaceIntro({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children?: ReactNode }) {
  return (
    <header className="relative overflow-hidden rounded-[20px] border border-border bg-surface px-5 py-6 shadow-subtle sm:px-7 sm:py-8">
      <div aria-hidden className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full bg-primary-subtle opacity-80 blur-3xl" />
      <div className="relative max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</p>
        <h1 className="mt-2 max-w-[18ch] !text-[30px] !font-semibold !leading-[1.12] !tracking-[-0.035em] sm:!text-[38px]">{title}</h1>
        <p className="mt-3 max-w-xl text-[14px] leading-relaxed text-body sm:text-[15px]">{description}</p>
        {children && <div className="mt-5">{children}</div>}
      </div>
    </header>
  );
}

/** The few things a person can start from Home. Real links, so they work with keyboard, screen readers and "open in new tab". */
export function QuickActions({ actions }: { actions: { label: string; href: string; primary?: boolean }[] }) {
  return (
    <nav aria-label="Start something" className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Link key={a.href} to={a.href} className={a.primary
          ? "inline-flex min-h-11 items-center gap-2 rounded-control bg-primary px-4 text-[13.5px] font-semibold text-primary-foreground shadow-sm transition-all duration-local hover:-translate-y-px hover:bg-primary-hover"
          : "inline-flex min-h-11 items-center gap-2 rounded-control border border-border bg-surface px-4 text-[13.5px] font-medium text-ink transition-colors duration-local hover:border-primary/40 hover:bg-primary-subtle"}>
          {a.label}{a.primary && <ArrowUpRight className="h-4 w-4" aria-hidden />}
        </Link>
      ))}
    </nav>
  );
}

/** A number with a plain-English label. `help` says exactly what is counted, so nobody has to guess. */
export function Stat({ label, value, help, tone }: { label: string; value: ReactNode; help?: string; tone?: "warning" }) {
  return (
    <Card className="h-full transition-[border-color,box-shadow,transform] duration-local hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-subtle">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-body">{label}</p>
      <p className={`mt-2 text-[27px] font-semibold leading-tight tracking-tight tabular-nums ${tone === "warning" ? "text-warning" : "text-ink"}`}>{value}</p>
      {help && <p className="mt-1.5 text-[12px] leading-relaxed text-body">{help}</p>}
    </Card>
  );
}

export function StepBadge({ step }: { step: NextStep }) {
  return <StatusBadge tone={step.tone === "risk" ? "warning" : step.tone === "action" ? "pending" : step.tone === "done" ? "success" : "neutral"}>{step.label}</StatusBadge>;
}

/** "Needs you" list: each row says what to do and links straight to where to do it. */
export function AttentionList({ title, rows, empty }: { title: string; rows: { id: string; title: string; subtitle?: string; step: NextStep; href: string }[]; empty: string }) {
  return (
    <section aria-labelledby="attention-h" className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-body">YOUR QUEUE</p><h2 id="attention-h" className="mt-1 !text-[19px] !tracking-tight">{title}</h2></div>
        {rows.length > 0 && <span className="rounded-full bg-primary-subtle px-2.5 py-1 text-[12px] font-semibold text-primary tabular-nums">{rows.length}</span>}
      </div>
      {rows.length === 0 ? <Card className="border-dashed bg-surface/70"><p className="text-[13.5px] text-body">{empty}</p></Card> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={r.href} className="group block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                <Card className="flex flex-wrap items-center justify-between gap-3 transition-all duration-local group-hover:border-primary/40 group-hover:shadow-subtle">
                  <div className="min-w-0"><p className="truncate text-[14px] font-semibold text-ink">{r.title}</p>{r.subtitle && <p className="mt-0.5 truncate text-[12.5px] text-body">{r.subtitle}</p>}</div>
                  <div className="flex items-center gap-2"><StepBadge step={r.step} /><span className="text-primary transition-transform group-hover:translate-x-0.5" aria-hidden><ArrowUpRight className="h-4 w-4" /></span></div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
