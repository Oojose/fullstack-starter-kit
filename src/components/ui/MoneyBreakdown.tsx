import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { money } from "@/lib/format";
import { STAGE_LABEL, STAGE_ORDER, type Breakdown, type Stage } from "@/lib/breakdown";

/** Spec §44: where the money goes (every party, every amount) and where it is in the settlement process. */
export function MoneyBreakdown({ breakdown, stage, currency, title = "Where the money goes" }: { breakdown: Breakdown | null; stage: Stage; currency: string; title?: string }) {
  const off = stage === "disputed" || stage === "refunded" || stage === "closed_unfunded";
  const idx = STAGE_ORDER.indexOf(stage);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2>{title}</h2>{off && <StatusBadge tone={stage === "disputed" ? "danger" : stage === "refunded" ? "warning" : "neutral"}>{STAGE_LABEL[stage]}</StatusBadge>}</div>
      {!off && (
        <ol className="flex flex-wrap gap-x-1 gap-y-1 text-[12px]" aria-label="Settlement status">
          {STAGE_ORDER.filter((s) => !(s === "inspection_period" && stage !== "inspection_period")).map((s) => {
            const i = STAGE_ORDER.indexOf(s); const state = i < idx ? "done" : i === idx ? "now" : "todo";
            return <li key={s} aria-current={state === "now" ? "step" : undefined} className={`rounded-full px-2.5 py-1 ${state === "now" ? "bg-primary text-primary-foreground" : state === "done" ? "bg-success-subtle text-ink" : "bg-canvas text-body"}`}>{state === "done" ? "✓ " : ""}{STAGE_LABEL[s]}</li>;
          })}
        </ol>
      )}
      {breakdown ? (
        <>
          <dl className="divide-y divide-border text-[13.5px]">
            {breakdown.lines.map((l) => (
              <div key={l.key} className="flex items-baseline justify-between gap-3 py-1.5"><dt>{l.label}{l.note && <span className="block text-[11.5px] text-body">{l.note}</span>}</dt><dd className="font-medium">{money(l.amountMinor / 100, currency)}</dd></div>
            ))}
            {breakdown.refundableMinor != null && breakdown.refundableMinor > 0 && <div className="flex items-baseline justify-between gap-3 py-1.5 text-success"><dt>Refundable to the client</dt><dd className="font-medium">{money(breakdown.refundableMinor / 100, currency)}</dd></div>}
            <div className="flex items-baseline justify-between gap-3 pt-2 text-[14px] font-semibold"><dt>Total paid in</dt><dd>{money(breakdown.totalMinor / 100, currency)}</dd></div>
          </dl>
        </>
      ) : <p className="text-[13px] text-body">The exact split is shown here once the contract is set.</p>}
    </Card>
  );
}
