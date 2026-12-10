import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";

/** Paystack-hosted checkout. The browser never calculates a split or receives a secret key. */
export function MarketplaceCheckoutControl({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const checkout = useMutation({
    mutationFn: () => ordersRepository.initializeMarketplacePayment(orderId),
    onSuccess: ({ authorizationUrl }) => {
      if (!authorizationUrl || !authorizationUrl.startsWith("https://checkout.paystack.com/")) {
        pushToast("error", "Paystack did not return a valid checkout link. Contact support before retrying.");
        return;
      }
      window.location.assign(authorizationUrl);
    },
    onError: (e: Error) => {
      qc.invalidateQueries({ queryKey: ["order", orderId] });
      pushToast("error", e.message);
    },
  });
  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-primary" /><h2>Complete payment with Paystack</h2></div>
      <p className="text-[13px] text-body">Paystack processes your payment and applies the disclosed marketplace split. The seller's share is routed to the seller's verified subaccount and TES receives its disclosed commission. TES does not hold the seller's money until delivery.</p>
      <Button className="w-full justify-center" loading={checkout.isPending} onClick={() => checkout.mutate()}>Continue to secure Paystack checkout</Button>
      <p className="text-[11.5px] text-body">Your order is marked paid only after TES verifies the Paystack webhook and transaction details. A browser redirect alone is not proof of payment.</p>
    </Card>
  );
}
