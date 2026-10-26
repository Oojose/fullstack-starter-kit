import { useQuery } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { Card } from "@/components/ui/Card";
import { moneyRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { label } from "./ui";

const METHOD_COPY: Record<string, string> = { bank_transfer: "Bank transfer", virtual_account: "Your personal account number", card: "Card (secure provider page)", mobile_money: "Mobile money", crypto: "Crypto" };

/** Money in motion and how to add funds. Only methods that are switched on for the country are listed; if none are, the screen says so rather than showing a dead button. */
export function WalletExtras({ balances, currency }: { balances: { available: number; reserved: number; pending: number }; currency: string }) {
  const { role } = useRole(); const base = routeBase(role!);
  const summary = useQuery({ queryKey: ["wallet-summary", currency, balances.available, balances.reserved, balances.pending], queryFn: () => moneyRepository.walletSummary(balances, currency) });
  const methods = useQuery({ queryKey: ["payment-methods"], queryFn: () => moneyRepository.paymentMethods("NG") });
  const s = summary.data;
  return (
    <div className="space-y-4">
      {s && (s.pending_deposits.length > 0 || s.pending_withdrawals.length > 0 || s.under_dispute.length > 0) && (
        <Card className="space-y-2">
          <h2 className="text-[15px]">Money in motion</h2>
          {s.pending_deposits.map((d) => <p key={d.id} className="text-[13px] text-body">Deposit {money(d.amount_minor / 100, d.currency)} · {label(d.status)} (under review; it will appear once cleared)</p>)}
          {s.pending_withdrawals.map((w) => <p key={w.id} className="text-[13px] text-body">Withdrawal {money(w.amount_minor / 100, w.currency)} · {label(w.status)}</p>)}
          {s.under_dispute.map((u) => <p key={u.dispute_id} className="text-[13px] text-body">Under dispute {money(u.amount_minor / 100, u.currency)} · <Link className="text-primary hover:underline" to={`/${base}/disputes/${u.dispute_id}`}>{u.ref}</Link></p>)}
        </Card>
      )}
      {s && !s.withdraw.allowed && <p role="note" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">To withdraw, complete verification{s.withdraw.missing.length ? ` (${s.withdraw.missing.map(label).join(", ").toLowerCase()})` : ""}. <Link to={`/${base}/verification`} className="font-medium text-primary hover:underline">Open verification</Link></p>}
      <Card className="space-y-2">
        <h2 className="text-[15px]">Add funds</h2>
        {!methods.data?.length ? <p className="text-[13px] text-body">Adding funds isn't switched on for your country yet. We'll tell you when it is. Nothing is charged until then.</p> : <ul className="space-y-1 text-[13.5px]">{methods.data.map((m) => <li key={m.method}>{METHOD_COPY[m.method] ?? label(m.method)} <span className="text-body">· {m.currency}</span></li>)}</ul>}
        {s?.virtual_accounts.map((a) => <p key={a.account_number} className="text-[13px]">Your {a.currency} account: <span className="font-medium tabular-nums">{a.account_number}</span> · {a.bank_name} · {a.account_name}</p>)}
        <p className="text-[12px] text-body">Card payments happen on the payment provider's own page. TES never sees your card number.</p>
      </Card>
    </div>
  );
}
