import { useQuery } from "@tanstack/react-query";
import { Link } from "@/lib/router-compat";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { ReceiptsPanel } from "@/features/wallet/ReceiptsPanel";
import { walletRepository } from "@/lib/repositories";
import { useRole } from "@/app/RoleContext";
import { money } from "@/lib/format";
import { routeBase } from "@/app/nav";

export function WalletPage() {
  const { role } = useRole();
  const history = useQuery({ queryKey: ["wallet", "legacy-read-only", "NGN"], queryFn: () => walletRepository.get("NGN") });
  if (!role) return null;

  return (
    <div className="w-full max-w-4xl space-y-5">
      <ScreenHeader eyebrow="ACCOUNT HISTORY" title="Stored-value wallet retired" description="TES order payments are moving to provider-held EscrowPay transactions. This page is now a read-only archive." />
      <Card className="space-y-2">
        <h2 className="font-semibold">No new wallet activity</h2>
        <p className="text-[13px] text-body">Paystack top-ups, dedicated virtual accounts, wallet deposits and withdrawals are disabled. Do not send money to an old virtual account or attempt an off-platform payment.</p>
        <p className="text-[13px] text-body">Historical balance and ledger records are retained for reconciliation, audit and any required customer account resolution. They are not a new stored-value service and cannot be used to fund an order.</p>
        <p className="text-[12px] text-body">Any future payout feature remains subject to identity verification before total withdrawals exceed ₦50,000 in any rolling 24 hours, and controls that flag attempts to split withdrawals to avoid this check. Withdrawals are currently disabled.</p>
        <p className="text-[12px] text-body">For new marketplace orders, use the EscrowPay sandbox checkout shown on the order page. Sandbox transactions do not move real money.</p>
      </Card>
      {history.isLoading ? <Skeleton className="h-24" /> : history.isError ? (
        <ErrorState message="Historical account information could not be loaded." onRetry={() => history.refetch()} />
      ) : (
        <Card className="space-y-2">
          <h2 className="font-semibold">Legacy NGN balance snapshot (read-only)</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><p className="text-[11px] uppercase text-body">Available</p><p className="text-lg font-semibold">{money(history.data!.balances.availableMinor / 100, "NGN")}</p></div>
            <div><p className="text-[11px] uppercase text-body">Reserved</p><p className="text-lg font-semibold">{money(history.data!.balances.reservedMinor / 100, "NGN")}</p></div>
            <div><p className="text-[11px] uppercase text-body">Withdrawn</p><p className="text-lg font-semibold">{money(history.data!.balances.withdrawnMinor / 100, "NGN")}</p></div>
          </div>
          <p className="text-[12px] text-body">This is an historical ledger view only. No top-up, transfer or withdrawal control is available.</p>
          <p className="text-[12px] text-body">View your current order activity in <Link to={`/${routeBase(role)}/orders`} className="text-primary hover:underline">Orders</Link>.</p>
        </Card>
      )}
      <ReceiptsPanel />
    </div>
  );
}
