import { Tabs } from "@/components/ui/Tabs";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { PaymentsHomePage } from "@/features/payments/pages";
import { WalletExtras } from "@/features/trust/WalletExtras";
import { ReceiptsPanel } from "@/features/wallet/ReceiptsPanel";
import { VirtualAccountCard } from "@/features/wallet/VirtualAccountCard";
import { WithdrawalLevelCard } from "@/features/wallet/WithdrawalLevelCard";
import { useEffect, useState } from "react";
import { Link } from "@/lib/router-compat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Landmark } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { walletRepository, mfaRepository } from "@/lib/repositories";
import { CodeForm } from "@/features/security/CodeForm";
import { useRole } from "@/app/RoleContext";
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
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolvedName, setResolvedName] = useState("");
  const banks = useQuery({ queryKey: ["payout-banks"], queryFn: () => walletRepository.listBanks(), staleTime: 3_600_000 });
  const resolve = useMutation({
    mutationFn: () => walletRepository.verifyAndSavePayoutAccount({ bankCode, accountNumber }),
    onSuccess: (result) => {
      setResolvedName(result.accountHolderName);
      qc.invalidateQueries({ queryKey: ["payout-accounts"] });
      pushToast("success", "Bank account name confirmed and payout account saved. A 24-hour safety period applies before withdrawals.");
      onDone();
    },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const cls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";
  const selectedBank = (banks.data ?? []).find((b) => b.code === bankCode);
  const validAccount = /^\d{10}$/.test(accountNumber);
  return (
    <Card className="space-y-3">
      <h2>Add a payout account</h2>
      <p className="text-[12.5px] text-body">Choose a Nigerian bank and enter your 10-digit account number. TES uses Paystack's free account-name lookup; the name returned by your bank is checked against your TES profile and saved as read-only.</p>
      {banks.isLoading && <p className="text-[12px] text-body">Loading Nigerian banks…</p>}
      {banks.isError && <p role="alert" className="text-[12px] text-warning">The bank list is unavailable. Try again shortly.</p>}
      {!banks.isLoading && (banks.data ?? []).length === 0 && <p role="alert" className="text-[12px] text-warning">Bank lookup is not configured yet. TES needs the Paystack secret key in Supabase before this free lookup can be used. No account has been saved.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="bank" className="mb-1 block text-[12.5px] font-medium">Nigerian bank</label>
          <select id="bank" className={cls} value={bankCode} onChange={(e) => { setBankCode(e.target.value); setResolvedName(""); }} disabled={(banks.data ?? []).length === 0}>
            <option value="">Choose your bank…</option>{(banks.data ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
          </select>
        </div>
        <div><label htmlFor="acct" className="mb-1 block text-[12.5px] font-medium">Account number</label>
          <input id="acct" inputMode="numeric" autoComplete="off" maxLength={10} className={cls} value={accountNumber} onChange={(e) => { setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10)); setResolvedName(""); }} />
        </div>
      </div>
      {resolvedName && <div className="rounded-control bg-canvas p-3"><p className="text-[11.5px] text-body">Bank-confirmed account name</p><p className="text-[14px] font-semibold text-ink">{resolvedName}</p></div>}
      <div className="flex gap-2">
        <Button loading={resolve.isPending} disabled={!bankCode || !validAccount || resolve.isPending} onClick={() => resolve.mutate()}>Verify name and save</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      <p className="text-[11.5px] text-body">Only an account whose bank-returned name matches your TES profile can be saved for withdrawals. A bank-account change requires fresh verification and starts a new safety period.</p>
    </Card>
  );
}

const TERMINAL = new Set(["completed", "failed", "reversed", "rejected"]);

/** Live status of one payout. Polls the server (which asks the payment provider) until the bank has confirmed or refused. Never claims "paid" on its own. */
function WithdrawalProgress({ id, amountLabel, destination, initial, onDone }: { id: string; amountLabel: string; destination: string; initial: string; onDone: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["withdrawal-status", id],
    queryFn: () => walletRepository.refreshWithdrawal(id),
    initialData: initial === "completed" ? { status: "completed" as const, reason: null } : undefined,
    refetchInterval: (query) => (query.state.data && TERMINAL.has(query.state.data.status) ? false : 3000),
    refetchIntervalInBackground: false,
    retry: 2,
  });
  const status = q.data?.status ?? "processing";
  const done = TERMINAL.has(status);
  const steps = [
    { label: "Request received", state: "done" },
    { label: "Sent to your bank", state: status === "requested" ? "active" : "done" },
    { label: status === "failed" || status === "reversed" || status === "rejected" ? "Returned to your wallet" : "Paid out", state: done ? "done" : "todo" },
  ];
  useEffect(() => { if (done) qc.invalidateQueries({ queryKey: ["wallet"] }); }, [done, qc]);
  return (
    <div role="status" aria-live="polite" className="space-y-3 rounded-card border border-border bg-canvas p-4">
      <p className="text-[14px] font-semibold text-ink">
        {status === "completed" ? `${amountLabel} paid out to ${destination}` : done ? "This withdrawal didn't go through" : `Sending ${amountLabel} to ${destination}`}
      </p>
      <ol className="space-y-1.5 text-[13px]">
        {steps.map((st) => (
          <li key={st.label} className={st.state === "todo" ? "text-body" : st.state === "active" ? "font-medium text-primary" : "text-ink"}>
            <span aria-hidden className="mr-2 inline-block w-4">{st.state === "done" ? "✓" : st.state === "active" ? "•" : "○"}</span>{st.label}
          </li>
        ))}
      </ol>
      <p className="text-[12.5px] text-body">
        {status === "completed" ? "Confirmed by the payment provider."
          : done ? (q.data?.reason ?? "The bank couldn't complete the transfer.") + " Your money is back in your available balance."
          : "Most transfers reach the bank within seconds. This updates the moment your bank confirms; you can leave this page — your balance and history will show the result."}
      </p>
      {done && <Button variant="secondary" onClick={onDone}>Done</Button>}
    </div>
  );
}

function WithdrawForm({ accounts, availableMinor }: { accounts: { id: string; bankName: string; masked: string; verificationStatus: string; isDefault: boolean }[]; availableMinor: number }) {
  const [amount, setAmount] = useState("");
  const [profileId, setProfileId] = useState(accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? "");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState(false);   // the server asked for the authenticator code first
  const [review, setReview] = useState(false);
  const [tracking, setTracking] = useState<{ id: string; status: string; amountLabel: string; destination: string } | null>(null);
  const qc = useQueryClient();
  const minor = Math.round(Number(amount) * 100);
  const acct = accounts.find((a) => a.id === profileId);
  const destination = acct ? `${acct.bankName} ${acct.masked}` : "your bank";
  const overBalance = minor > availableMinor;
  const submit = useMutation({
    mutationFn: () => walletRepository.requestWithdrawal({ amountMinor: minor, currency: CURRENCY, payoutProfileId: profileId }),
    onSuccess: (r) => {
      setReview(false);
      if (r.ok) {
        setRefusal(null); const label = money(toMajor(minor), CURRENCY); setAmount(""); qc.invalidateQueries({ queryKey: ["wallet"] });
        if (r.id) setTracking({ id: r.id, status: r.status ?? "processing", amountLabel: label, destination }); else pushToast("success", "Withdrawal requested.");
      } else { setStepUp(r.code === "mfa_verify_required"); setRefusal(r.message); }
    },
    onError: (e: Error) => { setReview(false); setRefusal(e.message); },
  });
  if (tracking) return <Card className="space-y-3"><h2>Withdraw</h2><WithdrawalProgress id={tracking.id} amountLabel={tracking.amountLabel} destination={tracking.destination} initial={tracking.status} onDone={() => setTracking(null)} /></Card>;
  return (
    <Card className="space-y-3">
      <h2>Withdraw</h2>
      <p className="text-[12.5px] text-body">You can withdraw available funds only — money held in escrow, reserved, disputed or pending is excluded. Your payout account must always be verified. Identity verification is required before your total withdrawals exceed ₦50,000 in any rolling 24 hours. Attempts to split withdrawals to avoid this check can trigger an immediate withdrawal hold and compliance review.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="wd-amount" className="mb-1 block text-[12.5px] font-medium">Amount ({CURRENCY})</label>
          <input id="wd-amount" type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => { setAmount(e.target.value); setRefusal(null); setReview(false); }} aria-invalid={overBalance} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]" />
          <button type="button" className="mt-1 text-[12px] font-medium text-primary hover:underline" onClick={() => { setAmount(String(toMajor(availableMinor))); setReview(false); }}>Use all available ({money(toMajor(availableMinor), CURRENCY)})</button>
          {overBalance && <p role="alert" className="mt-1 text-[12px] text-warning">That's more than your available balance.</p>}
        </div>
        <div>
          <label htmlFor="wd-acct" className="mb-1 block text-[12.5px] font-medium">To</label>
          <select id="wd-acct" value={profileId} onChange={(e) => { setProfileId(e.target.value); setReview(false); }} className="min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]">
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.bankName} {a.masked}{a.verificationStatus !== "verified" ? ` (${a.verificationStatus})` : ""}</option>)}
          </select>
        </div>
      </div>
      {refusal && <p role="alert" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]"><b>Not requested.</b> {refusal} No money has moved.</p>}
      {stepUp && (
        <CodeForm submitLabel="Verify and send" onSubmit={async (code) => {
          try { const s = await mfaRepository.status(); await mfaRepository.verify(s.factorId!, code); } catch (e) { return (e as Error).message; }
          setStepUp(false); setRefusal(null); submit.mutate(); return null;
        }} />
      )}
      {review ? (
        <div className="space-y-2 rounded-card border border-border bg-canvas p-3">
          <p className="text-[13.5px] text-ink">Send <b>{money(toMajor(minor), CURRENCY)}</b> to <b>{destination}</b>?</p>
          <p className="text-[12.5px] text-body">The money leaves your wallet now and goes straight to your bank. Most transfers arrive within seconds; if the bank can't complete it, the money comes back to your wallet automatically.</p>
          <div className="flex gap-2"><Button loading={submit.isPending} onClick={() => submit.mutate()}>Confirm and send</Button><Button variant="ghost" disabled={submit.isPending} onClick={() => setReview(false)}>Back</Button></div>
        </div>
      ) : (
        <Button disabled={!(minor > 0) || !profileId || overBalance} onClick={() => setReview(true)}>Review withdrawal</Button>
      )}
    </Card>
  );
}

/** One wallet screen for every role: whatever settles to you lands here, derived from the ledger — never a typed-in number. */
function WalletBody() {
  const { role } = useRole();
  const [adding, setAdding] = useState(false);
  const wallet = useQuery({ queryKey: ["wallet", CURRENCY], queryFn: () => walletRepository.get(CURRENCY), refetchInterval: 15000});
  const accounts = useQuery({ queryKey: ["payout-accounts"], queryFn: () => walletRepository.listPayoutAccounts() });

  if (wallet.isLoading || accounts.isLoading) return <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>;
  if (wallet.isError || accounts.isError) return <ErrorState message="Your wallet couldn't load." onRetry={() => { wallet.refetch(); accounts.refetch(); }} />;
  if (!role) return null;
  const b = wallet.data!.balances; const act = wallet.data!.activity; const accs = accounts.data!;

  return (
    <div className="space-y-5">
      <WalletExtras balances={{ available: b.availableMinor, reserved: b.reservedMinor, pending: b.pendingMinor }} currency={CURRENCY} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Card className="sm:col-span-2"><p className="text-meta uppercase text-body">Available</p><p className="text-[28px] font-semibold">{money(toMajor(b.availableMinor), CURRENCY)}</p><p className="text-[12px] text-body">Ready to withdraw</p></Card>
        <Card><p className="text-meta uppercase text-body">Reserved</p><p className="text-[20px] font-semibold">{money(toMajor(b.reservedMinor), CURRENCY)}</p></Card>
        <Card><p className="text-meta uppercase text-body">Withdrawn</p><p className="text-[20px] font-semibold">{money(toMajor(b.withdrawnMinor), CURRENCY)}</p></Card>
      </div>
      <p className="text-[12.5px] text-body">Money still in escrow on open orders isn't yours yet — it lands here when an order settles. See <Link to={role === "sourcer" ? "/sourcer/sourcing" : `/${routeBase(role)}/orders`} className="text-primary hover:underline">{role === "sourcer" ? "your requests" : "your orders"}</Link> for what's in progress.</p>

      <VirtualAccountCard />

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
              </div>
            </Card></li>
          ))}
        </ul>
        {accs.some((a) => a.verificationStatus !== "verified") && <p className="text-[12px] text-body">TES operations verify payout accounts — you can't verify your own.</p>}
      </section>

      {accs.length > 0 && <WithdrawalLevelCard />}
      {accs.length > 0 && <WithdrawForm accounts={accs} availableMinor={b.availableMinor} />}
    </div>
  );
}

/** Money in one place: the wallet (balance, deposits, payouts) and the payment history for orders. (Was two menu items, Wallet and Payments.) */
export function WalletPage() {
  const { role } = useRole();
  if (!role) return null;
  const tabs = [{ id: "balance", label: "Balance & payouts", panel: <WalletBody /> }];
  if (role !== "sourcer") tabs.push({ id: "payments", label: "Order payments", panel: <PaymentsHomePage embedded /> });
  tabs.push({ id: "receipts", label: "Receipts", panel: <ReceiptsPanel /> });
  return (
    <div className="w-full max-w-4xl space-y-5">
      <ScreenHeader eyebrow="MONEY & PAYOUTS" title="Wallet" description="See what is available, understand what is pending and manage verified payout accounts. Money movement always follows the order and verification rules." />
      {tabs.length > 1 ? <Tabs label="Wallet" tabs={tabs} /> : tabs[0]!.panel}
    </div>
  );
}
