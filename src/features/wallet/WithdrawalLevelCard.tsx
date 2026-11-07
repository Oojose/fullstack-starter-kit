import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { walletRepository } from "@/lib/repositories";
import { money } from "@/lib/format";
import { TIER_LABEL } from "@/shared/withdrawalTiers";

/** Where the person stands: their withdrawal level, how much they can still withdraw today, and what would raise it. All numbers come from the server. */
export function WithdrawalLevelCard() {
  // Under ["wallet"] so a new withdrawal refreshes "left today" along with the balance.
  const level = useQuery({ queryKey: ["wallet", "level"], queryFn: () => walletRepository.withdrawalLevel(), staleTime: 30_000, retry: false });
  if (!level.data) return null;      // loading or unavailable: the withdrawal itself still explains any limit it applies
  const l = level.data;
  return (
    <section aria-label="Withdrawal level"><Card className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px]">Withdrawal level</h2>
        <StatusBadge tone={l.tier === "starter" ? "pending" : "success"}>{TIER_LABEL[l.tier]}</StatusBadge>
      </div>
      <p className="text-[13.5px]">You can withdraw up to <strong>{money(l.remainingMinor / 100, l.currency)}</strong> more in the next 24 hours <span className="text-body">(limit {money(l.dailyLimitMinor / 100, l.currency)} a day)</span>.</p>
      {l.next && <p className="text-[12.5px] text-body">To reach {TIER_LABEL[l.next.tier]}, which raises your limit: {l.next.needs.join(" and ")}.</p>}
    </Card></section>
  );
}
