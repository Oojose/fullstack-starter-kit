import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, FileCheck2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { verificationRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { useRole } from "@/app/RoleContext";
import { expiryState } from "@/lib/rules/verificationPolicy";
import type { VerificationCase } from "@/types/trust";
import { Field, PageHeader, Status, errMsg, fmtDate, inputCls, label } from "./ui";

const CONSENT_VERSION = "ng-v1";
const CHECK_COPY: Record<string, { name: string; why: string }> = {
  contact: { name: "Email", why: "So we can reach you and protect your account. Phone SMS verification is deferred." },
  identity: { name: "Identity", why: "Confirms you are who you say you are. Needed to withdraw money." },
  business: { name: "Business registration", why: "Confirms your business is registered and you may act for it." },
  aml: { name: "Sanctions and compliance screening", why: "Run by a screening provider where the law requires it." },
  role_credential: { name: "Transport credentials", why: "Your licence, vehicle papers and insurance, checked and tracked for expiry." },
  payout: { name: "Payout account", why: "A bank account in your own name to receive withdrawals." },
};
const DOC_OPTIONS: Record<string, { value: string; label: string; expires?: boolean }[]> = {
  agent: [{ value: "drivers_license", label: "Driver's licence", expires: true }, { value: "vehicle_registration", label: "Vehicle registration", expires: true }, { value: "vehicle_insurance", label: "Vehicle insurance", expires: true }, { value: "commercial_transport_license", label: "Commercial transport licence", expires: true }, { value: "proof_of_address", label: "Proof of address" }],
  seller: [{ value: "national_id", label: "National ID" }, { value: "passport", label: "Passport" }, { value: "proof_of_address", label: "Proof of address" }, { value: "permit", label: "Permit or licence for regulated goods", expires: true }],
  buyer: [{ value: "national_id", label: "National ID" }, { value: "passport", label: "Passport" }, { value: "drivers_license", label: "Driver's licence", expires: true }],
  sourcer: [{ value: "national_id", label: "National ID" }, { value: "passport", label: "Passport" }, { value: "proof_of_address", label: "Proof of address" }],
};

function CaseCard({ c, role, onChange }: { c: VerificationCase; role: string; onChange: () => void }) {
  const [docType, setDocType] = useState(DOC_OPTIONS[role]?.[0]?.value ?? "national_id"); const [expires, setExpires] = useState(""); const [file, setFile] = useState<File | null>(null);
  const editable = ["draft", "info_requested"].includes(c.stage);
  const opt = DOC_OPTIONS[role]?.find((o) => o.value === docType);
  const add = useMutation({ mutationFn: () => verificationRepository.addDocument(c.id, docType, file, expires || null), onSuccess: () => { setFile(null); setExpires(""); onChange(); pushToast("success", "Document added."); }, onError: (e) => pushToast("error", errMsg(e)) });
  const submit = useMutation({ mutationFn: () => verificationRepository.submit(c.id), onSuccess: () => { onChange(); pushToast("success", "Submitted for review."); }, onError: (e) => pushToast("error", errMsg(e)) });
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[16px]">{label(c.role === "agent" ? "transporter" : c.role)} verification · {label(c.subject_type)}</h2><Status value={c.stage} /></div>
      <p className="text-[12.5px] text-body">{c.ref} · {c.country}{c.submitted_at ? ` · submitted ${fmtDate(c.submitted_at)}` : ""}</p>
      {c.rejection_reason && <p role="alert" className="rounded-control bg-danger-subtle px-3 py-2 text-[13px]"><span className="font-medium">Not approved:</span> {c.rejection_reason}</p>}
      <ul className="divide-y divide-border">{c.checks.map((k) => (
        <li key={k.check_type} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><div><p className="text-[13.5px] font-medium text-ink">{CHECK_COPY[k.check_type]?.name ?? label(k.check_type)}</p><p className="text-[12.5px] text-body">{CHECK_COPY[k.check_type]?.why}</p></div><div className="text-right"><Status value={k.status} />{k.expires_at && <p className="mt-0.5 text-[12px] text-body">valid until {new Date(k.expires_at).toLocaleDateString()}</p>}</div></li>))}</ul>
      {c.documents.length > 0 && <div><h3 className="mb-1 text-[13px] font-medium">Your documents</h3><ul className="space-y-1 text-[13px]">{c.documents.map((d) => { const ex = expiryState(d.expires_at); return <li key={d.id} className="flex flex-wrap items-center gap-2"><FileCheck2 className="h-4 w-4 text-body" aria-hidden />{label(d.doc_type)} <Status value={d.status} />{ex === "soon" && <span className="text-warning">expires soon ({new Date(d.expires_at!).toLocaleDateString()})</span>}{ex === "expired" && <span className="text-danger">expired. Upload a renewed one.</span>}{d.rejected_reason && <span className="text-danger">{d.rejected_reason}</span>}</li>; })}</ul></div>}
      {editable && (
        <div className="space-y-3 rounded-control bg-canvas p-3">
          <h3 className="text-[13px] font-medium">Add a document</h3>
          <p className="text-[12.5px] text-body">Files go to a private store and are visible only to you and the reviewers assigned to your case. Each time a reviewer opens a document it is logged. Don't send documents by chat or email.</p>
          <Field id={`dt-${c.id}`} label="Document type"><select id={`dt-${c.id}`} value={docType} onChange={(e) => setDocType(e.target.value)} className={inputCls}>{(DOC_OPTIONS[role] ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
          {opt?.expires && <Field id={`ex-${c.id}`} label="Expiry date" hint="We remind you 30 days before it expires."><input id={`ex-${c.id}`} type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className={inputCls} /></Field>}
          <Field id={`fl-${c.id}`} label="File (JPG, PNG or PDF, up to 10 MB)"><input id={`fl-${c.id}`} type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-[13px]" /></Field>
          <div className="flex flex-wrap gap-2"><Button variant="secondary" loading={add.isPending} onClick={() => add.mutate()} disabled={Boolean(opt?.expires) && !expires}>Upload</Button><Button loading={submit.isPending} onClick={() => submit.mutate()}>Submit for review</Button></div>
        </div>
      )}
    </Card>
  );
}

export function VerificationPage() {
  const { role } = useRole(); const qc = useQueryClient(); const [consent, setConsent] = useState(false); const [subject, setSubject] = useState<"individual" | "business">("individual");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["my-verification"], queryFn: () => verificationRepository.mine() });
  const start = useMutation({ mutationFn: () => verificationRepository.start(role!, subject, "NG", CONSENT_VERSION), onSuccess: () => qc.invalidateQueries({ queryKey: ["my-verification"] }), onError: (e) => pushToast("error", errMsg(e)) });
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  if (isError || !data) return <ErrorState message="Couldn't load your verification." onRetry={() => refetch()} />;
  const s = data.summary; const reload = () => qc.invalidateQueries({ queryKey: ["my-verification"] });
  const rows: [string, boolean][] = [["Account", s.account_created], ["Email", s.contact_verified], ["Identity", s.identity_verified], ["Business", s.business_verified], ["Compliance screening", s.aml_screened], ["Role credentials", s.role_credentials_verified], ["Payout account", s.payout_verified]];
  return (
    <div className="space-y-5">
      <PageHeader title="Verification" sub="Verification is built in steps. You can browse and sign up freely; what you can do with money or take on as work depends on which steps are complete for your country and role." />
      <Card><ul className="grid gap-2 sm:grid-cols-2">{rows.map(([n, ok]) => <li key={n} className="flex items-center gap-2 text-[13.5px]"><BadgeCheck className={`h-4 w-4 ${ok ? "text-success" : "text-body/40"}`} aria-hidden /><span className={ok ? "text-ink" : "text-body"}>{n}</span><span className="sr-only">{ok ? "complete" : "not complete"}</span></li>)}</ul></Card>
      {data.cases.map((c) => <CaseCard key={c.id} c={c} role={role!} onChange={reload} />)}
      {!data.cases.some((c) => c.stage !== "rejected") && (
        <Card className="space-y-3">
          <h2 className="text-[16px]">Start verification</h2>
          {(role === "seller" || role === "agent") && <Field id="vs" label="Verifying as"><select id="vs" value={subject} onChange={(e) => setSubject(e.target.value as "individual" | "business")} className={inputCls}><option value="individual">An individual</option><option value="business">A registered business</option></select></Field>}
          <div className="rounded-control bg-canvas p-3 text-[13px] text-body"><p className="font-medium text-ink">What we collect and why</p><p>Identity and business details are checked by an authorised verification provider. TES keeps the outcome and the documents you upload, not your full ID numbers, and not your biometric data. Documents are kept for the period set for your country, and you can ask about or request deletion of your data from Settings.</p></div>
          <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4" />I understand this and agree to my details being checked for verification.</label>
          <Button disabled={!consent} loading={start.isPending} onClick={() => start.mutate()}>Begin</Button>
        </Card>
      )}
    </div>
  );
}
