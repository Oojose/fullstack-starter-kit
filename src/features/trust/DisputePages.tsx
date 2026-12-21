import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale, ShieldAlert } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { disputeRepository, ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { money } from "@/lib/format";
import { STAGES, stageOf, type DisputeStatus } from "@/lib/rules/disputeMachine";
import { DISPUTE_CATEGORIES, type DisputeCase, type DisputeProposal } from "@/types/trust";
import { Field, PageHeader, Status, areaCls, errMsg, fmtDate, inputCls, label } from "./ui";
import { InAppNotice } from "@/components/ui/InAppNotice";

export function DisputesListPage() {
  const { role } = useRole(); const base = routeBase(role!);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["my-disputes"], queryFn: () => disputeRepository.mine() });
  return (
    <div className="space-y-5">
      <PageHeader title="Disputes" sub="A dispute is a formal case with a mediator. Both sides see the same case, can add evidence, and must explicitly agree before any money moves." />
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="Couldn't load your disputes." onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState icon={Scale} title="No disputes" description="If something goes wrong with an order, report it from the order page. You'll be able to follow the case here." />
      ) : <div className="space-y-2">{data.map((d) => (
        <Link key={d.id} to={`/${base}/disputes/${d.id}`} className="block rounded-card border border-border bg-surface p-4 shadow-subtle hover:bg-canvas">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[14px] font-medium text-ink">{d.ref} · {label(d.category)}</p><div className="flex items-center gap-2">{d.needs_my_response && <span className="rounded-full bg-primary px-2 py-0.5 text-[12px] font-medium text-primary-foreground">Your answer needed</span>}<Status value={d.status} /></div></div>
          <p className="mt-1 text-[12.5px] text-body">You're the {d.party_role} · updated {fmtDate(d.updated_at)}</p>
        </Link>))}</div>}
      <p className="text-[13px] text-body">Experienced members can help decide cases that can't be settled. <Link to={`/${base}/jury`} className="font-medium text-primary hover:underline">Learn about the community panel</Link></p>
    </div>
  );
}

/** For parties other than the buyer, who report a problem without freezing the order; a mediator decides whether funds are held. */
export function OpenDisputePage() {
  const [params] = useSearchParams(); const orderId = params.get("order"); const { role } = useRole(); const base = routeBase(role!); const navigate = useNavigate(); const qc = useQueryClient();
  const [category, setCategory] = useState("other"); const [description, setDescription] = useState(""); const [requested, setRequested] = useState("");
  const { data: order, isLoading, isError, refetch } = useQuery({ queryKey: ["order", orderId], queryFn: () => ordersRepository.get(orderId!), enabled: Boolean(orderId) });
  const open = useMutation({
    mutationFn: () => disputeRepository.open({ subjectType: "order", subjectId: orderId!, category, description, requested, amountMinor: order ? Math.round(order.total * 100) : undefined, currency: order?.currency,
      parties: order ? [{ user_id: order.buyerId, party_role: "buyer", name: order.buyerName }, { user_id: order.sellerId, party_role: "seller", name: order.sellerName }, ...(order.agentId ? [{ user_id: order.agentId, party_role: "transporter", name: "Transporter" }] : [])] : [] }),
    onSuccess: (d: { id: string }) => { qc.invalidateQueries({ queryKey: ["my-disputes"] }); pushToast("success", "Your report was sent to a mediator."); navigate(`/${base}/disputes/${d.id}`); },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  if (!orderId) return <ErrorState message="Open this from an order so we know which transaction it's about." />;
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (isError || !order) return <ErrorState message="The linked order could not be loaded or you may not have permission to report it." onRetry={() => void refetch()} />;
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="Report a problem" sub={order ? `${order.itemSummary} · ${order.buyerName} ↔ ${order.sellerName}` : undefined} />
      <InAppNotice />
      <Card className="space-y-3">
        <p className="text-[13px] text-body">Reporting opens a case that a mediator reviews. It doesn't freeze the order by itself; the mediator decides whether to hold the funds.</p>
        <Field id="od-cat" label="What kind of problem is it?"><select id="od-cat" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>{DISPUTE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
        <Field id="od-desc" label="What happened?" hint="At least a couple of sentences. Stick to facts: what, when, what you've already tried."><textarea id="od-desc" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} className={areaCls} /></Field>
        <Field id="od-req" label="What outcome would be fair?"><input id="od-req" value={requested} onChange={(e) => setRequested(e.target.value)} className={inputCls} /></Field>
        <div className="flex gap-2"><Button loading={open.isPending} disabled={description.trim().length < 20} onClick={() => open.mutate()}>Send report</Button><Button variant="ghost" onClick={() => navigate(-1)}>Cancel</Button></div>
      </Card>
    </div>
  );
}

function ProgressBar({ status }: { status: DisputeStatus }) {
  const cur = stageOf(status); const idx = STAGES.findIndex((s) => s.key === cur);
  return <ol className="flex flex-wrap gap-1.5" aria-label="Case progress">{STAGES.map((s, i) => <li key={s.key} aria-current={i === idx ? "step" : undefined} className={`rounded-full border px-2.5 py-1 text-[12px] font-medium ${i < idx ? "border-success/30 bg-success/10 text-success" : i === idx ? "border-primary bg-primary text-primary-foreground" : "border-border text-body"}`}>{s.label}</li>)}</ol>;
}

export function outcomeText(p: DisputeProposal, currency: string | null, amount: number | null): string {
  const amt = amount && currency ? money(amount / 100, currency) : "the amount in dispute";
  if (p.outcome_kind === "release_to_seller") return `Release ${amt} to the seller.`;
  if (p.outcome_kind === "refund_buyer") return `Refund ${amt} to the buyer.`;
  if (p.outcome_kind === "split") return `Split ${amt}: the seller receives ${((p.seller_bps ?? 0) / 100).toFixed(2)}% and the buyer the rest.`;
  return "No money moves. The steps below are what each side agrees to do.";
}

function ProposalCard({ p, c, onChange }: { p: DisputeProposal; c: DisputeCase; onChange: () => void }) {
  const [reason, setReason] = useState(""); const [rejecting, setRejecting] = useState(false);
  const me = c.my.user_id; const mine = p.responses.find((r) => r.user_id === me); const needed = p.required_parties.includes(me);
  const respond = useMutation({ mutationFn: (d: "accept" | "reject") => disputeRepository.respond(p.id, d, reason), onSuccess: (r) => { pushToast(r === "accepted" ? "success" : "warning", r === "accepted" ? "Everyone agreed. The outcome will now be carried out." : r === "rejected" ? "You rejected the proposal. The case moves to the next step; no money has moved." : "Your answer was recorded. We're waiting for the other side."); onChange(); }, onError: (e) => pushToast("error", errMsg(e)) });
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[15px]">Proposal, version {p.version}</h3><Status value={p.status} /></div>
      <p className="text-[13.5px] text-ink">{p.summary}</p>
      <div><p className="text-[12.5px] font-medium text-body">What the mediator found</p><p className="whitespace-pre-wrap text-[13.5px]">{p.findings}</p></div>
      <div className="rounded-control bg-canvas p-3"><p className="text-[12.5px] font-medium text-body">Proposed outcome</p><p className="text-[14px] font-medium text-ink">{outcomeText(p, c.dispute.currency, c.dispute.amount_minor)}</p>{p.implementation_note && <p className="mt-1 text-[13px] text-body">{p.implementation_note}</p>}</div>
      <p className="text-[12.5px] text-body">This only takes effect if <strong>every</strong> person it needs agrees to this exact version. Not answering is not agreeing.{p.response_deadline ? ` Answer by ${fmtDate(p.response_deadline)}.` : ""}</p>
      <ul className="text-[12.5px] text-body">{c.participants.filter((x) => p.required_parties.includes(x.user_id)).map((x) => { const r = p.responses.find((y) => y.user_id === x.user_id); return <li key={x.user_id}>{x.user_id === me ? "You" : label(x.party_role)}: {r ? (r.decision === "accept" ? "agreed" : "rejected") : "waiting"}</li>; })}</ul>
      {p.status === "published" && needed && !mine && (
        <div className="space-y-2">
          {rejecting && <Field id={`rej-${p.id}`} label="Why are you rejecting it?"><textarea id={`rej-${p.id}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={areaCls} /></Field>}
          <div className="flex flex-wrap gap-2">
            <Button loading={respond.isPending} onClick={() => respond.mutate("accept")}>I agree to this</Button>
            {!rejecting ? <Button variant="secondary" onClick={() => setRejecting(true)}>I don't agree</Button> : <Button variant="destructive" disabled={reason.trim().length < 5} loading={respond.isPending} onClick={() => respond.mutate("reject")}>Reject proposal</Button>}
          </div>
          <p className="text-[12px] text-body">If you reject, the case goes to the next step (a community panel or a further review). No money moves because of a rejection.</p>
        </div>
      )}
      {mine && <p className="text-[13px] text-body">You {mine.decision === "accept" ? "agreed to" : "rejected"} this version on {fmtDate(mine.created_at)}.</p>}
    </Card>
  );
}

export function DisputeDetailPage() {
  const { disputeId } = useParams(); const { role } = useRole(); const base = routeBase(role!); const qc = useQueryClient();
  const [note, setNote] = useState(""); const [msg, setMsg] = useState("");
  const { data: c, isLoading, isError, refetch } = useQuery({ queryKey: ["dispute", disputeId], queryFn: () => disputeRepository.case(disputeId!), refetchInterval: 15_000 });
  const reload = () => { qc.invalidateQueries({ queryKey: ["dispute", disputeId] }); qc.invalidateQueries({ queryKey: ["my-disputes"] }); };
  const addEv = useMutation({ mutationFn: () => disputeRepository.addEvidence(disputeId!, note), onSuccess: () => { setNote(""); reload(); pushToast("success", "Added to the case."); }, onError: (e) => pushToast("error", errMsg(e)) });
  const post = useMutation({ mutationFn: () => disputeRepository.post(disputeId!, msg), onSuccess: () => { setMsg(""); reload(); }, onError: (e) => pushToast("error", errMsg(e)) });
  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (isError || !c) return <ErrorState message="Couldn't open this case. You can only see cases you take part in." onRetry={() => refetch()} />;
  const d = c.dispute; const paused = c.restrictions.some((r) => !r.lifted_at); const open = !["resolved", "closed", "withdrawn"].includes(d.status);
  const names = new Map(c.participants.map((p) => [p.user_id, p.user_id === c.my.user_id ? "You" : label(p.party_role)]));
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <Link to={`/${base}/disputes`} className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← Disputes</Link>
      <PageHeader title={`${d.ref} · ${label(d.category)}`} sub="Follow the mediator's requests, add evidence and review any proposed outcome. All participants share this case record." action={<Status value={d.status} />} />
      <ProgressBar status={d.status} />
      {d.hold_applied && <p className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">The funds for this transaction are on hold until the case is resolved.</p>}
      {paused && <p role="status" className="flex items-start gap-2 rounded-control bg-warning-subtle px-3 py-2 text-[13px]"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Direct chat between the parties is paused on this case. The mediator has given a reason and can lift the pause. You can still write in the case thread below and add evidence.</p>}
      <Card className="space-y-2"><p className="text-[13px] font-medium text-body">What was reported</p><p className="whitespace-pre-wrap text-[13.5px] text-ink">{d.description}</p><p className="text-[12.5px] text-body">Requested outcome: {d.requested_outcome}{d.amount_minor && d.currency ? ` · Amount: ${money(d.amount_minor / 100, d.currency)}` : ""}</p></Card>
      {c.info_requests.filter((i) => i.status !== "answered" && i.asked_of === c.my.user_id).map((i) => <p key={i.id} role="alert" className="rounded-control border border-primary/30 bg-primary-subtle px-3 py-2 text-[13px]"><strong>The mediator asked you:</strong> {i.question} <span className="text-body">Reply by {fmtDate(i.due_at)} by adding evidence below.</span></p>)}
      {c.proposals.filter((p) => p.status !== "superseded" || p.responses.length).sort((a, b) => b.version - a.version).map((p) => <ProposalCard key={p.id} p={p} c={c} onChange={reload} />)}
      {c.tasks.length > 0 && <Card className="space-y-1"><h3 className="text-[15px]">Carrying out the outcome</h3>{c.tasks.map((t) => <p key={t.id} className="text-[13px] text-body">{label(t.kind)} · <Status value={t.status} />{t.failure_reason ? ` · ${t.failure_reason}` : ""}</p>)}<p className="text-[12px] text-body">Payments are made through an approved, recorded task. Nobody edits a balance by hand.</p></Card>}
      <Card className="space-y-3">
        <h3 className="text-[15px]">Evidence</h3>
        {c.evidence.map((e) => <div key={e.id} className="rounded-control bg-canvas p-3 text-[13px]"><p className="mb-1 text-[12px] font-medium text-body">{names.get(e.author_id) ?? "Mediator"} · {fmtDate(e.created_at)}</p><p className="whitespace-pre-wrap text-ink">{e.body}</p></div>)}
        {open && <><Field id="ev" label="Add a statement or note" hint="Photos and documents can be attached from the order page's evidence section."><textarea id="ev" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={areaCls} /></Field><Button variant="secondary" disabled={note.trim().length < 3} loading={addEv.isPending} onClick={() => addEv.mutate()}>Add to case</Button></>}
      </Card>
      <Card className="space-y-3">
        <h3 className="text-[15px]">Case thread</h3>
        <p className="text-[12.5px] text-body">Everyone on the case and the mediator can read this thread.</p>
        <div className="space-y-2" aria-live="polite">{c.messages.map((m) => <div key={m.id} className="rounded-control bg-canvas p-3 text-[13px]"><p className="mb-1 text-[12px] font-medium text-body">{m.author_kind === "mediator" ? "Mediator" : names.get(m.author_id) ?? "Participant"} · {fmtDate(m.created_at)}</p><p className="whitespace-pre-wrap">{m.body}</p></div>)}</div>
        {open && <div className="flex gap-2"><input aria-label="Write in the case thread" value={msg} onChange={(e) => setMsg(e.target.value)} className={inputCls} placeholder="Write a message" /><Button disabled={!msg.trim()} loading={post.isPending} onClick={() => post.mutate()}>Send</Button></div>}
      </Card>
      <details className="rounded-card border border-border bg-surface p-4"><summary className="cursor-pointer text-[13.5px] font-medium">History of this case</summary><ol className="mt-3 space-y-1 text-[12.5px] text-body">{c.events.filter((e) => !e.kind.startsWith("internal")).map((e) => <li key={e.seq}>{fmtDate(e.created_at)} · {label(e.kind)}</li>)}</ol></details>
    </div>
  );
}
