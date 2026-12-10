import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";

/**
 * Checkout is intentionally unavailable. Paystack confirmed that split settlement
 * routes the seller share without waiting for delivery confirmation; that does not
 * satisfy TES's promised conditional-release journey.
 */
export function MarketplaceCheckoutControl(_props: { orderId: string }) {
  return (
    <Card className="space-y-3 border-warning/40">
      <div className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-warning" /><h2>Payment arrangement being finalised</h2></div>
      <p className="text-[13px] text-body">TES is setting up a payment arrangement that matches the order terms. Paystack split payments send the seller's share without waiting for delivery confirmation, so this checkout is not currently available.</p>
      <p className="text-[12px] text-body">Do not transfer money outside the platform or mark this order as paid. TES will notify both parties when a supported payment method is available.</p>
    </Card>
  );
}
