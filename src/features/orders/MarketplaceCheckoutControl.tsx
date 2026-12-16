import { useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { supabase } from "@/integrations/supabase/client";

export function MarketplaceCheckoutControl({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function startCheckout() {
    setBusy(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("escrowpay-marketplace", {
        body: { action: "create_checkout", orderId },
      });
      if (invokeError) throw invokeError;
      const url = data?.checkoutUrl;
      if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("EscrowPay did not return a valid hosted checkout URL.");
      window.location.assign(url);
    } catch {
      setError("Checkout could not be started. Confirm that both parties are verified and the seller has a verified payout account.");
    } finally { setBusy(false); }
  }

  return (
    <Card className="space-y-3 border-warning/40">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-success" /><h2>Pay securely with EscrowPay</h2></div>
      <p className="text-[13px] text-body">Buyer and seller verification, plus the seller's verified bank destination, are required before checkout. For live payments, the provider’s terms and the order’s delivery, inspection and dispute rules will govern how funds are handled.</p>
      <p className="text-[12px] text-body">Test checkout only. No real money will be collected. Do not use this checkout for a live purchase.</p>
      <Button onClick={startCheckout} loading={busy}>Continue to EscrowPay checkout</Button>
      {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
    </Card>
  );
}
