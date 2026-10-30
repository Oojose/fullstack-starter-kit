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
 * Click-to-contact deep links open the real WhatsApp/Telegram app to place the call (TES can't
 * place or monitor it — see migration 0010's comment). After the call, whoever's here logs
 * what happened, which is what actually lands in the TES timeline (via log-call).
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
  const startCall = useMutation({
    mutationFn: (kind: "audio" | "video") => callsRepository.start({ ...scope, kind }),
    onSuccess: (r) => { if (r.ok) { openExternal(r.url); qc.invalidateQueries({ queryKey: ["call-session"] }); } else pushToast("info", r.message); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const joinCall = useMutation({
    mutationFn: () => callsRepository.join(active.data!.id),
    onSuccess: (r) => { if (r.ok) openExternal(r.url); else pushToast("error", r.message); },
  });
  const endCall = useMutation({ mutationFn: () => callsRepository.end(active.data!.id), onSuccess: () => { qc.invalidateQueries({ queryKey: ["call-session"] }); qc.invalidateQueries({ queryKey: ["messages"] }); pushToast("success", "Call ended and recorded."); }, onError: (e: Error) => pushToast("error", e.message) });
  return (
    <Card className="space-y-3">
      <h2>Call</h2>
      {active.data && <div role="status" className="flex flex-wrap items-center gap-2 rounded-control bg-primary-subtle px-3 py-2 text-[13px]">
        <span className="font-medium">A {active.data.kind} call is open.</span>
        <Button loading={joinCall.isPending} onClick={() => joinCall.mutate()}>Join call</Button>
        <Button variant="secondary" loading={endCall.isPending} onClick={() => endCall.mutate()}>End call</Button>
      </div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" loading={startCall.isPending} onClick={() => startCall.mutate("audio")}><Phone className="h-4 w-4" />Voice call in TES</Button>
        <Button variant="secondary" loading={startCall.isPending} onClick={() => startCall.mutate("video")}><Video className="h-4 w-4" />Video call in TES</Button>
        {counterpartyPhone && (
          <a href={`https://wa.me/${counterpartyPhone}`} target="_blank" rel="noreferrer">
            <Button variant="secondary"><MessageCircle className="h-4 w-4" />Call on WhatsApp</Button>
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
            <input type="number" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="Minutes" className="w-24 rounded-control border border-border px-3 py-2 text-[13px]" />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="flex-1 rounded-control border border-border px-3 py-2 text-[13px]" />
          </div>
          <Button loading={log.isPending} onClick={() => log.mutate()}>Save call log</Button>
        </div>
      )}
      <p className="text-[12px] text-body">TES can't automatically detect WhatsApp/Telegram calls — log the outcome here so it's on record for everyone on this order.</p>
    </Card>
  );
}
