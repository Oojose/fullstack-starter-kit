import { useId, useRef, type ReactNode } from "react";
import { useSearchParams } from "@/lib/router-compat";
import { clsx } from "clsx";

export interface TabDef { id: string; label: string; badge?: number; panel: ReactNode }

/** URL-backed tabs (?tab=…) so every tab is linkable and the back button works. WAI-ARIA tabs pattern: arrow keys, Home/End, roving tabindex. */
export function Tabs({ tabs, param = "tab", label }: { tabs: TabDef[]; param?: string; label: string }) {
  const [params, setParams] = useSearchParams();
  const uid = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(0, tabs.findIndex((t) => t.id === params.get(param)));
  const select = (i: number) => { const next = new URLSearchParams(params); next.set(param, tabs[i]!.id); setParams(next, { replace: true }); refs.current[i]?.focus(); };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const last = tabs.length - 1;
    const to = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (to >= 0) { e.preventDefault(); select(to); }
  };
  return (
    <div>
      <div role="tablist" aria-label={label} className="mb-5 flex gap-1 overflow-x-auto border-b border-border/80">
        {tabs.map((t, i) => (
          <button key={t.id} ref={(el) => { refs.current[i] = el; }} role="tab" id={`${uid}-t-${t.id}`} aria-selected={i === current} aria-controls={`${uid}-p-${t.id}`} tabIndex={i === current ? 0 : -1}
            onClick={() => select(i)} onKeyDown={(e) => onKey(e, i)}
            className={clsx("-mb-px flex min-h-12 items-center gap-2 whitespace-nowrap border-b-[2.5px] px-3.5 text-[13.5px] font-semibold", i === current ? "border-primary text-primary" : "border-transparent text-body hover:text-ink")}>
            {t.label}{t.badge ? <span className="rounded-full bg-primary-subtle px-1.5 text-[11px] font-semibold text-primary" aria-label={`${t.badge} waiting`}>{t.badge}</span> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${uid}-p-${tabs[current]!.id}`} aria-labelledby={`${uid}-t-${tabs[current]!.id}`} tabIndex={0} className="outline-none focus-visible:ring-2 focus-visible:ring-primary">{tabs[current]!.panel}</div>
    </div>
  );
}
