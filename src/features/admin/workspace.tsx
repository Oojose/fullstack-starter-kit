import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Inbox } from "lucide-react";
import { juryRepository, disputeRepository, supportRepository, verificationRepository, logisticsRepository, moneyRepository, staffRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { money } from "@/lib/format";
import type { DisputeCase } from "@/types/trust";
import { Field, PageHeader, Status, Tabs, areaCls, errMsg, fmtDate, inputCls, label } from "@/features/trust/ui";
import { outcomeText } from "@/features/trust/DisputePages";

/* ------------------------------------------------------------------------------------------------------------------ Support desk */
const SUPPORT_VIEWS = [{ key: "unassigned", label: "Unassigned" }, { key: "mine", label: "Mine" }, { key: "awaiting_user", label: "Waiting on user" }, { key: "escalated", label: "Escalated" }, { key: "overdue", label: "Overdue" }, { key: "resolved", label: "Resolved" }] as const;

function TicketPane({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient(); const [text, setText] = useState(""); const [internal, setInternal] = useState(false); const [note, setNote] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["staff-ticket", id], queryFn: () => supportRepository.get(id, true) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["staff-ticket", id] }); qc.invalidateQueries({ queryKey: ["staff-tickets"] }); };
  const send = useMutation({ mutationFn: () => supportRepository.post(id, text, internal, true), onSuccess: () => { setText(""); refresh(); }, onError: (e) => pushToast("error", errMsg(e)) });
  const status = useMutation({ mutationFn: (s: string) => supportRepository.setStatus(id, s, note), onSuccess: () => { setNote(""); refresh(); }, onError: (e) => pushToast("error", errMsg(e)) });
  const claim = useMutation({ mutationFn: () => supportRepository.assignToMe(id), onSuccess: refresh, onError: (e) => pushToast("error", errMsg(e)) });
  if (isLoading || !data) return <Skeleton className="h-40 w-full" />;
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[16px]">{data.ticket.ref} · {data.ticket.subject}</h2><div className="flex items-center gap-2"><Status value={data.ticket.status} /><Button variant="ghost" onClick={onClose}>Close</Button></div></div>
      <p className="text-[12.5px] text-body">{label(data.ticket.category)} · priority {data.ticket.priority} · reply due {fmtDate(data.ticket.sla_due_at)}</p>
      <div className="space-y-2">{data.messages.map((m) => <div key={m.id} className={`rounded-control p-3 text-[13px] ${m.visibility === "internal" ? "border border-warning/30 bg-warning-subtle" : m.author_kind === "staff" ? "bg-canvas" : "bg-primary-subtle"}`}><p className="mb-1 text-[12px] font-medium text-body">{m.visibility === "internal" ? "Internal note" : m.author_kind === "staff" ? "Staff" : "User"} · {fmtDate(m.created_at)}</p><p className="whitespace-pre-wrap">{m.body}</p></div>)}</div>
      <Field id="staff-reply" label={internal ? "Internal note (the user never sees this)" : "Reply to the user"}><textarea id="staff-reply" rows={3} value={text} onChange={(e) => setText(e.target.value)} className={areaCls} /></Field>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="h-4 w-4" />Internal note only</label>
      <div className="flex flex-wrap gap-2"><Button disabled={!text.trim()} loading={send.isPending} onClick={() => send.mutate()}>{internal ? "Add note" : "Send reply"}</Button><Button variant="secondary" onClick={() => claim.mutate()}>Assign to me</Button></div>
      <div className="space-y-2 border-t border-border pt-3"><Field id="status-note" label="Note for status change (required to resolve or escalate)"><input id="status-note" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
        <div className="flex flex-wrap gap-2">{["under_investigation", "awaiting_user", "escalated", "resolved", "closed"].map((s) => <Button key={s} variant="secondary" onClick={() => status.mutate(s)}>{label(s)}</Button>)}</div></div>
    </Card>
  );
}

export function AdminSupportPage() {
  const [view, setView] = useState<(typeof SUPPORT_VIEWS)[number]["key"]>("unassigned"); const [sel, setSel] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["staff-tickets", view], queryFn: () => supportRepository.queue(view) });
  const metrics = useQuery({ queryKey: ["support-metrics"], queryFn: () => supportRepository.metrics() });
  return (
    <div className="space-y-4">
      <PageHeader title="Support desk" sub="Every user can open a request. Replies carry a response target by priority; internal notes are never shown to users." />
      {metrics.data && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(metrics.data).filter(([, v]) => typeof v === "number").slice(0, 8).map(([k, v]) => <Card key={k}><p className="text-[12px] text-body">{label(k)}</p><p className="text-[20px] font-semibold tabular-nums text-ink">{v as number}</p></Card>)}</div>}
      <Tabs value={view} onChange={(v) => { setView(v); setSel(null); }} items={SUPPORT_VIEWS.map((v) => ({ key: v.key, label: v.label }))} />
      {sel && <TicketPane id={sel} onClose={() => setSel(null)} />}
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="You may not have the support role, or the queue couldn't load." onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={Inbox} title="Nothing here" description="No requests match this view." /> : (
        <div className="overflow-x-auto rounded-card border border-border bg-surface"><table className="w-full text-left text-[13px]"><thead className="border-b border-border text-[12px] text-body"><tr><th className="px-3 py-2">Request</th><th className="px-3 py-2">From</th><th className="px-3 py-2">Priority</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Due</th></tr></thead>
          <tbody>{data.map((t) => <tr key={t.id} onClick={() => setSel(t.id)} className="cursor-pointer border-b border-border last:border-0 hover:bg-canvas"><td className="px-3 py-2"><button className="text-left font-medium text-primary hover:underline">{t.ref}</button><div className="text-body">{t.subject}</div></td><td className="px-3 py-2">{t.user_name}</td><td className="px-3 py-2">{t.priority}</td><td className="px-3 py-2"><Status value={t.status} /></td><td className={`px-3 py-2 ${t.overdue ? "font-medium text-danger" : ""}`}>{fmtDate(t.sla_due_at)}{t.overdue ? " · overdue" : ""}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ Dispute workspace */
const DISPUTE_VIEWS = [{ key: "new", label: "New" }, { key: "investigating", label: "Investigating" }, { key: "proposals", label: "Proposals out" }, { key: "escalated", label: "Escalated / panel" }, { key: "executing", label: "To execute" }, { key: "closed", label: "Closed" }] as const;

function CaseWorkspace({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: c, isLoading, isError, refetch } = useQuery({ queryKey: ["staff-dispute", id], queryFn: () => disputeRepository.case(id, true) });
  const [reason, setReason] = useState(""); const [msg, setMsg] = useState("");
  const [outcome, setOutcome] = useState<"release_to_seller" | "refund_buyer" | "split" | "no_financial_action">("split"); const [pct, setPct] = useState(50);
  const [summary, setSummary] = useState(""); const [findings, setFindings] = useState(""); const [impl, setImpl] = useState("");
  const reload = () => { qc.invalidateQueries({ queryKey: ["staff-dispute", id] }); qc.invalidateQueries({ queryKey: ["staff-disputes"] }); };
  const act = <T,>(fn: () => Promise<T>, ok: string) => ({ onClick: () => fn().then(() => { pushToast("success", ok); reload(); }).catch((e) => pushToast("error", errMsg(e))) });
  const verify = useMutation({ mutationFn: () => disputeRepository.verifyChain(id), onSuccess: (ok) => pushToast(ok ? "success" : "error", ok ? "History is intact: no event was changed or removed." : "The history does not verify. Escalate to the security owner now.") });
  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (isError || !c) return <ErrorState message="Couldn't open this case, or you don't have the mediator role." onRetry={() => refetch()} />;
  const d = c.dispute; const draft = c.proposals.find((p) => p.status === "draft"); const live = c.proposals.find((p) => p.status === "published");
  const names = (uid: string) => c.participants.find((p) => p.user_id === uid)?.name ?? label(c.participants.find((p) => p.user_id === uid)?.party_role ?? "participant");
  const required = c.participants.filter((p) => ["buyer", "seller", "client", "sourcer"].includes(p.party_role)).map((p) => p.user_id);
  const paused = c.restrictions.find((r) => !r.lifted_at);
  const bps = outcome === "release_to_seller" ? 10000 : outcome === "refund_buyer" ? 0 : outcome === "split" ? pct * 100 : null;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[17px]">{d.ref} · {label(d.category)}</h2><div className="flex items-center gap-2"><Status value={d.status} /><Button variant="ghost" onClick={onClose}>Close</Button></div></div>
      <p className="text-[13px] text-body">{c.participants.map((p) => `${label(p.party_role)}: ${p.name ?? "—"}`).join(" · ")}{d.amount_minor && d.currency ? ` · ${money(d.amount_minor / 100, d.currency)} at stake` : ""}</p>
      <p className="whitespace-pre-wrap rounded-control bg-canvas p-3 text-[13px]">{d.description}</p>
      <div className="flex flex-wrap gap-2">
        {!d.mediator_id && <Button {...act(() => disputeRepository.assignToMe(id), "You're the mediator on this case.")}>Take this case</Button>}
        {d.subject_type === "order" && !d.hold_applied && d.mediator_id && <Button variant="secondary" {...act(() => disputeRepository.applyHold(id, reason || "Funds held while the case is reviewed"), "Funds are on hold.")}>Hold the funds</Button>}
        <Button variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}>Verify history</Button>
      </div>
      <section className="space-y-2"><h3 className="text-[14px] font-medium">Chat between the parties</h3>
        {paused ? <><p className="text-[13px] text-body">Paused since {fmtDate(paused.created_at)}: {paused.reason}</p><Button variant="secondary" {...act(() => disputeRepository.liftRestriction(id, paused.id, reason || "Restriction no longer needed"), "Chat is open again.")}>Lift the pause</Button></> : <><Field id="rs" label="Reason (required; both parties are told the chat is paused and why)"><input id="rs" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field><Button variant="secondary" disabled={reason.trim().length < 10} {...act(() => disputeRepository.restrictChat(id, reason), "Chat paused and both parties notified.")}>Pause direct chat</Button></>}
        <p className="text-[12px] text-body">Reading the parties' chat history is a logged action with a stated purpose; it is not shown automatically.</p>
      </section>
      <section className="space-y-2"><h3 className="text-[14px] font-medium">Evidence ({c.evidence.length})</h3>{c.evidence.map((e) => <div key={e.id} className="rounded-control bg-canvas p-2.5 text-[13px]"><span className="text-[12px] text-body">{names(e.author_id)} · {fmtDate(e.created_at)}</span><p className="whitespace-pre-wrap">{e.body}</p></div>)}</section>
      <section className="space-y-2"><h3 className="text-[14px] font-medium">Case thread</h3>{c.messages.map((m) => <p key={m.id} className="text-[13px]"><span className="font-medium">{m.author_kind === "mediator" ? "Mediator" : names(m.author_id)}:</span> {m.body}</p>)}<div className="flex gap-2"><input aria-label="Message to the parties" value={msg} onChange={(e) => setMsg(e.target.value)} className={inputCls} /><Button disabled={!msg.trim()} onClick={() => disputeRepository.post(id, msg).then(() => { setMsg(""); reload(); }).catch((e) => pushToast("error", errMsg(e)))}>Send</Button></div></section>
      {["investigating", "proposal_out"].includes(d.status) && d.mediator_id && (
        <section className="space-y-3 rounded-control border border-border p-3"><h3 className="text-[14px] font-medium">Resolution proposal {draft ? "(draft)" : ""}</h3>
          <p className="text-[12.5px] text-body">Once published a proposal can't be edited; changes make a new version and every party must answer again. Nothing here moves money. Payments run later as separate approved tasks.</p>
          <Field id="p-out" label="Outcome"><select id="p-out" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)} className={inputCls}><option value="release_to_seller">Release to the seller</option><option value="refund_buyer">Refund the buyer</option><option value="split">Split</option><option value="no_financial_action">No financial action</option></select></Field>
          {outcome === "split" && <Field id="p-pct" label={`Seller receives ${pct}%`}><input id="p-pct" type="range" min={0} max={100} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full" /></Field>}
          <Field id="p-sum" label="Summary"><textarea id="p-sum" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} className={areaCls} /></Field>
          <Field id="p-find" label="Findings and reasons"><textarea id="p-find" rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} className={areaCls} /></Field>
          <Field id="p-impl" label="How it will be carried out"><input id="p-impl" value={impl} onChange={(e) => setImpl(e.target.value)} className={inputCls} /></Field>
          <div className="flex flex-wrap gap-2"><Button variant="secondary" {...act(() => disputeRepository.saveProposal(id, { summary, findings, outcome_kind: outcome, seller_bps: bps, implementation_note: impl }, required), "Draft saved.")}>Save as draft</Button>
            {draft && <Button {...act(() => disputeRepository.publishProposal(id, draft.id), "Published. Each party must now answer.")}>Publish to the parties</Button>}</div>
          {live && <p className="text-[13px] text-body">Version {live.version} is out: {outcomeText(live, d.currency, d.amount_minor)} {live.responses.length}/{live.required_parties.length} answered.</p>}
        </section>
      )}
      {c.tasks.length > 0 && <section className="space-y-2"><h3 className="text-[14px] font-medium">Payment tasks</h3>{c.tasks.map((t) => <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-canvas p-2.5 text-[13px]"><span>{label(t.kind)} · {t.currency && money(t.amount_minor / 100, t.currency)} · <Status value={t.status} />{t.needs_second_approval ? " · needs two approvers" : ""}</span><span className="flex gap-2">{t.status === "pending_approval" && <Button variant="secondary" {...act(() => disputeRepository.approveTask(t.id), "Approval recorded.")}>Approve</Button>}{["approved", "failed"].includes(t.status) && <Button {...act(() => disputeRepository.executeTask(t.id), "Payment carried out.")}>Execute</Button>}</span></div>)}<p className="text-[12px] text-body">The mediator on a case and the parties can't approve its payments.</p></section>}
      {["investigating", "proposal_out"].includes(d.status) && d.mediator_id && <section className="space-y-2"><Field id="esc" label="Escalate to a community panel or external review (reason required)"><input id="esc" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field><Button variant="destructive" disabled={reason.trim().length < 10} {...act(() => disputeRepository.escalate(id, reason), "Escalated.")}>Escalate</Button></section>}
      <details><summary className="cursor-pointer text-[13px] font-medium">Audit timeline</summary><ol className="mt-2 space-y-1 text-[12.5px] text-body">{c.events.map((e) => <li key={e.seq}>{fmtDate(e.created_at)} · {label(e.kind)}</li>)}</ol></details>
    </Card>
  );
}

export function AdminDisputeWorkspacePage() {
  const [view, setView] = useState<(typeof DISPUTE_VIEWS)[number]["key"]>("new"); const [sel, setSel] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["staff-disputes", view], queryFn: () => disputeRepository.queue(view) });
  return (
    <div className="space-y-4">
      <PageHeader title="Dispute workspace" sub="Formal cases with evidence, a proposal each party must explicitly accept, and payments only through approved tasks. The older one-step resolver remains under Disputes (legacy)." />
      <Tabs value={view} onChange={(v) => { setView(v); setSel(null); }} items={DISPUTE_VIEWS.map((v) => ({ key: v.key, label: v.label }))} />
      {sel && <CaseWorkspace id={sel} onClose={() => setSel(null)} />}
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="You may not have the mediator role, or the queue couldn't load." onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={Inbox} title="No cases in this view" description="Cases appear here as they move through the workflow." /> : (
        <div className="overflow-x-auto rounded-card border border-border bg-surface"><table className="w-full text-left text-[13px]"><thead className="border-b border-border text-[12px] text-body"><tr><th className="px-3 py-2">Case</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Mediator</th><th className="px-3 py-2">Updated</th></tr></thead>
          <tbody>{data.map((r) => <tr key={r.id} onClick={() => setSel(r.id)} className="cursor-pointer border-b border-border last:border-0 hover:bg-canvas"><td className="px-3 py-2"><button className="font-medium text-primary hover:underline">{r.ref}</button>{r.safety_or_fraud_concern && <span className="ml-2 rounded-full bg-danger px-2 py-0.5 text-[11px] text-primary-foreground">Safety or fraud</span>}</td><td className="px-3 py-2">{label(r.category)}</td><td className="px-3 py-2">{r.amount_minor && r.currency ? money(r.amount_minor / 100, r.currency) : "—"}</td><td className="px-3 py-2"><Status value={r.status} /></td><td className="px-3 py-2">{r.mediator_name ?? "Unassigned"}</td><td className="px-3 py-2">{fmtDate(r.updated_at)}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ Verification operations */
const V_STAGES = ["manual_review", "submitted", "automated_pending", "info_requested", "escalated", "expiring", "verified", "all"];
function VerificationCasePane({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient(); const [note, setNote] = useState(""); const [reason, setReason] = useState("");
  const { data, isLoading, isError } = useQuery({ queryKey: ["review-case", id], queryFn: () => verificationRepository.reviewCase(id) });
  const done = () => { qc.invalidateQueries({ queryKey: ["review-case", id] }); qc.invalidateQueries({ queryKey: ["review-queue"] }); };
  const decide = (d: "approve" | "reject" | "request_info" | "escalate" | "suspend") => verificationRepository.decide(id, d, note, reason).then(() => { pushToast("success", "Decision recorded."); done(); }).catch((e) => pushToast("error", errMsg(e)));
  const open = (docId: string) => verificationRepository.documentLink(docId).then((u) => window.open(u, "_blank", "noopener")).catch((e) => pushToast("error", errMsg(e)));
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (isError || !data) return <ErrorState message="Couldn't open this case. Reviewers can't open their own verification." />;
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[16px]">{data.case.ref} · {data.name}</h2><div className="flex items-center gap-2"><Status value={data.case.stage} /><Button variant="ghost" onClick={onClose}>Close</Button></div></div>
      <p className="text-[12.5px] text-body">Opening this case was logged. Identity documents open only through the button next to each file, each open is logged, and links last one minute.</p>
      <ul className="divide-y divide-border">{data.checks.map((k: { check_type: string; status: string; provider: string | null; expires_at: string | null }) => <li key={k.check_type} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]"><span>{label(k.check_type)} <span className="text-body">via {k.provider ?? "—"}</span></span><Status value={k.status} /></li>)}</ul>
      <ul className="space-y-1 text-[13px]">{data.documents.map((dd: { id: string; doc_type: string; status: string; expires_at: string | null }) => <li key={dd.id} className="flex flex-wrap items-center gap-2">{label(dd.doc_type)} <Status value={dd.status} />{dd.expires_at && <span className="text-body">expires {new Date(dd.expires_at).toLocaleDateString()}</span>}<Button variant="secondary" onClick={() => open(dd.id)}>View</Button></li>)}</ul>
      <Field id="vn" label="Review note (required)"><input id="vn" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
      <Field id="vr" label="Message to the person (required to reject or ask for more)"><input id="vr" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
      <div className="flex flex-wrap gap-2"><Button disabled={note.trim().length < 5} onClick={() => decide("approve")}>Approve</Button><Button variant="secondary" onClick={() => decide("request_info")}>Ask for more</Button><Button variant="secondary" onClick={() => decide("escalate")}>Escalate</Button><Button variant="destructive" onClick={() => decide("reject")}>Reject</Button><Button variant="destructive" onClick={() => decide("suspend")}>Suspend</Button></div>
      <p className="text-[12px] text-body">Approval requires every check the policy asks for to have passed from the provider or a permitted manual review. Sanctions screening can only be passed by the screening provider. You can't review your own case.</p>
    </Card>
  );
}
export function AdminVerificationPage() {
  const [stage, setStage] = useState("manual_review"); const [sel, setSel] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["review-queue", stage], queryFn: () => verificationRepository.queue(stage) });
  return (
    <div className="space-y-4">
      <PageHeader title="Verification" sub="Review queue for identity, business and transport credentials. The list shows a first name and what is pending, never an ID number." />
      <Tabs value={stage} onChange={(v) => { setStage(v); setSel(null); }} items={V_STAGES.map((s) => ({ key: s, label: label(s) }))} />
      {sel && <VerificationCasePane id={sel} onClose={() => setSel(null)} />}
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="You may not have the verification reviewer role." onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={Inbox} title="Nothing to review" description="Cases appear here when a person submits or a provider asks for a manual look." /> : (
        <div className="overflow-x-auto rounded-card border border-border bg-surface"><table className="w-full text-left text-[13px]"><thead className="border-b border-border text-[12px] text-body"><tr><th className="px-3 py-2">Case</th><th className="px-3 py-2">Person</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Pending</th><th className="px-3 py-2">Failed</th><th className="px-3 py-2">Stage</th></tr></thead>
          <tbody>{data.map((r) => <tr key={r.id} onClick={() => setSel(r.id)} className="cursor-pointer border-b border-border last:border-0 hover:bg-canvas"><td className="px-3 py-2"><button className="font-medium text-primary hover:underline">{r.ref}</button></td><td className="px-3 py-2">{r.first_name}</td><td className="px-3 py-2">{label(r.role === "agent" ? "transporter" : r.role)} · {r.subject_type}</td><td className="px-3 py-2">{r.pending_checks}</td><td className="px-3 py-2">{r.failed_checks}</td><td className="px-3 py-2"><Status value={r.stage} /></td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ Community panels */
export function AdminJuryPage() {
  const qc = useQueryClient(); const [panel, setPanel] = useState(""); const [statement, setStatement] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["staff-disputes", "escalated"], queryFn: () => disputeRepository.queue("escalated") });
  const OPTIONS = [{ id: "A", label: "Release the funds to the seller", seller_bps: 10000 }, { id: "B", label: "Split the funds equally", seller_bps: 5000 }, { id: "C", label: "Refund the buyer in full", seller_bps: 0 }];
  const form = (id: string) => juryRepository.formPanel(id, OPTIONS).then(() => { pushToast("success", "Panel formed. Invitations were sent."); qc.invalidateQueries({ queryKey: ["staff-disputes"] }); }).catch((e) => pushToast("error", errMsg(e)));
  const close = () => juryRepository.closePanel(panel, statement).then((r) => { pushToast("success", r === "decided" ? "Decision published." : "No decision was reached; the case stays escalated."); setPanel(""); setStatement(""); qc.invalidateQueries({ queryKey: ["staff-disputes"] }); }).catch((e) => pushToast("error", errMsg(e)));
  return (
    <div className="space-y-4">
      <PageHeader title="Community panels" sub="Jurors are drawn at random from eligible opted-in members with no connection to either side. The draw seed is committed before selection and revealed with the decision. You count ballots; you can't change them." />
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="You may not have the panel coordinator role." onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={Inbox} title="No escalated cases" description="Cases appear here when a proposal was rejected or the mediator escalated." /> : (
        <div className="space-y-2">{data.map((r) => <Card key={r.id} className="flex flex-wrap items-center justify-between gap-2"><span className="text-[13.5px]"><span className="font-medium">{r.ref}</span> · {label(r.category)} · <Status value={r.status} /></span>{["escalated", "appealed"].includes(r.status) && <Button onClick={() => form(r.id)}>Form a panel (3 ballot options)</Button>}</Card>)}</div>
      )}
      <Card className="space-y-2"><h2 className="text-[15px]">Count a panel's ballots</h2><Field id="pid" label="Panel ID"><input id="pid" value={panel} onChange={(e) => setPanel(e.target.value)} className={inputCls} /></Field><Field id="pst" label="Decision statement (at least 20 characters; shared with the parties)"><textarea id="pst" rows={3} value={statement} onChange={(e) => setStatement(e.target.value)} className={areaCls} /></Field><Button disabled={!panel.trim()} onClick={close}>Count and publish</Button></Card>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ Logistics alerts */
export function AdminLogisticsPage() {
  const qc = useQueryClient(); const [status, setStatus] = useState("open"); const [notes, setNotes] = useState<Record<string, string>>({});
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["logistics-alerts", status], queryFn: () => logisticsRepository.alerts(status) });
  const resolve = (id: string) => logisticsRepository.resolveAlert(id, notes[id] ?? "").then(() => { pushToast("success", "Alert resolved."); qc.invalidateQueries({ queryKey: ["logistics-alerts"] }); }).catch((e) => pushToast("error", errMsg(e)));
  return (
    <div className="space-y-4">
      <PageHeader title="Delivery alerts" sub="Raised when a delivery stays off its planned route across several location updates, or stops sending updates. Location trails open only with a stated purpose and are logged." />
      <Tabs value={status} onChange={setStatus} items={[{ key: "open", label: "Open" }, { key: "resolved", label: "Resolved" }]} />
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="You may not have the logistics role." onRetry={() => refetch()} /> : !data?.length ? <EmptyState icon={Inbox} title="No alerts" description="Deliveries are on track." /> : (
        <div className="space-y-2">{data.map((a) => <Card key={a.id} className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[14px] font-medium">{a.kind === "off_route" ? `Off route by about ${Math.round(a.distance_m ?? 0)} m` : "No location update for a while"}</p><Status value={a.status} /></div><p className="text-[12.5px] text-body">Order {a.order_id.slice(0, 8)} · shipment {label(a.shipment_status)} · raised {fmtDate(a.created_at)}{a.last_point_at ? ` · last update ${fmtDate(a.last_point_at)}` : ""}</p>
          {a.status === "open" && <div className="flex gap-2"><input aria-label="Resolution note" placeholder="What did you find? (required)" value={notes[a.id] ?? ""} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} className={inputCls} /><Button disabled={(notes[a.id] ?? "").trim().length < 5} onClick={() => resolve(a.id)}>Resolve</Button></div>}</Card>)}</div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ Countries, payment methods, held deposits */
function HeldDepositsPanel() {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const held = useQuery({ queryKey: ["held-deposits"], queryFn: () => moneyRepository.heldDeposits(), retry: false });
  const run = (p: Promise<void>, ok: string) => p.then(() => { pushToast("success", ok); qc.invalidateQueries(); }).catch((e) => pushToast("error", errMsg(e)));
  return (
    <Card className="space-y-2">
      <h2 className="text-[15px]">Deposits held for review</h2>
      <Field id="deposit-note" label="Reason for the decision (required)"><input id="deposit-note" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="Explain the release or rejection" /></Field>
      {held.isError ? <ErrorState message="Only finance operators can see held deposits." onRetry={() => held.refetch()} /> : !held.data?.length ? <p className="text-[13px] text-body">None.</p> : held.data.map((h: { id: string; user_id: string; amount_minor: number; currency: string; hold_reason?: string; reason?: string }) => <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]"><span>{money(h.amount_minor / 100, h.currency)} · {label(h.hold_reason ?? h.reason ?? "held")}</span><span className="flex gap-2"><Button disabled={note.trim().length < 5} onClick={() => run(moneyRepository.decideDeposit(h.id, true, note), "Released to the wallet.")}>Release</Button><Button variant="destructive" disabled={note.trim().length < 5} onClick={() => run(moneyRepository.decideDeposit(h.id, false, note), "Rejected.")}>Reject</Button></span></div>)}
    </Card>
  );
}

export function AdminDepositReviewPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Deposit review" sub="Review deposits held for risk checks. Each release or rejection requires a reason and is recorded in the audit trail." />
      <HeldDepositsPanel />
    </div>
  );
}

export function AdminCountriesPage() {
  const qc = useQueryClient(); const [note, setNote] = useState("");
  const countries = useQuery({ queryKey: ["countries"], queryFn: () => moneyRepository.countries() });
  const methods = useQuery({ queryKey: ["all-methods"], queryFn: () => moneyRepository.allMethods() });
  const run = (p: Promise<void>, ok: string) => p.then(() => { pushToast("success", ok); qc.invalidateQueries(); }).catch((e) => pushToast("error", errMsg(e)));
  return (
    <div className="space-y-5">
      <PageHeader title="Countries and payment methods" sub="A country or payment method is switched on only after its provider is configured and tested. Every change needs a note and is audited." />
      <Field id="cn" label="Note for the next change (required)"><input id="cn" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="e.g. Provider sandbox test passed on 12 Nov" /></Field>
      <Card className="space-y-2"><h2 className="text-[15px]">Countries</h2>{countries.data?.map((c) => <div key={c.iso2} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]"><span>{c.name} · {c.default_currency}</span><Button variant={c.enabled ? "secondary" : "primary"} disabled={note.trim().length < 5} onClick={() => run(moneyRepository.setCountry(c.iso2, !c.enabled, note), c.enabled ? "Country switched off." : "Country switched on.")}>{c.enabled ? "Switch off" : "Switch on"}</Button></div>)}</Card>
      <Card className="space-y-2"><h2 className="text-[15px]">Payment methods</h2>{methods.data?.map((m) => <div key={`${m.country}-${m.method}-${m.provider}`} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]"><span>{m.country} · {label(m.method)} · {m.provider} <Status value={m.enabled ? "verified" : "draft"} /></span><Button variant={m.enabled ? "secondary" : "primary"} disabled={note.trim().length < 5 || m.provider === "none"} onClick={() => run(moneyRepository.setMethod(m.country, m.method, m.provider, !m.enabled, note), "Updated.")}>{m.enabled ? "Switch off" : "Switch on"}</Button></div>)}<p className="text-[12px] text-body">Methods with no provider can't be switched on.</p></Card>
      <HeldDepositsPanel />
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ Staff roles */
const ALL_ROLES = ["support_agent", "support_lead", "dispute_mediator", "finance_operator", "verification_reviewer", "jury_coordinator", "logistics_operator"];
export function AdminStaffPage() {
  const qc = useQueryClient(); const [userId, setUserId] = useState(""); const [roles, setRoles] = useState<string[]>([]); const [note, setNote] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["staff"], queryFn: () => staffRepository.list() });
  const grant = useMutation({ mutationFn: (v: { u: string; r: string[]; a: boolean }) => staffRepository.setRoles(v.u, v.r, v.a, note), onSuccess: () => { pushToast("success", "Roles updated."); setUserId(""); setRoles([]); qc.invalidateQueries({ queryKey: ["staff"] }); }, onError: (e) => pushToast("error", errMsg(e)) });
  return (
    <div className="space-y-4">
      <PageHeader title="Staff roles" sub="Each person gets only the roles their job needs. You can't grant roles to yourself, a mediator can't approve the payments on their own cases, and a reviewer can't review their own verification." />
      <Card className="space-y-3">
        <Field id="su" label="User ID of the person"><input id="su" value={userId} onChange={(e) => setUserId(e.target.value)} className={inputCls} /></Field>
        <fieldset><legend className="mb-1 text-[13px] font-medium">Roles</legend><div className="flex flex-wrap gap-3">{ALL_ROLES.map((r) => <label key={r} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={roles.includes(r)} onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} className="h-4 w-4" />{label(r)}</label>)}</div></fieldset>
        <Field id="sn" label="Reason (audited)"><input id="sn" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
        <Button disabled={!userId.trim() || note.trim().length < 5} loading={grant.isPending} onClick={() => grant.mutate({ u: userId.trim(), r: roles, a: roles.length > 0 })}>Save roles</Button>
      </Card>
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="Only platform administrators can see staff." onRetry={() => refetch()} /> : !data?.length ? <p className="text-[13px] text-body">No staff roles have been granted yet.</p> : <div className="space-y-2">{data.map((s) => <Card key={s.user_id}><p className="text-[14px] font-medium">{s.name}{!s.active && <span className="ml-2 text-body">(inactive)</span>}</p><p className="text-[12.5px] text-body">{s.roles.map(label).join(", ")}</p><Button variant="ghost" onClick={() => grant.mutate({ u: s.user_id, r: [], a: false })}>Remove all roles</Button></Card>)}</div>}
    </div>
  );
}
export type { DisputeCase };
