import { useQuery } from "@tanstack/react-query";
import { Wallet, Landmark, CreditCard, Smartphone, Link2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { paymentsRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { isCryptoEnabled } from "@/lib/payment-prefs";
import { FEATURES } from "@/lib/feature-flags";
import type { PaymentRail } from "@/types/domain";

const RAIL_ICON: Record<PaymentRail, typeof Landmark> = { bank_transfer: Landmark, card: CreditCard, mobile_money: Smartphone, escrow_ton: Link2 };
const RAIL_LABEL: Record<PaymentRail, string> = { bank_transfer: "Bank transfer", card: "Card", mobile_money: "Mobile money", escrow_ton: "Crypto escrow (TON)" };

export function PaymentsHomePage({ embedded = false }: { embedded?: boolean } = {}) {
  const cryptoOn = isCryptoEnabled();
  const { data, isLoading } = useQuery({ queryKey: ["payments"], queryFn: () => paymentsRepository.listForUser() });
  // Everything on this page is derived from real payment rows — no wallet exists yet, so no "balance".
  const rows = data ?? [];
  const currency = rows[0]?.currency ?? "NGN";
  const sameCcy = rows.filter((p) => p.currency === currency);
  const otherCurrencies = rows.length > sameCcy.length;
  const pendingTotal = sameCcy.filter((p) => p.status === "pending" || p.status === "processing").reduce((t, p) => t + p.amount, 0);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const completedThisMonth = sameCcy.filter((p) => p.status === "settled" && new Date(p.createdAt) >= monthStart).reduce((t, p) => t + p.amount, 0);

  return (
    <div className="space-y-4">
      {!embedded && <h1>Payments</h1>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><p className="text-meta uppercase text-body">Pending payments</p><p className="text-[26px] font-semibold">{money(pendingTotal, currency)}</p><p className="text-[12px] text-body">Awaiting an update from the payment provider</p></Card>
        <Card><p className="text-meta uppercase text-body">Completed this month</p><p className="text-[26px] font-semibold">{money(completedThisMonth, currency)}</p></Card>
        <Card><p className="text-meta uppercase text-body">Transactions</p><p className="text-[26px] font-semibold">{(data ?? []).length}</p></Card>
      </div>
      {otherCurrencies && <p className="text-[12.5px] text-body">Totals above are in {currency}; you also have payments in another currency, listed below.</p>}

      <div>
        <h2 className="mb-2">Payment methods</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["bank_transfer", "card", "mobile_money"] as PaymentRail[]).map((r) => {
            const Icon = RAIL_ICON[r];
            return <Card key={r} className="flex items-center gap-3"><Icon className="h-4 w-4 text-primary" /><span className="text-[13.5px]">{RAIL_LABEL[r]}</span></Card>;
          })}
          {cryptoOn && (
            <Card className="flex items-center gap-3 border-primary/20 bg-primary-subtle">
              <Link2 className="h-4 w-4 text-primary" /><span className="text-[13.5px]">{RAIL_LABEL.escrow_ton}</span><StatusBadge tone="info">Optional</StatusBadge>
            </Card>
          )}
        </div>
        {!cryptoOn && FEATURES.ton && <p className="mt-2 text-[12.5px] text-body">Crypto escrow can be enabled in Settings → Payments.</p>}
      </div>

      <div>
        <h2 className="mb-2">Recent transactions</h2>
        {isLoading ? <p className="text-[13px] text-body">Loading…</p> : rows.length === 0 ? (
          <EmptyState icon={Wallet} title="No transactions yet" description="Transactions and receipts for funded orders will appear here." />
        ) : (
          <div className="space-y-2">
            {(data ?? []).map((p) => (
              <Card key={p.id} className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {(() => { const Icon = RAIL_ICON[p.rail]; return <Icon className="h-4 w-4 text-body" />; })()}
                  <div><p className="text-[13.5px] font-medium">{RAIL_LABEL[p.rail]}</p><p className="text-[12px] text-body">{p.orderId}</p></div>
                </div>
                <div className="text-right">
                  <p className="text-[13.5px] font-medium">{money(p.amount, p.currency)}</p>
                  <StatusBadge tone={p.status === "settled" ? "success" : p.status === "refunded" ? "info" : p.status === "failed" ? "danger" : "pending"}>{p.status}</StatusBadge>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
