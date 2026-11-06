import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip, X, Send, FileImage, Clock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { sourcingRepository, type EvidenceItem, type SourcingVerificationRec } from "@/lib/repositories";
import { OUTCOME_LABEL, ACK_LABEL, ackEffect, type EvidenceKind, type VerificationOutcome, type ClientAck } from "@/lib/collaboration";
import { pushToast } from "@/lib/toast-store";
import { InAppNotice } from "@/components/ui/InAppNotice";
import { MessageTicks } from "@/components/ui/MessageTicks";
import { usePendingMessages, useQueuedSend } from "@/lib/useOutbox";
import { seenSummary, hasUnseenByMe } from "@/lib/seenBy";

const inputCls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";
const kb = (n: number | null) => (n == null ? "" : n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

/** Pick files → checked and uploaded one by one; each shows what it is and can be removed before sending. */
export function EvidencePicker({ requestId, items, onChange, kind, label = "Add photos, video or a PDF", max = 12, upload, accept = "image/*,video/mp4,video/quicktime,video/webm,application/pdf" }: { requestId: string; items: EvidenceItem[]; onChange: (i: EvidenceItem[]) => void; kind?: EvidenceKind; label?: string; max?: number; upload?: (f: File) => Promise<EvidenceItem>; accept?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setError("");
    const next = [...items];
    for (const f of Array.from(files)) {
      if (next.length >= max) { setError(`At most ${max} files.`); break; }
      try { next.push(await (upload ? upload(f) : sourcingRepository.uploadEvidence(requestId, f, kind))); } catch (e) { setError(e instanceof Error ? e.message : "That file couldn't be added."); }
    }
    onChange(next); setBusy(false); if (ref.current) ref.current.value = "";
  };
  return (
    <div className="space-y-2">
      <input ref={ref} type="file" multiple accept={accept} className="sr-only" id={`ev-${requestId}-${kind ?? "any"}`} onChange={(e) => add(e.target.files)} />
      <label htmlFor={`ev-${requestId}-${kind ?? "any"}`} className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-control border border-border bg-surface px-3.5 text-[13.5px] font-medium hover:bg-canvas"><Paperclip className="h-4 w-4" aria-hidden />{busy ? "Adding…" : label}</label>
      {items.length > 0 && <ul className="space-y-1">{items.map((e, i) => (
        <li key={i} className="flex items-center justify-between gap-2 rounded-control bg-canvas px-3 py-1.5 text-[13px]"><span className="flex items-center gap-1.5 truncate"><FileImage className="h-4 w-4 shrink-0 text-body" aria-hidden /><span className="truncate">{e.fileName}</span><span className="text-body">{kb(e.sizeBytes)}</span></span>
          <button type="button" aria-label={`Remove ${e.fileName}`} onClick={() => onChange(items.filter((_, j) => j !== i))} className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-control text-body hover:bg-surface"><X className="h-4 w-4" aria-hidden /></button></li>))}</ul>}
      {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}

export function EvidenceList({ items }: { items: EvidenceItem[] }) {
  if (!items.length) return null;
  const open = async (e: EvidenceItem) => { const u = await sourcingRepository.evidenceUrl(e.storagePath); if (u) window.open(u, "_blank", "noopener"); else pushToast("error", "That file isn't available to open right now."); };
  return <ul className="flex flex-wrap gap-1.5">{items.map((e, i) => <li key={i}><button type="button" onClick={() => open(e)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-[12.5px] hover:bg-canvas"><FileImage className="h-3.5 w-3.5" aria-hidden />{e.caption || e.fileName}</button></li>)}</ul>;
}

const OUTCOMES: VerificationOutcome[] = ["verified_by_sourcer", "more_evidence_requested", "rejected_by_sourcer"];
function SubmitVerification({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const [target, setTarget] = useState(""); const [notes, setNotes] = useState(""); const [outcome, setOutcome] = useState<VerificationOutcome>("verified_by_sourcer"); const [ev, setEv] = useState<EvidenceItem[]>([]);
  const send = useMutation({
    mutationFn: () => sourcingRepository.submitVerification({ requestId, targetItem: target, evidence: ev, notes, outcome }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcing"] }); setTarget(""); setNotes(""); setEv([]); pushToast("success", "Sent to the client."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <Card className="space-y-3">
      <h2>Show the client the goods</h2>
      <p className="text-[13px] text-body">Before you agree a price, show exactly what you found. Nothing is paid at this stage.</p>
      <div><label htmlFor="v-target" className="mb-1 block text-[12.5px] font-medium">Which item did you check?</label><input id="v-target" className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. Tecno Spark 20, 128GB, sealed" /></div>
      <fieldset><legend className="mb-1 text-[12.5px] font-medium">What did you find?</legend>
        <div className="space-y-1">{OUTCOMES.map((o) => <label key={o} className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="radio" name="v-outcome" checked={outcome === o} onChange={() => setOutcome(o)} />{OUTCOME_LABEL[o]}</label>)}</div></fieldset>
      <EvidencePicker requestId={requestId} items={ev} onChange={setEv} />
      <div><label htmlFor="v-notes" className="mb-1 block text-[12.5px] font-medium">{outcome === "verified_by_sourcer" ? "Notes (optional)" : "What's wrong or what do you need?"}</label><textarea id="v-notes" rows={2} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      <Button loading={send.isPending} disabled={!target.trim() || (outcome === "verified_by_sourcer" ? ev.length === 0 : !notes.trim())} onClick={() => send.mutate()}>Send to client</Button>
    </Card>
  );
}

const ACKS: ClientAck[] = ["approved", "negotiate", "more_evidence", "change_spec", "rejected"];
function AnswerVerification({ v }: { v: SourcingVerificationRec }) {
  const qc = useQueryClient();
  const [ack, setAck] = useState<ClientAck | null>(null); const [note, setNote] = useState("");
  const send = useMutation({ mutationFn: () => sourcingRepository.answerVerification(v.id, ack!, note), onSuccess: () => { qc.invalidateQueries({ queryKey: ["sourcing"] }); setAck(null); setNote(""); }, onError: (e: Error) => pushToast("error", e.message) });
  const need = ack ? ackEffect(ack).needsNote : false;
  const blocked = (a: ClientAck) => v.outcome === "more_evidence_requested" && a === "approved";
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <p className="text-[13px] font-medium">What would you like to do?</p>
      <div className="flex flex-wrap gap-2">{ACKS.filter((a) => !blocked(a)).map((a) => <button key={a} type="button" aria-pressed={ack === a} onClick={() => setAck(a)} className={`min-h-10 rounded-full border px-3.5 text-[13px] font-medium ${ack === a ? "border-primary bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{ACK_LABEL[a]}</button>)}</div>
      {ack && <>
        <label htmlFor={`a-${v.id}`} className="block text-[12.5px] font-medium">{need ? "Tell your Sourcer what to change" : "Add a note (optional)"}</label>
        <input id={`a-${v.id}`} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button loading={send.isPending} disabled={need && !note.trim()} onClick={() => send.mutate()}>Send answer</Button></>}
    </div>
  );
}

/** Verification session (spec §25): the Sourcer shows the goods before any price; the client decides what happens next. */
export function VerificationSection({ requestId, status, verifications, isClient, isSourcer }: { requestId: string; status: string; verifications: SourcingVerificationRec[]; isClient: boolean; isSourcer: boolean }) {
  const last = verifications[verifications.length - 1];
  const waiting = last?.clientAck === "pending" && last.outcome !== "more_evidence_requested";
  const canSubmit = isSourcer && ["SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING"].includes(status) && !waiting;
  if (!verifications.length && !canSubmit) return null;
  return (
    <section aria-label="Verification" className="space-y-2">
      {verifications.length > 0 && <h2>Verification</h2>}
      {verifications.map((v, i) => (
        <Card key={v.id} className={`space-y-2 ${i === verifications.length - 1 ? "" : "opacity-70"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[14px] font-semibold">{v.targetItem}</p>
            <StatusBadge tone={v.clientAck === "pending" ? "pending" : v.clientAck === "approved" ? "success" : "neutral"}>{v.clientAck === "pending" ? "Waiting for the client" : ACK_LABEL[v.clientAck]}</StatusBadge></div>
          <p className="text-[13px] text-body">{OUTCOME_LABEL[v.outcome]}{v.notes && ` — ${v.notes}`}</p>
          <EvidenceList items={v.evidence} />
          {v.clientNote && <p className="text-[13px]"><span className="text-body">Client: </span>{v.clientNote}</p>}
          {isClient && v.clientAck === "pending" && i === verifications.length - 1 && <AnswerVerification v={v} />}
        </Card>))}
      {canSubmit && <SubmitVerification requestId={requestId} />}
    </section>
  );
}

/** Messages between the client and the Sourcer, kept on the request (spec §24/§36). */
export function MessagesPanel({ requestId, status, userId }: { requestId: string; status: string; userId: string | null }) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const q = useQuery({ queryKey: ["sourcing-messages", requestId], queryFn: () => sourcingRepository.listMessages(requestId), refetchInterval: 6000 });
  const queuedSend = useQueuedSend("sourcing-message", requestId);
  const pending = usePendingMessages("sourcing-message", requestId);
  const send = useMutation({
    mutationFn: () => queuedSend(body),
    onSuccess: (result) => { setBody(""); qc.invalidateQueries({ queryKey: ["sourcing-messages", requestId] }); if (result === "queued") pushToast("info", "No signal. Your message will be sent when you're back online."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const closed = ["CLOSED", "REJECTED", "CANCELLED", "EXPIRED", "REFUNDED"].includes(status);
  const early = ["DRAFT", "SUBMITTED", "MATCHING", "SOURCER_OFFERED"].includes(status);
  // Opening the conversation counts as reading what the other person wrote.
  const unseen = hasUnseenByMe((q.data ?? []).map((m) => ({ authorId: m.senderId, seenBy: m.seenBy })), userId);
  useEffect(() => {
    if (!unseen || document.visibilityState !== "visible") return;
    sourcingRepository.markMessagesRead(requestId).then(() => qc.invalidateQueries({ queryKey: ["sourcing-messages", requestId] })).catch(() => { /* seen is a courtesy */ });
  }, [unseen, requestId, qc]);
  if (early && !(q.data?.length)) return null;
  return (
    <section aria-label="Messages" className="space-y-2"><h2>Messages</h2><InAppNotice compact />
      <Card className="space-y-3">
        <ul className="max-h-72 space-y-2 overflow-y-auto" aria-live="polite">
          {(q.data ?? []).length === 0 && pending.items.length === 0 && <li className="text-[13px] text-body">No messages yet. Use this to agree details — everything said here is kept with the request.</li>}
          {(q.data ?? []).map((m) => <li key={m.id} className={`max-w-[85%] rounded-card px-3 py-2 text-[13.5px] ${m.senderId === userId ? "ml-auto bg-primary-subtle" : "bg-canvas"}`}><p className="text-[11.5px] text-body">{m.senderId === userId ? "You" : m.senderName} · {new Date(m.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</p><p className="whitespace-pre-wrap">{m.body}</p>{m.senderId === userId && (() => { const s = seenSummary(m.senderId, m.seenBy); return <p className="mt-0.5 flex items-center justify-end gap-1 text-[11.5px] text-body"><MessageTicks state={s.tick} />{s.text}</p>; })()}</li>)}
          {pending.items.map((p) => <li key={p.id} role="status" className="ml-auto max-w-[85%] rounded-card bg-primary-subtle px-3 py-2 text-[13.5px] opacity-80"><p className="flex items-center gap-1 text-[11.5px] text-body"><Clock className="h-3 w-3" aria-hidden />Waiting to send · <button type="button" onClick={() => pending.cancel(p.id)} className="text-primary hover:underline">Cancel</button></p><p className="whitespace-pre-wrap">{p.body}</p></li>)}
        </ul>
        {closed ? <p className="text-[12.5px] text-body">This request is closed, so messages are switched off.</p> : early ? null : (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (body.trim()) send.mutate(); }}>
            <label htmlFor="msg" className="sr-only">Message</label>
            <input id="msg" className={inputCls} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} placeholder="Write a message…" />
            <Button type="submit" loading={send.isPending} disabled={!body.trim()} aria-label="Send message"><Send className="h-4 w-4" aria-hidden /></Button>
          </form>)}
      </Card>
    </section>
  );
}
