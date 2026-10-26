import { useState } from "react";
import { MapPin, Check, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { locationsRepository, type GeocodeCandidate } from "@/lib/repositories";

/** A resolved place. `precise` is false when we only know the city (manual fallback or demo gazetteer),
 *  so callers can say "approximate" instead of implying street-level accuracy. */
export interface PickedLocation { city: string; label: string; latitude?: number; longitude?: number; precise: boolean }

type Phase = "idle" | "searching" | "pick" | "fallback";

/**
 * One interaction for "where?": type, press Enter, confirm. If lookup isn't configured or finds nothing,
 * the person is never blocked — they can continue with just the city and we say distance will be approximate.
 */
export function LocationPicker({ id, label, placeholder, value, onChange, hint }: {
  id: string; label: string; placeholder: string; value: PickedLocation | null; onChange: (v: PickedLocation | null) => void; hint?: string;
}) {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [candidates, setCandidates] = useState<GeocodeCandidate[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const accept = (c: GeocodeCandidate, approximate?: boolean) => {
    onChange({ city: c.city ?? text.trim(), label: c.formattedAddress, latitude: c.latitude, longitude: c.longitude, precise: !approximate });
    setPhase("idle"); setMessage(null);
  };

  const find = async () => {
    if (!text.trim()) return;
    setPhase("searching"); setMessage(null);
    try {
      const r = await locationsRepository.geocode(text);
      if (r.status === "ok" && r.latitude != null && r.longitude != null) {
        accept({ formattedAddress: r.formattedAddress ?? text.trim(), latitude: r.latitude, longitude: r.longitude, city: r.city }, r.approximate);
      } else if (r.status === "ambiguous" && r.candidates?.length) {
        setCandidates(r.candidates); setPhase("pick");
      } else {
        setMessage(r.status === "not_found" ? "We couldn't find that place." : "Address lookup isn't available right now.");
        setPhase("fallback");
      }
    } catch {
      setMessage("Address lookup isn't available right now."); setPhase("fallback");
    }
  };

  if (value) {
    return (
      <div>
        <p className="mb-1 block text-[13px] font-medium">{label}</p>
        <div className="flex items-center justify-between gap-2 rounded-control border border-success/30 bg-success-subtle px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-[13.5px]"><Check className="h-4 w-4 shrink-0 text-success" aria-hidden /><span className="truncate">{value.label}</span></div>
          <button type="button" onClick={() => { onChange(null); setText(""); }} className="min-h-10 shrink-0 px-2 text-[13px] font-medium text-primary hover:underline">Change</button>
        </div>
        {!value.precise && <p className="mt-1 text-[12px] text-body">{value.latitude != null ? "Approximate location (city/district centre) — the distance and fee estimate will be approximate." : "City only — distance can't be calculated, so the delivery estimate will be approximate."}</p>}
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">{label}</label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-body" aria-hidden />
          <input id={id} value={text} onChange={(e) => { setText(e.target.value); if (phase !== "searching") setPhase("idle"); }} placeholder={placeholder}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); find(); } }} autoComplete="street-address"
            className="min-h-10 w-full rounded-control border border-border py-2 pl-9 pr-3 text-[13.5px]" />
        </div>
        <Button type="button" variant="secondary" loading={phase === "searching"} disabled={!text.trim()} onClick={find}><Search className="h-4 w-4" aria-hidden />Find</Button>
      </div>
      {hint && phase === "idle" && <p className="mt-1 text-[12px] text-body">{hint}</p>}
      {phase === "pick" && (
        <ul className="mt-2 space-y-1 rounded-control border border-border bg-surface p-1.5" aria-label="Did you mean">
          <li className="px-2 py-1 text-[12px] text-body">Did you mean…</li>
          {candidates.map((c) => <li key={`${c.latitude},${c.longitude}`}><button type="button" onClick={() => accept(c, true)} className="min-h-10 w-full rounded-control px-2.5 text-left text-[13.5px] hover:bg-canvas">{c.formattedAddress}</button></li>)}
        </ul>
      )}
      {phase === "fallback" && (
        <div role="status" className="mt-2 space-y-2 rounded-control bg-warning-subtle p-3 text-[13px]">
          <p>{message} You can continue with “{text.trim()}” as the city — the distance estimate will be approximate.</p>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => onChange({ city: text.trim(), label: text.trim(), precise: false })}>Use “{text.trim()}”</Button>
            <Button type="button" variant="ghost" onClick={() => setPhase("idle")}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  );
}
