import { useQuery } from "@tanstack/react-query";
import { receiptsRepository } from "@/lib/repositories/receipts";
import { serviceChargeSummary } from "@/shared/fees";

const BOX = "rounded-control bg-primary-subtle px-3 py-2 text-[13px] text-ink";
const NEUTRAL_TEXT = "TES charges no fee to buyers. The seller's service charge comes out of their payout, only when the deal completes. A seller's first deal is free.";

/**
 * States the TES service charge in plain words wherever a deal or order is agreed, so it is never hidden.
 * "seller": the signed-in person's own rate and whether their first deal is still free (renders nothing until known).
 * "neutral": for screens where either side could be the seller, so nothing is said about the viewer's own status.
 */
export function ServiceChargeNotice({ perspective = "neutral", className = BOX }: { perspective?: "seller" | "neutral"; className?: string }) {
  const q = useQuery({ queryKey: ["service-charge"], queryFn: () => receiptsRepository.serviceCharge(), staleTime: 300_000, enabled: perspective === "seller" });
  if (perspective === "neutral") return <p className={className}>{NEUTRAL_TEXT}</p>;
  return q.data ? <p className={className}>{serviceChargeSummary(q.data)}</p> : null;
}
