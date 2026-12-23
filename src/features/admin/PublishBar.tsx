import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";

/** Every config change needs a reason (it lands in the audit log) and an explicit confirmation —
 *  these values move real money, so a single stray click must not publish them. */
export function PublishBar({ label, onPublish, disabled, summary, defaultNote }: { label: string; onPublish: (note: string) => Promise<void>; disabled?: boolean; summary?: string; defaultNote?: string }) {
  const [note, setNote] = useState(defaultNote ?? "");
  useEffect(() => { if (defaultNote !== undefined) setNote(defaultNote); }, [defaultNote]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await onPublish(note.trim()); setNote(""); setConfirming(false); } catch { /* Keep the reason and confirmation open so a failed publish is never mistaken for success. */ } finally { setBusy(false); } };
  return (
    <div className="space-y-2 rounded-card border border-border bg-surface p-4">
      <label htmlFor="publish-note" className="text-[13px] font-medium">Why are you changing this?</label>
      <input id="publish-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Recorded in the audit log" className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]" />
      {!confirming ? (
        <Button disabled={disabled || !note.trim()} onClick={() => setConfirming(true)}>{label}</Button>
      ) : (
        <div role="alert" className="space-y-2 rounded-control bg-warning-subtle p-3 text-[13px]">
          <p className="font-medium text-ink">Publish now? This applies to new orders immediately; orders already funded keep their locked terms.</p>
          {summary && <p className="text-body">{summary}</p>}
          <div className="flex gap-2"><Button loading={busy} onClick={run}>Yes, publish</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button></div>
        </div>
      )}
    </div>
  );
}

export function NumberField({ id, label, value, onChange, step = 1, suffix }: { id: string; label: string; value: number; onChange: (n: number) => void; step?: number; suffix?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[12.5px] font-medium text-body">{label}</label>
      <div className="flex items-center gap-1.5">
        <input id={id} type="number" inputMode="decimal" step={step} min={0} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]" />
        {suffix && <span className="text-[12.5px] text-body">{suffix}</span>}
      </div>
    </div>
  );
}
