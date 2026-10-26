import { useState } from "react";
import { Link, useParams } from "@/lib/router-compat";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { Field, areaCls } from "./ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { juryRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { PageHeader, Status, errMsg, fmtDate } from "./ui";

/** Community panel membership and the member's own assignments. The voting screen opens from an accepted assignment; ballots are secret and individual votes are never shown to the parties. */
export function JuryPage() {
  const qc = useQueryClient(); const [agree, setAgree] = useState(false); const { role } = useRole(); const base = routeBase(role!);
  const profile = useQuery({ queryKey: ["jury-profile"], queryFn: () => juryRepository.profile() });
  const assignments = useQuery({ queryKey: ["jury-assignments"], queryFn: () => juryRepository.assignments(), enabled: Boolean(profile.data?.opted_in) });
  const reload = () => { qc.invalidateQueries({ queryKey: ["jury-profile"] }); qc.invalidateQueries({ queryKey: ["jury-assignments"] }); };
  const optIn = useMutation({ mutationFn: () => juryRepository.optIn("NG", ["en"]), onSuccess: () => { reload(); pushToast("success", "You're on the community panel list."); }, onError: (e) => pushToast("error", errMsg(e)) });
  const optOut = useMutation({ mutationFn: () => juryRepository.optOut(), onSuccess: reload, onError: (e) => pushToast("error", errMsg(e)) });
  const respond = useMutation({ mutationFn: (v: { id: string; r: "accept" | "decline" }) => juryRepository.respond(v.id, v.r), onSuccess: reload, onError: (e) => pushToast("error", errMsg(e)) });
  if (profile.isLoading) return <Skeleton className="h-40 w-full" />;
  if (profile.isError || !profile.data) return <ErrorState message="Couldn't load your panel settings." onRetry={() => profile.refetch()} />;
  const p = profile.data;
  return (
    <div className="space-y-5">
      <PageHeader title="Community panel" sub="Experienced members can help decide disputes that the parties and a mediator couldn't settle. It's voluntary, unpaid beyond what policy states, and the outcome you vote for never changes anything you receive." />
      <Card className="space-y-3">
        <h2 className="text-[16px]">{p.opted_in ? "You are on the panel list" : "Join the panel list"}</h2>
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-body"><li>You can only be invited to cases where you have no connection to either side.</li><li>You'll see the case file, not private details unrelated to the dispute. You must keep it confidential.</li><li>Votes are secret from the parties. Reasons may be summarised without your name.</li><li>Accounts must be verified, established and in good standing. You can leave the list any time.</li></ul>
        {!p.opted_in ? <><label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-4 w-4" />I'll keep every case confidential and judge only on the evidence.</label><Button disabled={!agree} loading={optIn.isPending} onClick={() => optIn.mutate()}>Join</Button></> : <Button variant="secondary" loading={optOut.isPending} onClick={() => optOut.mutate()}>Leave the list</Button>}
      </Card>
      {p.opted_in && (assignments.isLoading ? <Skeleton className="h-20 w-full" /> : !assignments.data?.length ? <EmptyState icon={Users} title="No invitations right now" description="When you're selected for a case you'll be notified, and it appears here. Selection is random among eligible members." /> : (
        <div className="space-y-2">{assignments.data.map((a) => (
          <Card key={a.assignment_id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[14px] font-medium">{a.dispute_ref} · you are {a.alias}</p><Status value={a.status} /></div>
            <p className="text-[12.5px] text-body">Voting closes {fmtDate(a.closes_at)}{a.has_voted ? " · your vote is recorded" : ""}</p>
            {["accepted", "voted"].includes(a.status) && <Link className="text-[13px] font-medium text-primary hover:underline" to={`/${base}/jury/${a.assignment_id}`}>{a.has_voted ? "View case file" : "Read the case and vote"}</Link>}
            {a.status === "invited" && <div className="flex gap-2"><Button loading={respond.isPending} onClick={() => respond.mutate({ id: a.assignment_id, r: "accept" })}>Accept</Button><Button variant="secondary" onClick={() => respond.mutate({ id: a.assignment_id, r: "decline" })}>Decline</Button></div>}
          </Card>))}</div>))}
    </div>
  );
}

/** The juror's case file and ballot. The parties are shown by role only; the vote is secret and can be cast once. */
export function JuryCasePage() {
  const { assignmentId } = useParams(); const { role } = useRole(); const base = routeBase(role!); const qc = useQueryClient();
  const [option, setOption] = useState<string | null | undefined>(undefined); const [reason, setReason] = useState(""); const [chat, setChat] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["jury-case", assignmentId], queryFn: () => juryRepository.caseFile(assignmentId!) });
  const reload = () => qc.invalidateQueries({ queryKey: ["jury-case", assignmentId] });
  const vote = useMutation({ mutationFn: () => juryRepository.vote(assignmentId!, option ?? null, reason), onSuccess: () => { pushToast("success", "Your vote is recorded. It stays secret."); reload(); }, onError: (e) => pushToast("error", errMsg(e)) });
  const post = useMutation({ mutationFn: () => juryRepository.postDeliberation(assignmentId!, chat), onSuccess: () => { setChat(""); reload(); }, onError: (e) => pushToast("error", errMsg(e)) });
  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (isError || !data) return <ErrorState message="Couldn't open this case file." onRetry={() => refetch()} />;
  const voted = Boolean(data.my_vote); const voting = data.panel.status === "voting";
  return (
    <div className="space-y-4">
      <Link to={`/${base}/jury`} className="text-[13px] text-primary hover:underline">← Community panel</Link>
      <h1 className="text-[20px]">{data.case.ref} · you are {data.assignment.alias}</h1>
      <p role="note" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">Keep this case confidential. {data.panel.binding ? "Both sides agreed to be bound by the panel's decision." : "This panel's decision is a recommendation only: not every party accepted the adjudication terms."}</p>
      <Card className="space-y-2"><h2 className="text-[15px]">The dispute</h2><p className="whitespace-pre-wrap text-[13.5px]">{data.case.summary}</p><p className="text-[12.5px] text-body">Requested: {data.case.requested_outcome}</p></Card>
      <Card className="space-y-2"><h2 className="text-[15px]">Evidence in the bundle</h2>{data.bundle.length === 0 ? <p className="text-[13px] text-body">The mediator has not added items.</p> : data.bundle.map((e: { id: string; from_role: string; body: string }) => <div key={e.id} className="rounded-control bg-canvas p-2.5 text-[13px]"><span className="text-[12px] text-body">From the {e.from_role ?? "mediator"}</span><p className="whitespace-pre-wrap">{e.body}</p></div>)}</Card>
      <Card className="space-y-2"><h2 className="text-[15px]">What the mediator found</h2>{data.mediator_report.map((r: { version: number; summary: string; findings: string }) => <div key={r.version} className="text-[13px]"><p className="font-medium">Version {r.version}</p><p>{r.summary}</p><p className="text-body">{r.findings}</p></div>)}</Card>
      <Card className="space-y-3"><h2 className="text-[15px]">Your vote</h2><p className="text-[12.5px] text-body">{data.rules.how_it_works}</p>
        {voted ? <p className="text-[13.5px]">You voted on {fmtDate(data.my_vote.cast_at)}. Your vote is secret from the parties.</p> : voting ? (
          <>{data.panel.options.map((o: { id: string; label: string }) => <label key={o.id} className="flex items-start gap-2 text-[13.5px]"><input type="radio" name="opt" checked={option === o.id} onChange={() => setOption(o.id)} className="mt-1 h-4 w-4" />{o.label}</label>)}
            <label className="flex items-start gap-2 text-[13.5px]"><input type="radio" name="opt" checked={option === null} onChange={() => setOption(null)} className="mt-1 h-4 w-4" />Abstain</label>
            {option !== null && option !== undefined && <Field id="vr" label="Your reason (at least 10 characters)"><textarea id="vr" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={areaCls} /></Field>}
            <Button disabled={option === undefined} loading={vote.isPending} onClick={() => vote.mutate()}>Cast my vote (final)</Button></>) : <p className="text-[13px] text-body">Voting is closed.</p>}</Card>
      <Card className="space-y-2"><h2 className="text-[15px]">Panel discussion</h2>{data.deliberation.map((m: { alias: string; body: string; created_at: string }, i: number) => <p key={i} className="text-[13px]"><span className="font-medium">{m.alias}:</span> {m.body}</p>)}{voting && <div className="flex gap-2"><input aria-label="Message to the panel" value={chat} onChange={(e) => setChat(e.target.value)} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]" /><Button variant="secondary" disabled={!chat.trim()} onClick={() => post.mutate()}>Send</Button></div>}<p className="text-[12px] text-body">You appear by alias only. Don't share anything that could identify you.</p></Card>
    </div>
  );
}
