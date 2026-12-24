/** User-facing transporter status. Bank payout details are intentionally not exposed by this retired wallet workflow. */
import type { KnownTransporter } from "@/lib/repositories/transporters";

export function transporterBadge(t: Pick<KnownTransporter, "managed" | "claimed">): { tone: "success" | "pending" | "neutral"; label: string; detail: string } {
  if (!t.managed || t.claimed) {
    return { tone: "success", label: "On TES", detail: "Delivery fees are handled through EscrowPay and released under the order's receipt and dispute rules." };
  }
  return { tone: "neutral", label: "Not on TES", detail: "This transporter must claim a TES account before an in-app payment can be made." };
}

