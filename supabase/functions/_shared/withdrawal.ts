/** Payout profiles and withdrawal rules (spec §13). Pure. A withdrawal is NEVER simulated as successful. */
import type { WalletBalances } from "./ledger.ts";

export type PayoutVerification = "unverified" | "pending" | "verified" | "rejected";
export interface PayoutProfileInput {
  /** The provider's code for the chosen bank (needed to actually pay out). Optional so demo mode and older accounts still validate. */
  bankCode?: string; accountHolderName: string; bankName: string; accountIdentifier: string; currency: string; country: string }
export interface PayoutProfile extends PayoutProfileInput { id: string; userId: string; verificationStatus: PayoutVerification; isDefault: boolean }

export function validatePayoutProfile(i: PayoutProfileInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (i.accountHolderName.trim().length < 2) e.accountHolderName = "Enter the account holder's full name.";
  if (i.bankName.trim().length < 2) e.bankName = "Enter the bank or mobile-money provider.";
  if (!/^[A-Za-z0-9]{6,34}$/.test(i.accountIdentifier.replace(/[\s-]/g, ""))) e.accountIdentifier = "Account number must be 6–34 letters or digits.";
  if (!/^[A-Z]{3}$/.test(i.currency)) e.currency = "Use a 3-letter currency code, e.g. NGN.";
  if (!/^[A-Z]{2}$/.test(i.country)) e.country = "Use a 2-letter country code, e.g. NG.";
  return e;
}
export const maskAccount = (id: string) => { const c = id.replace(/[\s-]/g, ""); return c.length <= 4 ? c : `••••${c.slice(-4)}`; };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
/** Bank-account-mismatch guard: the payout account must be in the user's own name (token order ignored). */
export function holderMatchesUser(holder: string, legalName: string): boolean {
  const a = norm(holder).split(" "), b = norm(legalName).split(" ");
  return a.length > 0 && b.length > 0 && (a.every((t) => b.includes(t)) || b.every((t) => a.includes(t)));
}

export type WithdrawalRefusal = "invalid_amount" | "no_payout_profile" | "profile_not_verified" | "account_name_mismatch" | "insufficient_available" | "provider_not_connected" | "duplicate";
export const PROVIDER_NOT_CONNECTED_MESSAGE = "Withdrawal provider is not yet connected.";

export type WithdrawalDecision = { ok: true } | { ok: false; code: WithdrawalRefusal; message: string; existingId?: string };
export function evaluateWithdrawal(o: {
  amountMinor: number; balances: WalletBalances; profile: PayoutProfile | null; userLegalName: string;
  providerConnected: boolean; idempotencyKey: string; existing: { id: string; idempotencyKey: string }[];
}): WithdrawalDecision {
  const dup = o.existing.find((x) => x.idempotencyKey === o.idempotencyKey);
  if (dup) return { ok: false, code: "duplicate", message: "This withdrawal was already requested.", existingId: dup.id };
  if (!Number.isSafeInteger(o.amountMinor) || o.amountMinor <= 0) return { ok: false, code: "invalid_amount", message: "Enter an amount greater than zero." };
  if (!o.profile) return { ok: false, code: "no_payout_profile", message: "Add a payout account before withdrawing." };
  if (o.profile.verificationStatus !== "verified") return { ok: false, code: "profile_not_verified", message: "Your payout account must be verified before you can withdraw." };
  if (!holderMatchesUser(o.profile.accountHolderName, o.userLegalName)) return { ok: false, code: "account_name_mismatch", message: "The payout account must be in your own name." };
  if (o.amountMinor > o.balances.withdrawableMinor) return { ok: false, code: "insufficient_available", message: "You can only withdraw available funds — escrowed, reserved, disputed and pending money is excluded." };
  if (!o.providerConnected) return { ok: false, code: "provider_not_connected", message: PROVIDER_NOT_CONNECTED_MESSAGE };
  return { ok: true };
}

export type WithdrawalStatus = "requested" | "processing" | "completed" | "failed" | "rejected";
const W: Record<WithdrawalStatus, WithdrawalStatus[]> = { requested: ["processing", "rejected"], processing: ["completed", "failed"], completed: [], failed: [], rejected: [] };
export function assertWithdrawalTransition(from: WithdrawalStatus, to: WithdrawalStatus) { if (!W[from].includes(to)) throw new Error(`Cannot move a withdrawal from ${from} to ${to}.`); }
