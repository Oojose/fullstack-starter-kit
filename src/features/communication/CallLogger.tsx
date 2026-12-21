import { useState } from "react";
import { openExternal } from "@/lib/safe-url";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone, Video, MessageCircle, Send as TelegramIcon } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { callsRepository, type CallChannel, type CallOutcome } from "@/lib/repositories/calls";
import { pushToast } from "@/lib/toast-store";

const OUTCOMES: { id: CallOutcome; label: string }[] = [
  { id: "completed", label: "Completed" }, { id: "missed", label: "Missed" },
  { id: "no_answer", label: "No answer" }, { id: "failed", label: "Failed" },
];

/**
 * In-app calls use private Daily rooms when configured. WhatsApp/Telegram links open the
 * external app only; TES cannot place or monitor those calls. Outcomes are logged separately.
 */
type Scope = { orderId: string; dealId?: never } | { dealId: string; orderId?: never };
type Props = Scope & { counterpartyId: string; counterpartyPhone?: string; counterpartyTelegram?: string };

export function CallLogger({ counterpartyId, counterpartyPhone, counterpartyTelegram, ...scope }: Props) {
  const qc = useQueryClient();
  const [logging, setLogging] = useState<CallChannel | null>(null);
  const [outcome, setOutcome] = useState<CallOutcome>("completed");
  const [minutes, setMinutes] = useState("");
  const [note, setNote] = useState("");

  const log = useMutation({
    mutationFn: () => callsRepository.log({
      ...scope, counterpartyId, channel: logging!, outcome,
      durationSeconds: minutes ? Number(minutes) * 60 : undefined, note: note.trim() || undefined,
    } as Parameters<typeof callsRepository.log>[0]),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["messages"] });
      pushToast("success", "Call logged.");
      setLogging(null); setMinutes(""); setNote(""); setOutcome("completed");
    },
    onError: (e: Error) => pushToast("error", e.message),
  });

  const active = useQuery({ queryKey: ["call-session", scope.orderId ?? scope.dealId], queryFn: () => callsRepository.activeSession(scope), refetchInterval: 10_000 });
  const provider = useQuery({ queryKey: ["call-provider-status"], queryFn: () => callsRepository.providerStatus(), staleTime: 30_000, refetchInterval: 60_000 });
  const inAppCallingReady = provider.data?.configured === true;
  const startCall = useMutation({
    mutationFn: (kind: "audio" | "video") => callsRepository.start({ ...scope, kind }),
    onSuccess: (r) => { if (r.ok) { openExternal(r.url); qc.invalidateQueries({ queryKey: ["call-session"] }); } else pushToast("info", r.message); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const joinCall = useMutation({
    mutationFn: () => callsRepository.join(active.data!.id),
    onSuccess: (r) => { if (r.ok) openExternal(r.url); else pushToast("error", r.message); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const endCall = useMutation({ mutationFn: () => callsRepository.end(active.data!.id), onSuccess: () => { qc.invalidateQueries({ queryKey: ["call-session"] }); qc.invalidateQueries({ queryKey: ["messages"] }); pushToast("success", "Call ended and recorded."); }, onError: (e: Error) => pushToast("error", e.message) });
  return (
    <Card className="space-y-3">
      <h2>Call</h2>
      {active.data && <div role="status" className="flex flex-wrap items-center gap-2 rounded-control bg-primary-subtle px-3 py-2 text-[13px]">
        <span className="font-medium">A {active.data.kind} call is open.</span>
        <Button loading={joinCall.isPending} disabled={!inAppCallingReady} onClick={() => joinCall.mutate()}>Join call</Button>
        <Button variant="secondary" loading={endCall.isPending} onClick={() => endCall.mutate()}>End call</Button>
      </div>}
      <div className="flex flex-wrap gap-2 border-t border-border/70 pt-3">
        <Button variant="secondary" disabled={provider.isLoading || active.isLoading || active.isError || !inAppCallingReady} loading={startCall.isPending} onClick={() => startCall.mutate("audio")}><Phone className="h-4 w-4" />Voice call in TES</Button>
        <Button variant="secondary" disabled={provider.isLoading || !inAppCallingReady} loading={startCall.isPending} onClick={() => startCall.mutate("video")}><Video className="h-4 w-4" />Video call in TES</Button>
        {counterpartyPhone && (
          <a href={`https://wa.me/${counterpartyPhone}`} target="_blank" rel="noreferrer">
            <Button variant="secondary"><MessageCircle className="h-4 w-4" />Open WhatsApp chat</Button>
          </a>
        )}
        {counterpartyTelegram && (
          <a href={`https://t.me/${counterpartyTelegram}`} target="_blank" rel="noreferrer">
            <Button variant="secondary"><TelegramIcon className="h-4 w-4" />Open Telegram</Button>
          </a>
        )}
        <Button variant="ghost" onClick={() => setLogging(logging ? null : "whatsapp")}><Phone className="h-4 w-4" />Log a call</Button>
      </div>

      {logging && (
        <div className="space-y-2 rounded-control border border-border p-3">
          <div className="flex gap-2">
            {(["whatsapp", "telegram"] as const).map((c) => (
              <button key={c} type="button" onClick={() => setLogging(c)}
                className={`rounded-control border px-3 py-1.5 text-[13px] font-medium ${logging === c ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body"}`}>
                {c === "whatsapp" ? "WhatsApp" : "Telegram"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {OUTCOMES.map((o) => (
              <button key={o.id} type="button" onClick={() => setOutcome(o.id)}
                className={`rounded-control border px-3 py-1.5 text-[13px] font-medium ${outcome === o.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body"}`}>
                {o.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input type="number" min={0} step={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="Minutes" className="w-24 rounded-control border border-border px-3 py-2 text-[13px]" />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="flex-1 rounded-control border border-border px-3 py-2 text-[13px]" />
          </div>
          <Button loading={log.isPending} onClick={() => log.mutate()}>Save call log</Button>
        </div>
      )}
      {active.isError ? <p role="status" className="text-[12px] text-warning">TES could not confirm whether a call is already open. Starting another call is disabled. <button type="button" onClick={() => void active.refetch()} className="font-semibold underline">Retry</button></p> : provider.isError ? <p role="status" className="text-[12px] text-warning">TES could not check the in-app calling service. Voice and video buttons stay disabled until its status can be confirmed.</p> : !inAppCallingReady ? <p role="status" className="text-[12px] text-body">In-app voice and video are not connected yet. Add DAILY_API_KEY and DAILY_DOMAIN to Supabase Edge Function secrets to enable private TES calls.</p> : <p role="status" className="text-[12px] text-body">Private TES voice and video calling is connected through Daily.</p>}
      <p className="text-[12px] text-body">WhatsApp and Telegram open external apps; TES cannot detect those calls. Log the outcome here so it is on record for everyone on this order.</p>
    </Card>
  );
}
