import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Handshake } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { broadcastsRepository, type BroadcastCandidate } from "@/lib/repositories/broadcasts";

/**
 * "Choose who sees this": sellers and Sourcers in the buyer's area who cover the item, with anyone they have traded with before first.
 * A native <dialog>: focus is trapped, Esc closes, and screen readers announce it as a dialog.
 */
export function PickPeopleDialog({ open, onClose, query, selected, onChange }: {
  open: boolean; onClose: () => void; selected: string[]; onChange: (ids: string[]) => void;
  query: { city: string; state?: string; category: string; item: string; radiusKm: number; latitude?: number | null; longitude?: number | null };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  const q = useQuery({ queryKey: ["broadcast-candidates", query], queryFn: () => broadcastsRepository.candidates(query), enabled: open && query.city.trim().length >= 2 });
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const rows: BroadcastCandidate[] = q.data ?? [];
  const label = (c: BroadcastCandidate) => [c.kind === "sourcer" ? "Sourcer" : "Seller", c.city, c.trustScore != null ? `trust ${Math.round(c.trustScore)}` : null, c.onTimeRate != null && c.onTimeRate > 0 ? `${Math.round(c.onTimeRate * 100)}% on time` : null].filter(Boolean).join(" · ");
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="pick-h" className="w-[min(32rem,92vw)] rounded-card border border-border bg-surface p-0 text-ink backdrop:bg-black/40">
      <div className="space-y-3 p-4">
        <h2 id="pick-h">Choose who sees your request</h2>
        <p className="text-[13px] text-body">People you've traded with come first. If you pick no one, everyone matching in your area is notified and the first to accept gets the order.</p>
        {q.isLoading && <p className="text-[13px] text-body" role="status">Looking in {query.city}…</p>}
        {q.isError && <p role="alert" className="text-[13px] text-danger">Couldn't load the list. You can still send to everyone nearby.</p>}
        {q.data && rows.length === 0 && <p className="text-[13px] text-body">No registered sellers or Sourcers match yet. Send to everyone nearby and anyone who joins can respond.</p>}
        <fieldset className="max-h-72 space-y-1 overflow-y-auto">
          <legend className="sr-only">People who could take this request</legend>
          {rows.map((c) => (
            <label key={`${c.kind}-${c.userId}`} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-control border border-border px-3 py-2 hover:bg-canvas">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={selected.includes(c.userId)} onChange={() => toggle(c.userId)} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium">{c.name}
                  {c.tradedBefore && <span className="inline-flex items-center gap-1 rounded-full bg-primary-subtle px-2 py-0.5 text-[11.5px] font-medium text-primary"><Handshake className="h-3 w-3" aria-hidden />Traded {c.ordersTogether}×</span>}
                  {c.verified && <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-success"><BadgeCheck className="h-3.5 w-3.5" aria-hidden />Verified</span>}
                </span>
                <span className="block text-[12px] text-body">{label(c)}{!c.inArea ? " · outside your area" : ""}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[12.5px] text-body" aria-live="polite">{selected.length === 0 ? "Everyone nearby" : `${selected.length} chosen`}</span>
          <div className="flex gap-2">
            {selected.length > 0 && <Button variant="ghost" onClick={() => onChange([])}>Clear</Button>}
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
