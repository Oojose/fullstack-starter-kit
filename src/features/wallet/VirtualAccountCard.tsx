import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { walletRepository } from "@/lib/repositories";

const CURRENCY = "NGN";

/**
 * Shows an existing active dedicated account, or the honest deferred state.
 * New virtual-account provisioning is paused until a supported provider onboarding path is available.
 * Do not request identity details or initiate paid verification while the supported
 * verification route is unavailable. Historical deposit records remain available for reconciliation.
 */
export function VirtualAccountCard() {
  const acct = useQuery({
    queryKey: ["virtual-account", CURRENCY],
    queryFn: () => walletRepository.getVirtualAccount(CURRENCY),
  });

  if (acct.isLoading) return <Skeleton className="h-32 w-full" />;
  if (acct.isError) return <Card><p role="alert" className="text-[13px] text-warning">We couldn't load your account number. Try again shortly.</p></Card>;
  const a = acct.data!;

  if (a.status === "active") return (
    <Card className="space-y-2">
      <h2 className="text-[15px]">Bank-transfer deposits unavailable</h2>
      <p className="text-[13px] text-body">Transfers to previously issued TES account numbers are no longer accepted. Do not send funds to an old account number. If you have already sent a transfer, contact support with your receipt.</p>
    </Card>
  );

  if (a.status === "requested") return (
    <Card className="space-y-1">
      <h2 className="text-[15px]">Account number setup paused</h2>
      <p role="status" className="text-[13px] text-body">Account setup is paused. We will not request identity details until the verification process is available. This request will not be retried automatically; contact support if you already submitted details.</p>
    </Card>
  );

  return (
    <Card className="space-y-2">
      <h2 className="text-[15px]">Bank-transfer deposits</h2>
      <p className="text-[13px] text-body">Bank-transfer deposits are currently unavailable. Do not send funds to a previously issued TES account number. We will update this page when a supported deposit method becomes available.</p>
      <p className="text-[12px] text-body">Historical account records remain available for reconciliation and support. New deposits are unavailable.</p>
    </Card>
  );
}
