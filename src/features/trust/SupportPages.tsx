import { useState } from "react";
import { Link, useNavigate, useParams } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LifeBuoy } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { supportRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { SUPPORT_CATEGORIES, type SupportCategory } from "@/types/trust";
import { Field, PageHeader, Status, areaCls, errMsg, fmtDate, inputCls, label } from "./ui";

export function SupportListPage() {
  const { role } = useRole(); const base = routeBase(role!);
  const qc = useQueryClient(); const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [category, setCategory] = useState<SupportCategory>("general"); const [subject, setSubject] = useState(""); const [body, setBody] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["my-tickets"], queryFn: () => supportRepository.mine() });
  const open = useMutation({
    mutationFn: () => supportRepository.open({ category, subject, body }),
    onSuccess: (t) => { qc.invalidateQueries({ queryKey: ["my-tickets"] }); pushToast("success", `Request ${t.ref} sent. We'll reply here.`); setCreating(false); setSubject(""); setBody(""); navigate(`/${base}/support/${t.id}`); },
    onError: (e) => pushToast("error", errMsg(e)),
  });
  return (
    <div className="space-y-5">
      <PageHeader title="Help & support" sub="Ask us anything about your account, a payment, a delivery or a problem with another user. If a transaction has gone wrong, report it from the order so the funds can be held." action={!creating && <Button onClick={() => setCreating(true)}>New request</Button>} />
      {creating && (
        <Card className="space-y-3">
          <Field id="sup-cat" label="What is this about?"><select id="sup-cat" value={category} onChange={(e) => setCategory(e.target.value as SupportCategory)} className={inputCls}>{SUPPORT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></Field>
          {category === "fraud_suspicious" && <p role="note" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">Never share your password or one-time codes with anyone, including us. This request is treated as urgent.</p>}
          <Field id="sup-sub" label="Short title"><input id="sup-sub" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} className={inputCls} /></Field>
          <Field id="sup-body" label="Tell us what's happening" hint="Include order or request references if you have them. Don't include passwords or card numbers."><textarea id="sup-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} className={areaCls} /></Field>
          <div className="flex gap-2"><Button loading={open.isPending} disabled={subject.trim().length < 3 || body.trim().length < 10} onClick={() => open.mutate()}>Send request</Button><Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button></div>
        </Card>
      )}
      {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? <ErrorState message="Couldn't load your requests." onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState icon={LifeBuoy} title="No requests yet" description="When you contact support, your conversation appears here so you can follow it." actionLabel="Contact support" onAction={() => setCreating(true)} />
      ) : (
        <div className="space-y-2">{data.map((t) => (
          <Link key={t.id} to={`/${base}/support/${t.id}`} className="block rounded-card border border-border bg-surface p-4 shadow-subtle hover:bg-canvas">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[14px] font-medium text-ink">{t.subject}</p><Status value={t.status} /></div>
            <p className="mt-1 text-[12.5px] text-body">{t.ref} · {label(t.category)} · updated {fmtDate(t.updated_at)}</p>
          </Link>
        ))}</div>
      )}
    </div>
  );
}

export function SupportTicketPage() {
  const { ticketId } = useParams(); const { role } = useRole(); const base = routeBase(role!); const qc = useQueryClient();
  const [text, setText] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["ticket", ticketId], queryFn: () => supportRepository.get(ticketId!), refetchInterval: 15_000 });
  const send = useMutation({ mutationFn: () => supportRepository.post(ticketId!, text), onSuccess: () => { setText(""); qc.invalidateQueries({ queryKey: ["ticket", ticketId] }); }, onError: (e) => pushToast("error", errMsg(e)) });
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (isError || !data) return <ErrorState message="Couldn't open this request." onRetry={() => refetch()} />;
  const closed = ["resolved", "closed"].includes(data.ticket.status);
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <Link to={`/${base}/support`} className="inline-flex min-h-9 items-center rounded-control px-2 text-[13px] font-medium text-primary hover:bg-primary-subtle">← Help & support</Link>
      <PageHeader title={data.ticket.subject} sub={`${data.ticket.ref} · ${label(data.ticket.category)} · opened ${fmtDate(data.ticket.created_at)}`} action={<Status value={data.ticket.status} />} />
      <div className="space-y-3 rounded-[18px] border border-border bg-canvas/60 p-3 sm:p-4" aria-live="polite">{data.messages.map((m) => (
        <div key={m.id} className={`max-w-[85%] rounded-card border p-3 text-[13.5px] ${m.author_kind === "staff" ? "border-border bg-surface" : "ml-auto border-primary/20 bg-primary-subtle"}`}>
          <p className="mb-1 text-[12px] font-medium text-body">{m.author_kind === "staff" ? "TES Support" : "You"} · {fmtDate(m.created_at)}</p><p className="whitespace-pre-wrap text-ink">{m.body}</p>
        </div>))}</div>
      {data.ticket.resolution_summary && <p className="rounded-control bg-success-subtle px-3 py-2 text-[13px]"><span className="font-medium">Resolution:</span> {data.ticket.resolution_summary}</p>}
      <Card className="space-y-2">
        <Field id="reply" label={closed ? "Need more help? Reply to reopen this request" : "Reply"}><textarea id="reply" rows={3} value={text} onChange={(e) => setText(e.target.value)} className={areaCls} /></Field>
        <Button disabled={!text.trim()} loading={send.isPending} onClick={() => send.mutate()}>Send</Button>
      </Card>
    </div>
  );
}
