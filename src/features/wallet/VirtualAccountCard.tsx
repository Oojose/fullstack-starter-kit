import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { walletRepository } from "@/lib/repositories";

const CURRENCY = "NGN";
const input = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";

/** NGN bank-transfer deposits: shows the signed-in customer's OWN dedicated account number, or the honest state of getting one
 *  (not started / being set up / failed with a reason). Nothing is ever shown as credited here — the wallet balance changes only when the
 *  provider's transfer is verified on the server. BVN and bank details are sent once to the server and are not kept in this page. */
export function VirtualAccountCard() {
  const qc = useQueryClient();
  const acct = useQuery({ queryKey: ["virtual-account", CURRENCY], queryFn: () => walletRepository.getVirtualAccount(CURRENCY), refetchInterval: (q) => (q.state.data?.status === "requested" ? 8000 : false) });
  const banks = useQuery({ queryKey: ["payout-banks"], queryFn: () => walletRepository.listBanks(), staleTime: 3_600_000 });
  const [f, setF] = useState({ firstName: "", lastName: "", phone: "", bvn: "", accountNumber: "", bankCode: "", consent: false });
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string | boolean) => { setF((p) => ({ ...p, [k]: v })); setError(null); };
  const submit = useMutation({
    mutationFn: () => walletRepository.requestVirtualAccount(f),
    onSuccess: (r) => {
      setF((p) => ({ ...p, bvn: "", accountNumber: "" }));   // sensitive values leave the page as soon as they've been sent
      if (!r.ok) { setError(r.message); return; }
      setNote(r.note ?? null); qc.invalidateQueries({ queryKey: ["virtual-account"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  if (acct.isLoading) return <Skeleton className="h-32" />;
  if (acct.isError) return <Card><p role="alert" className="text-[13px] text-warning">We couldn't load your account number. Try again shortly.</p></Card>;
  const a = acct.data!;

  if (a.status === "active") return (
    <Card className="space-y-2">
      <h2 className="text-[15px]">Add money by bank transfer</h2>
      <p className="text-[13px] text-body">Transfer naira from any Nigerian bank app to your personal TES account number. Your wallet is credited once the bank transfer is confirmed.</p>
      <dl className="grid gap-1 text-[13.5px] sm:grid-cols-[8rem_1fr]">
        <dt className="text-body">Account number</dt><dd className="font-semibold tabular-nums">{a.accountNumber}</dd>
        <dt className="text-body">Bank</dt><dd>{a.bankName}</dd>
        <dt className="text-body">Account name</dt><dd>{a.accountName}</dd>
      </dl>
      <p className="text-[12px] text-body">Only send naira (NGN) from a bank account in your own name. A transfer under review is shown under “Money in motion” until it clears.</p>
    </Card>
  );

  if (a.status === "requested") return (
    <Card className="space-y-1">
      <h2 className="text-[15px]">Setting up your account number</h2>
      <p role="status" className="text-[13px] text-body">{note ?? "We're verifying your details and creating your account number. This usually takes a few minutes; this page updates by itself."}</p>
    </Card>
  );

  return (
    <Card className="space-y-3">
      <h2 className="text-[15px]">Add money by bank transfer</h2>
      {a.status === "failed" && <p role="alert" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">{a.reason ?? "We couldn't set up your account number."}</p>}
      <p className="text-[13px] text-body">Get a personal account number to fund your wallet from your bank app. We use your details only to create it, and we don't keep your BVN or bank account number.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-[12.5px] font-medium">First name<input className={input} autoComplete="given-name" value={f.firstName} onChange={(e) => set("firstName", e.target.value)} /></label>
        <label className="text-[12.5px] font-medium">Last name<input className={input} autoComplete="family-name" value={f.lastName} onChange={(e) => set("lastName", e.target.value)} /></label>
        <label className="text-[12.5px] font-medium">Mobile number (no SMS code)<input className={input} inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="0801 234 5678" /></label>
        <label className="text-[12.5px] font-medium">BVN<input className={input} inputMode="numeric" autoComplete="off" maxLength={11} value={f.bvn} onChange={(e) => set("bvn", e.target.value.replace(/\D/g, ""))} /></label>
        <label className="text-[12.5px] font-medium">Your bank
          <select className={input} value={f.bankCode} onChange={(e) => set("bankCode", e.target.value)}><option value="">Choose your bank</option>{(banks.data ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select>
        </label>
        <label className="text-[12.5px] font-medium">Account number at that bank<input className={input} inputMode="numeric" autoComplete="off" maxLength={10} value={f.accountNumber} onChange={(e) => set("accountNumber", e.target.value.replace(/\D/g, ""))} /></label>
      </div>
      <p className="text-[12px] text-body">Enter your name exactly as it appears on your BVN and bank account.</p>
      <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-1" checked={f.consent} onChange={(e) => set("consent", e.target.checked)} /><span>I agree that TES may share these details with its payment provider to verify me and create a bank account number for my wallet.</span></label>
      {error && <p role="alert" className="text-[13px] text-warning">{error}</p>}
      <Button variant="secondary" disabled={!f.consent} loading={submit.isPending} onClick={() => submit.mutate()}>Get my account number</Button>
    </Card>
  );
}
