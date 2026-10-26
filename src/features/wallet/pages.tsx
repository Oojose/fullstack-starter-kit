import { WalletExtras } from "@/features/trust/WalletExtras";
import { useState } from "react";
import { Link, useSearchParams } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Landmark } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { walletRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { isProductionMode } from "@/lib/app-mode";
import { money } from "@/lib/format";
import { pushToast } from "@/lib/toast-store";
import { routeBase } from "@/app/nav";

const CURRENCY = "NGN";
const toMajor = (minor: number) => minor / 100;
const TYPE_LABEL: Record<string, string> = {
  seller_payout: "Sale proceeds", delivery_agent_fee: "Delivery fee", deal_agent_commission: "Deal commission", sourcer_service_fee: "Sourcing fee",
  refund: "Refund", withdrawal: "Withdrawal", withdrawal_hold: "Withdrawal hold", withdrawal_release: "Withdrawal released", wallet_topup: "Top-up",
  wallet_reservation: "Reserved", reservation_release: "Reservation released", adjustment: "Adjustment",
};
const VERIFY_TONE: Record<string, StatusTone> = { verified: "success", pending: "pending", unverified: "warning", rejected: "danger" };

function AddAccountForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ accountHolderName: "", bankName: "", accountIdentifier: "", currency: "NGN", country: "NG" });
  const add = useMutation({
    mutationFn: () => walletRepository.addPayoutAccount({ ...f, bankCode: bankCode || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["payout-accounts"] }); pushToast("success", "Payout account added. It must be verified before you can withdraw."); onDone(); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const banks = useQuery({ queryKey: ["payout-banks"], queryFn: () => walletRepository.listBanks(), staleTime: 3_600_000 });
  const [bankCode, setBankCode] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const cls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";
  return (
    <Card className="space-y-3">
      <h2>Add a payout account</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="holder" className="mb-1 block text-[12.5px] font-medium">Account holder name</label><input id="holder" className={cls} value={f.accountHolderName} onChange={set("accountHolderName")} autoComplete="name" /><p className="mt-0.5 text-[11.5px] text-body">Must match the name on your TES account.</p></div>
        <div><label htmlFor="bank" className="mb-1 block text-[12.5px] font-medium">Bank or mobile-money provider</label>
          {(banks.data ?? []).length > 0
            ? <select id="bank" className={cls} value={bankCode} onChange={(e) => { setBankCode(e.target.value); setF({ ...f, bankName: banks.data!.find((b) => b.code === e.target.value)?.name ?? "" }); }}><option value="">Choose your bank…</option>{banks.data!.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select>
            : <input id="bank" className={cls} value={f.bankName} onChange={set("bankName")} />}</div>
        <div><label htmlFor="acct" className="mb-1 block text-[12.5px] font-medium">Account number</label><input id="acct" inputMode="numeric" className={cls} value={f.accountIdentifier} onChange={set("accountIdentifier")} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="ccy" className="mb-1 block text-[12.5px] font-medium">Currency</label><input id="ccy" className={cls} value={f.currency} maxLength={3} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></div>
          <div><label htmlFor="cty" className="mb-1 block text-[12.5px] font-medium">Country</label><input id="cty" className={cls} value={f.country} maxLength={2} onChange={(e) => setF({ ...f, country: e.target.value.toUpperCase() })} /></div>
        </div>
      </div>
      <div className="flex gap-2"><Button loading={add.isPending} onClick={() => add.mutate()}>Save account</Button><Button variant="ghost" onClick={onDone}>Cancel</Button></div>
    </Card>
  );
}

function WithdrawForm({ accounts, availableMinor }: { accounts: { id: string; bankName: string; masked: string; verificationStatus: string; isDefault: boolean }[]; availableMinor: number }) {
  const [amount, setAmount] = useState("");
  const [profileId, setProfileId] = useState(accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? "");
  const [refusal, setRefusal] = useState<string | null>(null);
  const qc = useQueryClient();
  const minor = Math.round(Number(amount) * 100);
  const submit = useMutation({
    mutationFn: () => walletRepository.requestWithdrawal({ amountMinor: minor, currency: CURRENCY, payoutProfileId: profileId }),
    onSuccess: (r) => { if (r.ok) { setRefusal(null); setAmount(""); qc.invalidateQueries({ queryKey: ["wallet"] }); pushToast("success", "Withdrawal requested."); } else setRefusal(r.message); },
    onError: (e: Error) => setRefusal(e.message),
  });
  return (
    <Card className="space-y-3">
      <h2>Withdraw</h2>
      <p className="text-[12.5px] text-body">You can withdraw available funds only — money held in escrow, reserved, disputed or pending is excluded.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="wd-amount" className="mb-1 block text-[12.5px] font-medium">Amount ({CURRENCY})</label>
          <input id="wd-amount" type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => { setAmount(e.target.value); setRefusal(null); }} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]" />
          <button type="button" className="mt-1 text-[12px] font-medium text-primary hover:underline" onClick={() => setAmount(String(toMajor(availableMinor)))}>Use all available ({money(toMajor(availableMinor), CURRENCY)})</button>
        </div>
        <div>
          <label htmlFor="wd-acct" className="mb-1 block text-[12.5px] font-medium">To</label>
          <select id="wd-acct" value={profileId} onChange={(e) => setProfileId(e.target.value)} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.bankName} {a.masked}{a.verificationStatus !== "verified" ? ` (${a.verificationStatus})` : ""}</option>)}
          </select>
        </div>
      </div>
      {refusal && <p role="alert" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]"><b>Not requested.</b> {refusal} No money has moved.</p>}
      <Button loading={submit.isPending} disabled={!(minor > 0) || !profileId} onClick={() => submit.mutate()}>Request withdrawal</Button>
    </Card>
  );
}

/** One wallet screen for every role: whatever settles to you lands here, derived from the ledger — never a typed-in number. */
export function WalletPage() {
  const { role } = useRole();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [params] = useSearchParams();
  const returning = params.get("topup") === "1";   // came back from the provider's checkout; the credit arrives via webhook, so poll briefly
  const wallet = useQuery({ queryKey: ["wallet", CURRENCY], queryFn: () => walletRepository.get(CURRENCY), refetchInterval: returning ? 4000 : false });
  const accounts = useQuery({ queryKey: ["payout-accounts"], queryFn: () => walletRepository.listPayoutAccounts() });
  const [topUp, setTopUp] = useState("");
  const [topUpError, setTopUpError] = useState<string | null>(null);
  const realTopUp = useMutation({
    mutationFn: () => walletRepository.startTopUp(Math.round(Number(topUp) * 100), `${window.location.origin}/${role}/wallet?topup=1`),
    onSuccess: (r) => { window.location.assign(r.authorizationUrl); },   // hand off to the provider's secure checkout
    onError: (e: Error) => setTopUpError(e.message),
  });
  const addFunds = useMutation({ mutationFn: () => walletRepository.demoTopUp(Math.round(Number(topUp) * 100), CURRENCY), onSuccess: () => { setTopUp(""); qc.invalidateQueries({ queryKey: ["wallet"] }); pushToast("success", "Test funds added."); }, onError: (e: Error) => pushToast("error", e.message) });
  const verify = useMutation({ mutationFn: (id: string) => walletRepository.demoVerify(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["payout-accounts"] }) });

  if (wallet.isLoading || accounts.isLoading) return <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>;
  if (wallet.isError || accounts.isError) return <ErrorState message="Your wallet couldn't load." onRetry={() => { wallet.refetch(); accounts.refetch(); }} />;
  const b = wallet.data!.balances; const act = wallet.data!.activity; const accs = accounts.data!;

  return (
    <div className="max-w-3xl space-y-5">
      <h1>Wallet</h1>
      <WalletExtras balances={{ available: b.availableMinor, reserved: b.reservedMinor, pending: b.pendingMinor }} currency={CURRENCY} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="sm:col-span-2"><p className="text-meta uppercase text-body">Available</p><p className="text-[28px] font-semibold">{money(toMajor(b.availableMinor), CURRENCY)}</p><p className="text-[12px] text-body">Ready to withdraw</p></Card>
        <Card><p className="text-meta uppercase text-body">Reserved</p><p className="text-[20px] font-semibold">{money(toMajor(b.reservedMinor), CURRENCY)}</p></Card>
        <Card><p className="text-meta uppercase text-body">Withdrawn</p><p className="text-[20px] font-semibold">{money(toMajor(b.withdrawnMinor), CURRENCY)}</p></Card>
      </div>
      <p className="text-[12.5px] text-body">Money still in escrow on open orders isn't yours yet — it lands here when an order settles. See <Link to={role === "sourcer" ? "/sourcer/sourcing" : `/${routeBase(role)}/orders`} className="text-primary hover:underline">{role === "sourcer" ? "your requests" : "your orders"}</Link> for what's in progress.</p>

      {returning && <p role="status" className="rounded-control bg-canvas px-3 py-2 text-[13px] text-body">Thanks — we're confirming your payment with the provider. Your balance updates here as soon as it's confirmed.</p>}
      {isProductionMode && (
        <Card className="space-y-2">
          <div className="flex flex-wrap items-end gap-3">
            <div><label htmlFor="realtopup" className="mb-1 block text-[12.5px] font-medium">Add money ({CURRENCY})</label><input id="realtopup" type="number" min={0} value={topUp} onChange={(e) => { setTopUp(e.target.value); setTopUpError(null); }} className="min-h-10 w-44 rounded-control border border-border px-3 text-[13.5px]" /></div>
            <Button variant="secondary" disabled={!(Number(topUp) > 0)} loading={realTopUp.isPending} onClick={() => realTopUp.mutate()}>Continue to payment</Button>
          </div>
          {topUpError && <p role="alert" className="text-[13px] text-warning">{topUpError}</p>}
          <p className="text-[12px] text-body">You'll pay on the payment provider's secure page. Your wallet is only credited once the provider confirms the payment.</p>
        </Card>
      )}
      {!isProductionMode && (
        <Card className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="topup" className="mb-1 block text-[12.5px] font-medium">Add test funds ({CURRENCY})</label><input id="topup" type="number" min={0} value={topUp} onChange={(e) => setTopUp(e.target.value)} placeholder="e.g. 200000" className="min-h-10 w-44 rounded-control border border-border px-3 text-[13.5px]" /></div>
          <Button variant="secondary" disabled={!(Number(topUp) > 0)} loading={addFunds.isPending} onClick={() => addFunds.mutate()}>Add</Button>
          <p className="basis-full text-[12px] text-body">Demo only — stands in for paying in by bank, card or mobile money, which isn't connected yet. You need available funds to request a Sourcer.</p>
        </Card>
      )}

      <section aria-label="Recent activity" className="space-y-2">
        <h2>Recent activity</h2>
        {act.length === 0 ? <EmptyState icon={Landmark} title="No activity yet" description="Sale proceeds, delivery fees, commissions and refunds appear here as orders settle." /> : (
          <ul className="divide-y divide-border rounded-card border border-border bg-surface">
            {act.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${a.direction === "in" ? "bg-success/10 text-success" : "bg-canvas text-body"}`} aria-hidden>{a.direction === "in" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span>
                <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{TYPE_LABEL[a.type] ?? a.type.replaceAll("_", " ")}</p><p className="text-[12px] text-body">{new Date(a.at).toLocaleString()}{a.orderId && <> · <Link to={`/${routeBase(role)}/orders/${a.orderId}`} className="text-primary hover:underline">order</Link></>}</p></div>
                <p className={`text-[13.5px] font-medium ${a.direction === "in" ? "text-success" : ""}`}>{a.direction === "in" ? "+" : "−"}{money(toMajor(a.amountMinor), a.currency)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Payout accounts" className="space-y-2">
        <div className="flex items-center justify-between"><h2>Payout accounts</h2>{!adding && <Button variant="secondary" onClick={() => setAdding(true)}>Add account</Button>}</div>
        {adding && <AddAccountForm onDone={() => setAdding(false)} />}
        {accs.length === 0 && !adding && <p className="text-[13px] text-body">Add a bank or mobile-money account in your own name to withdraw to.</p>}
        <ul className="space-y-2">
          {accs.map((a) => (
            <li key={a.id}><Card className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="text-[13.5px] font-medium">{a.bankName} {a.masked}{a.isDefault && <span className="ml-2 text-[12px] font-normal text-body">default</span>}</p><p className="text-[12px] text-body">{a.accountHolderName} · {a.currency}</p></div>
              <div className="flex items-center gap-2">
                <StatusBadge tone={VERIFY_TONE[a.verificationStatus] ?? "neutral"}>{a.verificationStatus === "unverified" ? "awaiting verification" : a.verificationStatus}</StatusBadge>
                {!isProductionMode && a.verificationStatus !== "verified" && <Button variant="ghost" onClick={() => verify.mutate(a.id)}>Demo: verify</Button>}
              </div>
            </Card></li>
          ))}
        </ul>
        {accs.some((a) => a.verificationStatus !== "verified") && <p className="text-[12px] text-body">TES operations verify payout accounts — you can't verify your own.{!isProductionMode && " “Demo: verify” stands in for that step in demo mode only."}</p>}
      </section>

      {accs.length > 0 && <WithdrawForm accounts={accs} availableMinor={b.availableMinor} />}
    </div>
  );
}
