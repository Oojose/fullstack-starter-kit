import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { money } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";

type CheckoutLink = { payeeRole: string; amountMinor: number; checkoutUrl: string; status?: string };
const PAYEE_LABEL: Record<string, string> = {
  seller: "Seller payment",
  deal_agent: "Deal-agent commission",
  delivery_agent: "Transporter fee",
  platform: "TES platform fee",
};

export function MarketplaceCheckoutControl({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [links, setLinks] = useState<CheckoutLink[]>([]);
  const [paymentCount, setPaymentCount] = useState(0);
  const [fundedCount, setFundedCount] = useState(0);
  const [allFunded, setAllFunded] = useState(false);

  async function startCheckout() {
    setBusy(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("escrowpay-marketplace", {
        body: { action: "create_checkout", orderId },
      });
      if (invokeError) throw invokeError;
      const returned = Array.isArray(data?.checkoutLinks)
        ? data.checkoutLinks as CheckoutLink[]
        : typeof data?.checkoutUrl === "string"
          ? [{ payeeRole: "seller", amountMinor: Number(data?.amountMinor ?? 0), checkoutUrl: data.checkoutUrl }]
          : [];
      const validLinks = returned.filter((link) =>
        typeof link.checkoutUrl === "string" && link.checkoutUrl.startsWith("https://")
      );
      setLinks(validLinks);
      setPaymentCount(Number(data?.paymentCount ?? validLinks.length));
      setFundedCount(Number(data?.fundedCount ?? 0));
      setAllFunded(data?.allFunded === true);

      if (data?.allFunded === true) return;
      if (validLinks.length === 0) throw new Error("No active checkout links were returned.");
      if (validLinks.length === 1 && Number(data?.paymentCount ?? 1) <= 1) {
        window.location.assign(validLinks[0].checkoutUrl);
      }
    } catch {
      setError("Checkout could not be prepared. Every payee must have a verified EscrowPay identity and payout destination before their payment can be funded.");
    } finally { setBusy(false); }
  }

  return (
    <Card className="space-y-3 border-warning/40">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-success" /><h2>EscrowPay test checkout</h2></div>
      <p className="text-[13px] text-body">The seller, any deal agent and any other payee are tracked separately. Each payee must complete EscrowPay identity and payout setup before their payment can be funded.</p>
      <p className="text-[12px] text-body">Test environment only. No real money will be collected. Do not use this checkout for a live purchase.</p>
      <Button onClick={startCheckout} loading={busy} disabled={busy}>{links.length ? "Refresh payment links" : "Prepare test checkout"}</Button>
      {paymentCount > 1 && !allFunded && (
        <p className="text-[12.5px] text-body" aria-live="polite">{fundedCount} of {paymentCount} payee payments confirmed. Complete every outstanding payment before the order can be funded.</p>
      )}
      {links.length > 0 && paymentCount > 1 && (
        <div className="space-y-2" aria-label="Separate payee checkout links">
          {links.map((link) => (
            <div key={link.payeeRole} className="flex items-center justify-between gap-3 rounded-control border border-border p-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">{PAYEE_LABEL[link.payeeRole] ?? "Order payment"}</p>
                <p className="text-[12px] text-body">{money(link.amountMinor / 100, "NGN")}</p>
              </div>
              <a href={link.checkoutUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[13px] font-medium text-primary hover:underline">Open checkout</a>
            </div>
          ))}
        </div>
      )}
      {allFunded && <p role="status" className="rounded-control bg-success-subtle px-3 py-2 text-[13px]">All payee payments are provider-confirmed. The order can now move into fulfilment.</p>}
      {error && <div role="alert" aria-live="assertive" className="rounded-xl border border-danger/20 bg-danger-subtle px-3 py-2.5 text-[12.5px] text-danger">{error}</div>}
    </Card>
  );
}
