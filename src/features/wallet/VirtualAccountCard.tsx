import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { walletRepository } from "@/lib/repositories";

const CURRENCY = "NGN";

/**
 * Shows an existing active dedicated account, or the honest deferred state.
 * New DVA provisioning is paused until Paystack confirms a compliant no-cost onboarding path.
 * TES must not collect BVN/NIN or send them to a provider while the paid/regulated verification
 * route is deferred. Existing active accounts remain visible and deposit webhooks are unchanged.
 */
export function VirtualAccountCard() {
  const acct = useQuery({
    queryKey: ["virtual-account", CURRENCY],
    queryFn: () => walletRepository.getVirtualAccount(CURRENCY),
    refetchInterval: (q) => (q.state.data?.status === "requested" ? 8000 : false),
  });

  if (acct.isLoading) return <Skeleton className="h-32 w-full" />;
  if (acct.isError) return <Card><p role="alert" className="text-[13px] text-warning">We couldn't load your account number. Try again shortly.</p></Card>;
  const a = acct.data!;

  if (a.status === "active") return (
    <Card className="space-y-2">
      <h2 className="text-[15px]">Add money by bank transfer</h2>
      <p className="text-[13px] text-body">Transfer naira from a Nigerian bank app to your personal TES account number. Your wallet is credited only after the provider confirms the transfer.</p>
      <dl className="grid gap-1 text-[13.5px] sm:grid-cols-[8rem_1fr]">
        <dt className="text-body">Account number</dt><dd className="font-semibold tabular-nums">{a.accountNumber}</dd>
        <dt className="text-body">Bank</dt><dd>{a.bankName}</dd>
        <dt className="text-body">Account name</dt><dd>{a.accountName}</dd>
      </dl>
      <p className="text-[12px] text-body">Only send naira (NGN). A transfer under review remains in “Money in motion” until it clears.</p>
    </Card>
  );

  if (a.status === "requested") return (
    <Card className="space-y-1">
      <h2 className="text-[15px]">Account number setup paused</h2>
      <p role="status" className="text-[13px] text-body">TES is not collecting BVN/NIN or initiating paid identity checks at this stage. Your existing request will not be retried automatically; contact support if you already submitted details.</p>
    </Card>
  );

  return (
    <Card className="space-y-2">
      <h2 className="text-[15px]">Bank-transfer deposits</h2>
      <p className="text-[13px] text-body">Dedicated virtual-account creation is temporarily paused. Paystack requires additional customer validation for some Nigerian business categories, including financial services. TES will not bypass that requirement or collect BVN/NIN while paid verification is deferred.</p>
      <p className="text-[12px] text-body">Your wallet and deposit ledger are unchanged. Bank-transfer deposits can be enabled after the payment provider approves the onboarding route and its transaction fees are accepted.</p>
    </Card>
  );
}
