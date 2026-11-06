import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { transportersRepository } from "@/lib/repositories";
import { walletRepository } from "@/lib/repositories/wallet";
import { pushToast } from "@/lib/toast-store";
import { payoutStatusText, validAccountNumber } from "./helpers";

const inputCls = "w-full rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]";

/**
 * Shown to the buyer and the seller when the transporter isn't on the app. Either can type the transporter's bank and account number: the bank confirms
 * the holder's name (it must match the name the transporter was added under), and from then on they're paid automatically once the buyer confirms receipt.
 */
export function TransporterPayoutPanel({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ["order-payout", orderId], queryFn: () => transportersRepository.payoutInfo(orderId), refetchInterval: 20_000 });
  const banks = useQuery({ queryKey: ["payout-banks"], queryFn: () => walletRepository.listBanks(), staleTime: 3_600_000, enabled: !!info.data?.canEnterPayout });
  const [bank, setBank] = useState(""); const [acct, setAcct] = useState(""); const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: () => transportersRepository.setPayout(orderId, bank, acct.replace(/[\s-]/g, "")),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["order-payout", orderId] }); qc.invalidateQueries({ queryKey: ["my-transporters"] }); setEditing(false); setAcct(""); pushToast("success", `Saved: ${r.holder} · ${r.bankName} ••••${r.accountLast4}. They'll be paid automatically.`); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const d = info.data;
  if (!d?.hasTransporter || !d.managed) return null;          // transporters on the app are paid into their own wallet
  const showForm = d.canEnterPayout && (!d.hasPayout || editing);
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div><h2>Paying {d.name}</h2><p className="text-[12.5px] text-body">{d.canEnterPayout ? "They aren't on TES yet, so you can add their bank account and they'll be paid automatically." : "They're on TES and manage their own payout account."}</p></div>
        {d.canEnterPayout && d.hasPayout && !editing && <Button variant="ghost" onClick={() => setEditing(true)}>Change</Button>}
      </div>
      {d.hasPayout && !editing && <p className="flex items-center gap-2 text-[13.5px]"><Landmark className="h-4 w-4 text-body" aria-hidden /><b>{d.bankName}</b> ••••{d.accountLast4}</p>}
      <p role="status" className="text-[13px] text-body">{payoutStatusText({ orderStatus: d.orderStatus, hasPayout: d.hasPayout, payoutStatus: d.payoutStatus, payoutNote: d.payoutNote })}</p>
      {showForm && (
        <div className="space-y-3 border-t border-border pt-3">
          <div><label htmlFor="tp-bank" className="mb-1 block text-[13px] font-medium">Their bank</label>
            <select id="tp-bank" className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)}>
              <option value="">Choose a bank…</option>{(banks.data ?? []).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
            {banks.isError && <p role="alert" className="mt-1 text-[12px] text-danger">Couldn't load the bank list. Try again shortly.</p>}</div>
          <div><label htmlFor="tp-acct" className="mb-1 block text-[13px] font-medium">Account number</label>
            <input id="tp-acct" inputMode="numeric" autoComplete="off" maxLength={13} className={inputCls} value={acct} onChange={(e) => setAcct(e.target.value)} placeholder="10 digits" aria-invalid={acct !== "" && !validAccountNumber(acct)} />
            <p className="mt-1 text-[12px] text-body">The bank checks the account is in {d.name}'s name before we save it. Ask them for the number; don't use your own.</p></div>
          <div className="flex gap-2">
            <Button loading={save.isPending} disabled={!bank || !validAccountNumber(acct)} onClick={() => save.mutate()}>Check and save</Button>
            {editing && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </div>
      )}
    </Card>
  );
}
