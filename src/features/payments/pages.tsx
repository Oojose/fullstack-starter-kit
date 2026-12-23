import { useQuery } from "@tanstack/react-query";
import { Landmark, CreditCard, Smartphone, Link2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { paymentsRepository, walletRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import type { PaymentRail } from "@/types/domain";
import { ReceiptsPanel } from "@/features/wallet/ReceiptsPanel";

const RAIL_ICON: Record<PaymentRail, typeof Landmark> = { bank_transfer: Landmark, card: CreditCard, mobile_money: Smartphone, escrow_ton: Link2 };
const RAIL_LABEL: Record<PaymentRail, string> = { bank_transfer: "Bank transfer", card: "Card", mobile_money: "Mobile money", escrow_ton: "Crypto escrow (TON)" };
const PAYEE_LABEL: Record<string, string> = {
  seller: "Seller payment",
  deal_agent: "Deal-agent commission",
  delivery_agent: "Transporter fee",
  platform: "TES platform fee",
};

function LegacyBalanceSummary() {
  const balance = useQuery({ queryKey: ["legacy-balance-summary", "NGN"], queryFn: () => walletRepository.get("NGN"), staleTime: 30_000 });
  if (balance.isPending) return <Card><p className="text-[13px] text-body">Loading historical balance records…</p></Card>;
  if (balance.isError) return <ErrorState message="Historical balance records could not be loaded. No balance has been changed." onRetry={() => balance.refetch()} />;
  const b = balance.data.balances;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="text-[15px] font-medium">Historical account balances</h2>
        <p className="text-[12px] text-body">Read-only records from the previous ledger. These figures are not a new stored-value wallet and cannot be topped up or spent from this page.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div><p className="text-[11px] text-body">Available</p><p className="font-semibold">{money(b.availableMinor / 100, "NGN")}</p></div>
        <div><p className="text-[11px] text-body">Reserved</p><p className="font-semibold">{money(b.reservedMinor / 100, "NGN")}</p></div>
        <div><p className="text-[11px] text-body">Pending</p><p className="font-semibold">{money(b.pendingMinor / 100, "NGN")}</p></div>
        <div><p className="text-[11px] text-body">Withdrawn</p><p className="font-semibold">{money(b.withdrawnMinor / 100, "NGN")}</p></div>
      </div>
    </Card>
  );
}

export function PaymentsHomePage({ embedded = false }: { embedded?: boolean } = {}) {
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["payments"], queryFn: () => paymentsRepository.listForUser() });
  const rows = data ?? [];
  const currency = rows[0]?.currency ?? "NGN";
  const sameCcy = rows.filter((p) => p.currency === currency);
  const otherCurrencies = rows.length > sameCcy.length;
  const pendingTotal = sameCcy.filter((p) => p.status === "pending" || p.status === "processing" || p.status === "funding_review").reduce((t, p) => t + p.amount, 0);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const completedThisMonth = sameCcy.filter((p) => p.status === "settled" && new Date(p.settledAt ?? p.createdAt) >= monthStart).reduce((t, p) => t + p.amount, 0);

  return (
    <div className="space-y-4">
      {!embedded && <ScreenHeader eyebrow="PAYMENTS" title="Payments" description="Follow provider-confirmed transactions, funding progress and receipts in one place." />}
      {!isLoading && !isError && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <Card><p className="text-meta uppercase text-body">Pending payments</p><p className="text-[26px] font-semibold">{money(pendingTotal, currency)}</p><p className="text-[12px] text-body">Awaiting an update from the payment provider</p></Card>
        <Card><p className="text-meta uppercase text-body">Completed this month</p><p className="text-[26px] font-semibold">{money(completedThisMonth, currency)}</p></Card>
        <Card><p className="text-meta uppercase text-body">Transactions</p><p className="text-[26px] font-semibold">{rows.length}</p></Card>
      </div>}
      {otherCurrencies && <p className="text-[12.5px] text-body">Totals above are in {currency}; you also have payments in another currency, listed below.</p>}
      <LegacyBalanceSummary />

      <div>
        <h2 className="mb-2">Payment methods</h2>
        <Card className="space-y-1">
          <p className="text-[13.5px] font-medium">Available at checkout</p>
          <p className="text-[12.5px] text-body">Payment options are shown by the provider for each order. Live payments are not enabled; current checkout is for testing only and does not collect real money.</p>
        </Card>
      </div>

      <div>
        <h2 className="mb-2">Recent transactions</h2>
        {isLoading ? <p className="text-[13px] text-body">Loading…</p> : isError ? <ErrorState message="Payment history could not be loaded. Your records have not been changed." onRetry={() => refetch()} /> : rows.length === 0 ? (
          <EmptyState icon={CreditCard} title="No transactions yet" description="Transactions for funded orders appear here. Itemised receipts are listed below." />
        ) : (
          <div className="space-y-2">
            {rows.map((p) => (
              <Card key={p.id} className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {(() => { const Icon = RAIL_ICON[p.rail]; return <Icon className="h-4 w-4 text-body" />; })()}
                  <div><p className="text-[13.5px] font-medium">{p.payeeRole ? PAYEE_LABEL[p.payeeRole] : RAIL_LABEL[p.rail]}</p><p className="text-[12px] text-body">{RAIL_LABEL[p.rail]} · {p.orderId}</p></div>
                </div>
                <div className="text-right">
                  <p className="text-[13.5px] font-medium">{money(p.amount, p.currency)}</p>
                  <StatusBadge tone={p.status === "funding_review" ? "warning" : p.status === "settled" ? "success" : p.status === "refunded" ? "info" : p.status === "failed" ? "danger" : "pending"}>{p.status === "funding_review" ? "Needs review" : p.providerStatus === "funded" ? "Held in EscrowPay" : p.status}</StatusBadge>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
      <ReceiptsPanel />
    </div>
  );
}
