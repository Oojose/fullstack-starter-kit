/** When may TES pay a transporter automatically, and what to say when it doesn't? Pure — no I/O (see autoPayout.ts). Tested in src/test/transporters.test.ts. */
export type SkipReason = "nothing_to_pay" | "unsupported_currency" | "already_paid_or_in_flight" | "not_enabled_for_transporter" | "disabled" | "provider_not_connected" | "no_payout_account" | "over_limit";
export type AutoPayoutDecision = { action: "send"; attempt: number } | { action: "skip"; reason: SkipReason; message: string };

export const autopayKey = (orderId: string, attempt: number) => `autopay:${orderId}:${attempt}`;
export const isAutopayKey = (key: string) => /^autopay:[0-9a-f-]{36}:\d+$/i.test(key);

const MESSAGES: Record<SkipReason, string> = {
  nothing_to_pay: "There is no delivery fee to pay out.",
  unsupported_currency: "Automatic payouts are only available in NGN for now. The fee is in the transporter's wallet.",
  already_paid_or_in_flight: "A payout for this delivery has already been sent or is on its way.",
  not_enabled_for_transporter: "This transporter is paid into their wallet. They can withdraw from there.",
  disabled: "Automatic payouts are switched off. The fee is in the transporter's wallet.",
  provider_not_connected: "Bank payouts aren't connected yet. The fee is safe in the transporter's wallet.",
  no_payout_account: "Add the transporter's bank account so we can pay them. The fee is safe in their wallet until then.",
  over_limit: "This payout is above the automatic limit, so TES operations will review it. The fee is safe in the transporter's wallet.",
};

export function decideAutoPayout(i: {
  amountMinor: number; currency: string; maxMinor: number; configEnabled: boolean; providerReady: boolean;
  transporterAutoPayout: boolean; hasVerifiedBankAccount: boolean; previous: { status: string }[];
}): AutoPayoutDecision {
  const skip = (reason: SkipReason): AutoPayoutDecision => ({ action: "skip", reason, message: MESSAGES[reason] });
  if (!Number.isSafeInteger(i.amountMinor) || i.amountMinor <= 0) return skip("nothing_to_pay");
  if (i.currency !== "NGN") return skip("unsupported_currency");
  if (i.previous.some((p) => ["requested", "processing", "completed"].includes(p.status))) return skip("already_paid_or_in_flight");
  if (!i.transporterAutoPayout) return skip("not_enabled_for_transporter");
  if (!i.configEnabled) return skip("disabled");
  if (!i.providerReady) return skip("provider_not_connected");
  if (!i.hasVerifiedBankAccount) return skip("no_payout_account");
  if (i.amountMinor > i.maxMinor) return skip("over_limit");
  return { action: "send", attempt: i.previous.length + 1 };
}
