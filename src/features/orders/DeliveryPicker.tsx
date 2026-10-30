import { useQuery } from "@tanstack/react-query";
import { ordersRepository } from "@/lib/repositories";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { SelectionMode } from "@/lib/contract";
import type { VehicleMode } from "@/types/domain";

export interface Selection { mode: SelectionMode; agentId: string | null }
const MODES: { id: SelectionMode; label: string; help: string }[] = [
  { id: "tes_auto", label: "TES picks for me", help: "The best-ranked eligible transporter is offered the job first; if they decline, the next one is." },
  { id: "seller_selects", label: "I'll choose the transporter", help: "Only the transporter you choose is offered the job." },
  { id: "buyer_seller_agree", label: "The buyer and I agree on one", help: "You propose a transporter; the job is offered only once the buyer agrees too." },
  { id: "tes_recommended", label: "Recommend one to me", help: "See TES's ranked suggestions, then accept one, pick another, or let TES assign automatically." },
];
/** The modes allowed once the order is already funded (e.g. a transporter declined and the seller must choose again). */
export const ALL_MODES = MODES.map((m) => m.id);

/** The seller's choice of HOW the transporter is picked, with the eligible transporters and the numbers behind the ranking. */
export function DeliveryPicker({ orderId, deliveryMode, value, onChange, modes = ALL_MODES }: { orderId: string; deliveryMode: VehicleMode; value: Selection; onChange: (s: Selection) => void; modes?: SelectionMode[] }) {
  const needsList = value.mode !== "tes_auto";
  const { data, isLoading } = useQuery({ queryKey: ["delivery-candidates", orderId, deliveryMode], queryFn: () => ordersRepository.deliveryCandidates(orderId, deliveryMode), enabled: needsList });
  const shown = value.mode === "tes_recommended" ? (data ?? []).slice(0, 3) : data ?? [];
  const help = MODES.find((m) => m.id === value.mode)!.help;
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="How should the transporter be chosen?" className="space-y-1.5">
        <p className="text-[13px] font-medium">Who delivers it?</p>
        {MODES.filter((m) => modes.includes(m.id)).map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={value.mode === m.id} onClick={() => onChange({ mode: m.id, agentId: null })}
            className={`flex min-h-10 w-full items-center gap-2 rounded-control border px-3 text-left text-[13px] font-medium ${value.mode === m.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>
            <span className={`h-3.5 w-3.5 shrink-0 rounded-full border ${value.mode === m.id ? "border-primary bg-primary" : "border-border"}`} aria-hidden />{m.label}
          </button>
        ))}
        <p className="text-[12px] text-body">{help}</p>
      </div>
      {needsList && (
        <div aria-live="polite">
          {isLoading ? <p className="text-[12.5px] text-body">Finding eligible transporters…</p>
            : shown.length === 0 ? <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">No eligible {deliveryMode} transporter serves your pickup city right now{value.mode === "tes_recommended" ? " — TES will keep looking if you let it assign automatically" : ""}.</p>
            : (
              <ul className="space-y-1.5" aria-label="Eligible transporters">
                {shown.map((c) => {
                  const rate = c.completed + c.failed > 0 ? Math.round((c.completed / (c.completed + c.failed)) * 100) : null;
                  const picked = value.agentId === c.agentId;
                  return (
                    <li key={c.agentId}><button type="button" aria-pressed={picked} onClick={() => onChange({ mode: value.mode, agentId: picked ? null : c.agentId })}
                      className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-control border px-3 py-2 text-left ${picked ? "border-primary/40 bg-primary-subtle" : "border-border bg-surface hover:bg-canvas"}`}>
                      <span><span className="block text-[13.5px] font-medium">{c.name}{value.mode === "tes_recommended" && c.rank === 1 && <span className="ml-2"><StatusBadge tone="success">top pick</StatusBadge></span>}</span>
                        <span className="block text-[12px] text-body">{rate != null && c.rating > 0 ? `${c.rating.toFixed(1)}★` : "New"} · {rate != null ? `${rate}% completed` : "no history yet"} · {c.activeWorkload} job{c.activeWorkload === 1 ? "" : "s"} now</span></span>
                      <span className="text-[12px] text-body">score {c.score.toFixed(0)}</span>
                    </button></li>
                  );
                })}
              </ul>
            )}
          {value.mode === "tes_recommended" && shown.length > 0 && !value.agentId && <p className="mt-1.5 text-[12px] text-body">Choose one of these, or confirm without choosing to let TES assign automatically.</p>}
        </div>
      )}
    </div>
  );
}

/** A pick is required for every mode except TES-auto and TES-recommended (where no pick means "assign automatically"). */
export const selectionComplete = (s: Selection) => s.mode === "tes_auto" || s.mode === "tes_recommended" || Boolean(s.agentId);
