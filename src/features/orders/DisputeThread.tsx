import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { EvidencePicker, EvidenceList } from "@/features/sourcing/Collaboration";
import { ordersRepository, sourcingRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRole } from "@/app/RoleContext";
import { MessageTicks } from "@/components/ui/MessageTicks";
import { seenSummary, hasUnseenByMe } from "@/lib/seenBy";
import { useRealtimeDispute } from "@/lib/realtime/hooks";
import { awaitingResponse, DISPUTE_BODY_MAX, type DisputeRole } from "@/lib/disputes";
import type { EvidenceItem } from "@/lib/collaboration";

const ROLE: Record<DisputeRole, string> = { buyer: "Buyer", seller: "Seller", agent: "Transporter", client: "Client", sourcer: "Sourcer", admin: "TES operations" };
export interface DisputeSubjectView { id: string; kind: "order" | "sourcing"; status: string; hasAgent?: boolean }
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The open dispute's shared thread: statements and evidence from each party, plus TES asking for more. Moves no money. */
export function DisputeThread({ subject, viewer }: { subject: DisputeSubjectView; viewer: DisputeRole }) {
  const qc = useQueryClient();
  useRealtimeDispute(subject.id, subject.kind);
  const entries = useQuery({ queryKey: ["dispute-entries", subject.id], queryFn: () => ordersRepository.listDisputeEntries(subject.id, subject.kind) });
  const [body, setBody] = useState(""); const [files, setFiles] = useState<EvidenceItem[]>([]); const [askedOf, setAskedOf] = useState<DisputeRole>(subject.kind === "order" ? "buyer" : "client");
  const list = entries.data ?? [];
  const { userId } = useRole();
  // Opening the dispute counts as seeing what the others wrote. Recorded once per new statement, only while the tab is visible.
  const unseen = hasUnseenByMe(list, userId);
  useEffect(() => {
    if (!unseen || document.visibilityState !== "visible") return;
    ordersRepository.markDisputeRead(subject.id).then(() => qc.invalidateQueries({ queryKey: ["dispute-entries", subject.id] })).catch(() => { /* seen-by is a courtesy */ });
  }, [unseen, subject.id, qc]);
  const waiting = awaitingResponse(list);
  const open = subject.status === "DISPUTED";
  const isAdmin = viewer === "admin";
  const send = useMutation({
    mutationFn: (kind: "statement" | "info_request") => ordersRepository.addDisputeEntry(subject.id, kind === "info_request" ? { kind, body, askedOf } : { kind, body, evidence: files }, subject.kind),
    onSuccess: () => { setBody(""); setFiles([]); qc.invalidateQueries({ queryKey: ["dispute-entries", subject.id] }); pushToast("success", "Sent."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <Card className="space-y-3">
      <h2>Dispute evidence</h2>
      {waiting.includes(viewer) && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">TES has asked you for more information. Reply below.</p>}
      {waiting.length > 0 && isAdmin && <p className="text-[12.5px] text-body">Still waiting on: {waiting.map((r) => ROLE[r]).join(", ")}.</p>}
      {list.length === 0 ? <p className="text-[13px] text-body">Nothing added yet. Each side can explain what happened and attach photos or documents.</p> : (
        <ol className="space-y-2">{list.map((e) => (
          <li key={e.id} className={`rounded-control p-3 text-[13.5px] ${e.kind === "info_request" ? "bg-warning-subtle" : "bg-canvas"}`}>
            <p className="mb-0.5 text-[12px] text-body"><b>{e.authorName}</b> · {ROLE[e.authorRole]}{e.kind === "info_request" ? ` asked the ${ROLE[e.askedOf!].toLowerCase()}` : ""} · {when(e.createdAt)}</p>
            {e.body && <p className="whitespace-pre-wrap">{e.body}</p>}
            <EvidenceList items={e.evidence} />
            {e.authorId === userId && (() => { const s = seenSummary(e.authorId, e.seenBy); return <p className="mt-1 flex items-center gap-1 text-[12px] text-body"><MessageTicks state={s.tick} />{s.text}</p>; })()}
          </li>))}</ol>)}
      {open && (
        <div className="space-y-2 border-t border-border pt-3">
          <label htmlFor={`dt-${subject.id}`} className="block text-[13px] font-medium">{isAdmin ? "Ask a party for more, or add a note" : "Add your side"}</label>
          <textarea id={`dt-${subject.id}`} rows={3} maxLength={DISPUTE_BODY_MAX} value={body} onChange={(e) => setBody(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" placeholder={isAdmin ? "What do you need to see?" : "What happened? Be specific about quantities, dates and what you were told."} />
          {!isAdmin && <EvidencePicker requestId={subject.id} items={files} onChange={setFiles} label="Attach photos or documents" max={8} upload={(f) => (subject.kind === "order" ? ordersRepository.uploadDeliveryPhoto(subject.id, f) : sourcingRepository.uploadEvidence(subject.id, f, "photo"))} accept={subject.kind === "order" ? "image/*" : "image/*,application/pdf"} />}
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && <>
              <select aria-label="Ask who" value={askedOf} onChange={(e) => setAskedOf(e.target.value as DisputeRole)} className="min-h-10 rounded-control border border-border px-2 text-[13.5px]">
                {subject.kind === "order" ? <><option value="buyer">Buyer</option><option value="seller">Seller</option>{subject.hasAgent && <option value="agent">Transporter</option>}</> : <><option value="client">Client</option><option value="sourcer">Sourcer</option></>}
              </select>
              <Button loading={send.isPending} disabled={body.trim().length < 10} onClick={() => send.mutate("info_request")}>Ask for more information</Button>
            </>}
            {!isAdmin && <Button loading={send.isPending} disabled={!body.trim() && files.length === 0} onClick={() => send.mutate("statement")}>Send</Button>}
          </div>
        </div>)}
    </Card>
  );
}
