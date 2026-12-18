import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { accountRepository, passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/repositories/account";
import { usernameProblem } from "@/app/auth/identifier";
import { pushToast } from "@/lib/toast-store";
import { TwoStepCard } from "@/features/security/TwoStepCard";

const input = "w-full rounded-control border border-border px-3 py-2 text-[13.5px]";

/** How people find you to propose a deal: your verified phone number (phone sign-up, fixed) or a username you choose (email sign-up). */
function UsernameField({ current }: { current: string | null }) {
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  const fixed = current?.startsWith("+") ?? false;
  const problem = value ? usernameProblem(value) : null;
  const save = useMutation({
    mutationFn: () => accountRepository.setUsername(value),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-account"] }); setValue(""); pushToast("success", "Username saved."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <div className="sm:col-span-2">
      <label htmlFor="pf-username" className="mb-1 block text-[13px] font-medium">Username</label>
      {fixed ? (
        <>
          <input id="pf-username" className={`${input} bg-canvas`} value={current ?? ""} readOnly />
          <p className="mt-1 text-[12.5px] text-body">Your verified phone number is your username. People find you by it.</p>
        </>
      ) : (
        <>
          <div className="flex gap-2">
            <input id="pf-username" className={input} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={current ?? "Choose a username"} value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!problem} aria-describedby="pf-username-help" />
            <Button disabled={!value || !!problem} loading={save.isPending} onClick={() => save.mutate()}>{current ? "Change" : "Set"}</Button>
          </div>
          <p id="pf-username-help" className={problem ? "mt-1 text-[12.5px] text-danger" : "mt-1 text-[12.5px] text-body"}>
            {problem ?? (current ? `Your username is ${current}. People find you by it.` : "You have no username yet. Choose one so people can find you to propose a deal.")}
          </p>
        </>
      )}
    </div>
  );
}

/** Name, phone and country. Role and verification are shown but only operations can change them. */
export function ProfileSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["my-account"], queryFn: () => accountRepository.get() });
  const [draft, setDraft] = useState<{ name?: string; phone?: string; country?: string }>({});
  const save = useMutation({
    mutationFn: () => accountRepository.update({ name: draft.name, phone: draft.phone, country: draft.country }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["my-account"] }); setDraft({}); pushToast("success", "Profile saved."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-28" /><SkeletonRows height="h-10" /></Card>;
  if (isError || !data) return <ErrorState message="Your profile settings couldn’t load." onRetry={() => void refetch()} />;
  const dirty = Object.keys(draft).length > 0;
  return (
    <Card className="space-y-4">
      <h2>Profile</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="pf-name" className="mb-1 block text-[13px] font-medium">Name</label><input id="pf-name" className={input} value={draft.name ?? data.name} readOnly={data.identityNameLocked} aria-describedby={data.identityNameLocked ? "pf-name-verified" : undefined} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />{data.identityNameLocked && <p id="pf-name-verified" className="mt-1 text-[12px] text-body">Provider-verified name. It is locked to protect your identity.</p>}</div>
        <div><label htmlFor="pf-email" className="mb-1 block text-[13px] font-medium">Email</label><input id="pf-email" className={`${input} bg-canvas`} value={data.email ?? "—"} readOnly /></div>
        <div><label htmlFor="pf-phone" className="mb-1 block text-[13px] font-medium">Phone</label><input id="pf-phone" className={input} inputMode="tel" placeholder="+234…" value={draft.phone ?? data.phone ?? ""} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></div>
        <UsernameField current={data.username} />
        <div><label htmlFor="pf-country" className="mb-1 block text-[13px] font-medium">Country</label><input id="pf-country" className={input} value={draft.country ?? data.country ?? ""} onChange={(e) => setDraft({ ...draft, country: e.target.value })} /></div>
      </div>
      <p className="text-[12.5px] text-body">Verification status: <span className="font-medium capitalize">{data.verification.replace(/_/g, " ")}</span>. Verification is reviewed by TES operations and can't be changed here.</p>
      <div className="flex gap-2"><Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save changes</Button>{dirty && <Button variant="ghost" onClick={() => setDraft({})}>Cancel</Button>}</div>
    </Card>
  );
}

/** Password change and ending other sessions. */
export function SecuritySection() {
  const { data, isError, refetch } = useQuery({ queryKey: ["my-account"], queryFn: () => accountRepository.get() });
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
  return (
    <div className="space-y-4">
      {isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning/25 bg-warning-subtle px-3 py-2.5 text-[13px] text-warning"><span>Your account email couldn’t load. Password changes still work; retry to restore the email reset option.</span><Button variant="ghost" onClick={() => void refetch()}>Retry</Button></div>}
      <TwoStepCard intro="Protect withdrawals and sensitive account actions with a time-based code from your authenticator app." />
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
        <div><h2>Devices and sessions</h2><p className="mt-1 text-[12.5px] text-body">This ends other active sessions without signing you out on this device. Use it if you lose a phone or notice an unfamiliar sign-in.</p></div>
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
  const { data = [], isLoading, isError, refetch } = useQuery({ queryKey: ["my-account-requests"], queryFn: () => accountRepository.listRequests() });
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
          <Button variant="secondary" disabled={isLoading || isError || open("data_export")} loading={create.isPending && create.variables === "data_export"} onClick={() => create.mutate("data_export")}>{open("data_export") ? "Export requested" : "Request data export"}</Button>
          <Button variant="secondary" disabled={isLoading || isError || open("account_deletion")} loading={create.isPending && create.variables === "account_deletion"} onClick={() => create.mutate("account_deletion")}>{open("account_deletion") ? "Deletion requested" : "Request account deletion"}</Button>
        </div>
      </Card>
      {isLoading && <Card><SkeletonRows height="h-12" /></Card>}
      {isError && <ErrorState message="Your privacy requests couldn’t load." onRetry={() => void refetch()} />}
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
