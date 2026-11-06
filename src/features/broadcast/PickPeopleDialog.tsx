import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Handshake } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { PartyFinder } from "@/components/ui/PartyFinder";
import { type PartyMatch } from "@/lib/repositories";
import { broadcastsRepository } from "@/lib/repositories/broadcasts";

type Row = { id: string; name: string; detail: string; verified: boolean; tradedWith: number };

/**
 * "Choose who sees this": sellers you have traded with, plus anyone you find by their exact phone number or username. There is no area-wide list to browse:
 * if you pick no one, TES sends the request to matching sellers itself and you never see who they are.
 * A native <dialog>: focus is trapped, Esc closes, and screen readers announce it as a dialog.
 */
export function PickPeopleDialog({ open, onClose, selected, onChange }: {
  open: boolean; onClose: () => void; selected: string[]; onChange: (ids: string[]) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [found, setFound] = useState<PartyMatch[]>([]);
  const [finderKey, setFinderKey] = useState(0);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  const traded = useQuery({ queryKey: ["trading-partners"], queryFn: () => broadcastsRepository.tradingPartners(), enabled: open });

  const rows: Row[] = [
    ...(traded.data ?? []).map((c) => ({
      id: c.userId, name: c.name, verified: c.verified, tradedWith: c.ordersTogether,
      detail: ["Seller", c.city, c.trustScore != null && c.trustScore > 0 ? `trust ${Math.round(c.trustScore)}` : null, c.onTimeRate != null && c.onTimeRate > 0 ? `${Math.round(c.onTimeRate * 100)}% on time` : null].filter(Boolean).join(" · "),
    })),
    ...found.filter((f) => !(traded.data ?? []).some((c) => c.userId === f.id)).map((f) => ({
      id: f.id, name: f.business ?? f.name, verified: f.verified, tradedWith: 0, detail: `${f.roles.includes("seller") ? "Seller" : "Sourcer"} · ${f.username}`,
    })),
  ];
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const add = (p: PartyMatch | null) => {
    if (!p) return;
    if (!p.roles.some((r) => r === "seller" || r === "sourcer")) return;   // a buyer or transporter cannot take a request
    setFound((f) => (f.some((x) => x.id === p.id) ? f : [...f, p]));
    if (!selected.includes(p.id)) onChange([...selected, p.id]);
    setFinderKey((k) => k + 1);
  };

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="pick-h" className="w-[min(32rem,92vw)] rounded-card border border-border bg-surface p-0 text-ink backdrop:bg-black/40">
      <div className="space-y-3 p-4">
        <h2 id="pick-h">Choose who sees your request</h2>
        <p className="text-[13px] text-body">Pick sellers you have traded with, or add someone with their exact phone number or username. If you pick no one, matching sellers nearby are notified and the first to accept gets the order.</p>
        <PartyFinder key={finderKey} label="Add someone" selected={null} onSelect={add} />
        {traded.isLoading && <p className="text-[13px] text-body" role="status">Loading people you have traded with…</p>}
        {traded.isError && <p role="alert" className="text-[13px] text-danger">Couldn't load your past sellers. You can still add someone above or send to everyone nearby.</p>}
        {rows.length > 0 && (
          <fieldset className="max-h-60 space-y-1 overflow-y-auto">
            <legend className="sr-only">People who could take this request</legend>
            {rows.map((c) => (
              <label key={c.id} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-control border border-border px-3 py-2 hover:bg-canvas">
                <input type="checkbox" className="mt-1 h-4 w-4" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium">{c.name}
                    {c.tradedWith > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-primary-subtle px-2 py-0.5 text-[11.5px] font-medium text-primary"><Handshake className="h-3 w-3" aria-hidden />Traded {c.tradedWith}×</span>}
                    {c.verified && <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-success"><BadgeCheck className="h-3.5 w-3.5" aria-hidden />Verified</span>}
                  </span>
                  <span className="block text-[12px] text-body">{c.detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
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
