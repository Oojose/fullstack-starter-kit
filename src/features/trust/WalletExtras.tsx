import { useQuery } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { Card } from "@/components/ui/Card";
import { moneyRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { label } from "./ui";

/** Money in motion. Deposits are NGN bank transfer only: no card, mobile-money or crypto option is shown to customers. The account itself is in VirtualAccountCard. */
export function WalletExtras({ balances, currency }: { balances: { available: number; reserved: number; pending: number }; currency: string }) {
  const { role } = useRole(); const base = routeBase(role!);
  const summary = useQuery({ queryKey: ["wallet-summary", currency, balances.available, balances.reserved, balances.pending], queryFn: () => moneyRepository.walletSummary(balances, currency) });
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
    </div>
  );
}
