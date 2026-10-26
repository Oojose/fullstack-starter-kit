import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { accountRepository, passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/repositories/account";
import { isProductionMode } from "@/lib/app-mode";
import { pushToast } from "@/lib/toast-store";

const input = "w-full rounded-control border border-border px-3 py-2 text-[13.5px]";

/** Name, phone and country. Role and verification are shown but only operations can change them. */
export function ProfileSection() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["my-account"], queryFn: () => accountRepository.get() });
  const [draft, setDraft] = useState<{ name?: string; phone?: string; country?: string }>({});
  const save = useMutation({
    mutationFn: () => accountRepository.update({ name: draft.name, phone: draft.phone, country: draft.country }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-account"] }); setDraft({}); pushToast("success", "Profile saved."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (isLoading || !data) return <Card><p className="text-[13.5px] text-body">Loading…</p></Card>;
  const dirty = Object.keys(draft).length > 0;
  return (
    <Card className="space-y-4">
      <h2>Profile</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="pf-name" className="mb-1 block text-[13px] font-medium">Name</label><input id="pf-name" className={input} value={draft.name ?? data.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
        <div><label htmlFor="pf-email" className="mb-1 block text-[13px] font-medium">Email</label><input id="pf-email" className={`${input} bg-canvas`} value={data.email ?? "—"} readOnly /></div>
        <div><label htmlFor="pf-phone" className="mb-1 block text-[13px] font-medium">Phone</label><input id="pf-phone" className={input} inputMode="tel" placeholder="+234…" value={draft.phone ?? data.phone ?? ""} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></div>
        <div><label htmlFor="pf-country" className="mb-1 block text-[13px] font-medium">Country</label><input id="pf-country" className={input} value={draft.country ?? data.country ?? ""} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /></div>
      </div>
      <p className="text-[12.5px] text-body">Verification status: <span className="font-medium capitalize">{data.verification.replace(/_/g, " ")}</span>. Verification is reviewed by TES operations and can't be changed here.</p>
      <div className="flex gap-2"><Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button>{dirty && <Button variant="ghost" onClick={() => setDraft({})}>Cancel</Button>}</div>
    </Card>
  );
}

/** Password change and ending other sessions. Unavailable in the demo build, where there are no passwords. */
export function SecuritySection() {
  const { data } = useQuery({ queryKey: ["my-account"], queryFn: () => accountRepository.get() });
  const [pw, setPw] = useState(""); const [confirm, setConfirm] = useState("");
  const problem = pw ? passwordProblem(pw, confirm) : null;
  const change = useMutation({
    mutationFn: () => accountRepository.changePassword(pw, confirm),
    onSuccess: () => { setPw(""); setConfirm(""); pushToast("success", "Password updated."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const others = useMutation({
    mutationFn: () => accountRepository.signOutOtherDevices(),
    onSuccess: () => pushToast("success", "Signed out of all other devices."),
    onError: (e: Error) => pushToast("error", e.message),
  });
  const reset = useMutation({
    mutationFn: () => accountRepository.sendPasswordReset(data!.email!),
    onSuccess: () => pushToast("success", "Password reset email sent."),
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (!isProductionMode) return <Card><h2 className="mb-2">Security</h2><p className="text-[13.5px] text-body">Passwords and device sessions apply to live accounts. The demo build signs you in as a sample persona, so there is nothing to change here.</p></Card>;
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2>Change password</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="pw-new" className="mb-1 block text-[13px] font-medium">New password</label><input id="pw-new" type="password" autoComplete="new-password" className={input} value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div><label htmlFor="pw-conf" className="mb-1 block text-[13px] font-medium">Confirm new password</label><input id="pw-conf" type="password" autoComplete="new-password" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
        </div>
        <p className={problem ? "text-[12.5px] text-warning" : "text-[12.5px] text-body"} role={problem ? "alert" : undefined}>{problem ?? `At least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number.`}</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!pw || !!problem} loading={change.isPending} onClick={() => change.mutate()}>Update password</Button>
          {data?.email && <Button variant="ghost" loading={reset.isPending} onClick={() => reset.mutate()}>Email me a reset link instead</Button>}
        </div>
      </Card>
      <Card className="space-y-2">
        <h2>Devices</h2>
        <p className="text-[13px] text-body">Signed in somewhere you don't recognise? End every other session. You stay signed in here.</p>
        <Button variant="secondary" loading={others.isPending} onClick={() => others.mutate()}>Sign out other devices</Button>
      </Card>
    </div>
  );
}

const KIND_LABEL = { data_export: "Data export", account_deletion: "Account deletion" } as const;
const STATUS_LABEL = { open: "Received", in_review: "In review", completed: "Completed", declined: "Declined" } as const;

/** Privacy requests handled by TES operations from the admin back office. Nothing here deletes data instantly. */
export function PrivacySection() {
  const qc = useQueryClient();
  const { data = [] } = useQuery({ queryKey: ["my-account-requests"], queryFn: () => accountRepository.listRequests() });
  const [reason, setReason] = useState("");
  const create = useMutation({
    mutationFn: (kind: "data_export" | "account_deletion") => accountRepository.createRequest(kind, reason),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-account-requests"] }); setReason(""); pushToast("success", "Request received. Our team will review it."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const open = (k: string) => data.some((r) => r.kind === k && (r.status === "open" || r.status === "in_review"));
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2>Your data</h2>
        <p className="text-[13px] text-body">Ask for a copy of your data or for your account to be closed. A person on the TES team reviews each request. Records we must keep for financial or legal reasons (orders, payments, ledger entries, audit history) are retained even if your account is closed.</p>
        <div><label htmlFor="pv-reason" className="mb-1 block text-[13px] font-medium">Note (optional)</label><textarea id="pv-reason" rows={2} maxLength={1000} className={input} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={open("data_export")} loading={create.isPending && create.variables === "data_export"} onClick={() => create.mutate("data_export")}>{open("data_export") ? "Export requested" : "Request data export"}</Button>
          <Button variant="secondary" disabled={open("account_deletion")} loading={create.isPending && create.variables === "account_deletion"} onClick={() => create.mutate("account_deletion")}>{open("account_deletion") ? "Deletion requested" : "Request account deletion"}</Button>
        </div>
      </Card>
      {data.length > 0 && (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13.5px]">
                <div><p className="font-medium">{KIND_LABEL[r.kind]}</p><p className="text-[12px] text-body">{new Date(r.createdAt).toLocaleDateString()}{r.resolutionNote ? ` · ${r.resolutionNote}` : ""}</p></div>
                <span className="rounded-full bg-canvas px-2.5 py-0.5 text-[12px]">{STATUS_LABEL[r.status]}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
