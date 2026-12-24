/** User-facing transporter status. Bank payout details are intentionally not exposed by this retired wallet workflow. */
import type { KnownTransporter } from "@/lib/repositories/transporters";

export function transporterBadge(t: Pick<KnownTransporter, "managed" | "claimed">): { tone: "success" | "pending" | "neutral"; label: string; detail: string } {
  if (!t.managed || t.claimed) {
    return { tone: "success", label: "On TES", detail: "Delivery fees are handled through EscrowPay and released under the order's receipt and dispute rules." };
  }
  return { tone: "neutral", label: "Not on TES", detail: "This transporter must claim a TES account before an in-app payment can be made." };
}

/** Provider-confirmed delivery-fee status, not a bank payout lifecycle. */
export function payoutStatusText(i: { orderStatus?: string; hasPayout?: boolean; payoutStatus?: string | null; payoutNote?: string | null }): string {
  if (i.payoutStatus === "completed") return "EscrowPay confirms the delivery fee has been released.";
  if (i.payoutStatus === "processing" || i.payoutStatus === "requested") return "The delivery-fee release is being reconciled with EscrowPay.";
  if (i.payoutStatus === "failed") return i.payoutNote ?? "EscrowPay did not confirm the delivery-fee release. The amount remains subject to reconciliation.";
  if (i.orderStatus === "SETTLED") return i.payoutNote ?? "The order is settled under the provider-confirmed receipt and dispute outcome.";
  return "Delivery-fee funds remain subject to EscrowPay confirmation and the order's receipt and dispute rules.";
}
