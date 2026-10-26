/**
 * Withdrawal (payout) lifecycle — pure, no I/O. Money rules on the double-entry ledger:
 *   request   : available -> pending            (a HOLD: the money can't be spent twice, and isn't "gone" yet)
 *   success   : pending   -> external_bank       (entry 'withdrawal': this is what "withdrawn" counts)
 *   failure   : pending   -> available           (entry 'withdrawal_release': the hold is returned in full)
 *   reversal AFTER success (the bank sent it back): external_bank -> available (entry 'adjustment')
 * Every posting has a deterministic idempotency key, so duplicate provider events or retries can never move money twice.
 * The provider calls themselves live in paymentProvider.ts / the Edge Functions and are NOT exercised against a live provider here.
 */
import { acct, type TransferInput } from "./ledger.ts";

export type WithdrawalState = "requested" | "processing" | "completed" | "failed" | "rejected";
export type ProviderOutcome = "success" | "failed" | "reversed";
export type LedgerAction = "complete" | "release" | "reverse" | "none";

const clean = (id: string) => id.replaceAll("-", "");
/** Deterministic reference sent to the provider: the provider de-duplicates transfers by reference, so a retry can't pay twice. */
export const payoutReference = (withdrawalId: string) => `tes_wd_${clean(withdrawalId)}`;
export const withdrawalIdFromReference = (ref: string): string | null => { const m = /^tes_wd_([0-9a-f]{32})$/i.exec(ref); if (!m) return null; const h = m[1]!.toLowerCase(); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

export function holdTransfer(o: { userId: string; withdrawalId: string; amountMinor: number; currency: string }): TransferInput {
  return { from: acct.available(o.userId), to: acct.pending(o.userId), amountMinor: o.amountMinor, currency: o.currency, entryType: "withdrawal_hold", idempotencyKey: `wd-hold:${o.withdrawalId}` };
}
export function completeTransfer(o: { userId: string; withdrawalId: string; amountMinor: number; currency: string }): TransferInput {
  return { from: acct.pending(o.userId), to: acct.bank, amountMinor: o.amountMinor, currency: o.currency, entryType: "withdrawal", idempotencyKey: `wd-done:${o.withdrawalId}` };
}
export function releaseTransfer(o: { userId: string; withdrawalId: string; amountMinor: number; currency: string }): TransferInput {
  return { from: acct.pending(o.userId), to: acct.available(o.userId), amountMinor: o.amountMinor, currency: o.currency, entryType: "withdrawal_release", idempotencyKey: `wd-release:${o.withdrawalId}` };
}
export function reverseTransfer(o: { userId: string; withdrawalId: string; amountMinor: number; currency: string }): TransferInput {
  return { from: acct.bank, to: acct.available(o.userId), amountMinor: o.amountMinor, currency: o.currency, entryType: "adjustment", idempotencyKey: `wd-reverse:${o.withdrawalId}`, metadata: { reason: "payout reversed by the bank/provider" } };
}

/** What a provider outcome means for a withdrawal in its current state. Anything unexpected is ignored (never moves money). */
export function planOutcome(state: WithdrawalState, outcome: ProviderOutcome): { next: WithdrawalState; action: LedgerAction } {
  const none = { next: state, action: "none" as const };
  switch (state) {
    case "requested": case "processing":
      if (outcome === "success") return { next: "completed", action: "complete" };
      return { next: "failed", action: "release" };                       // failed or reversed before it completed: give the hold back
    case "completed":
      return outcome === "reversed" ? { next: "failed", action: "reverse" } : none;   // a repeat "success" is a no-op; a late reversal returns the money
    default: return none;                                                 // failed / rejected are final
  }
}

export interface TransferEvent { outcome: ProviderOutcome; reference: string; amountMinor: number; currency: string; providerEventId: string }
/** Pull the fields we act on from a (signature-verified) transfer webhook; anything else is ignored. */
// deno-lint-ignore no-explicit-any
export function parseTransferEvent(event: any): TransferEvent | null {
  const map: Record<string, ProviderOutcome> = { "transfer.success": "success", "transfer.failed": "failed", "transfer.reversed": "reversed" };
  const outcome = map[event?.event]; const d = event?.data;
  if (!outcome || !d || typeof d.reference !== "string") return null;
  const amountMinor = Number(d.amount);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || typeof d.currency !== "string") return null;
  return { outcome, reference: d.reference, amountMinor, currency: String(d.currency).toUpperCase(), providerEventId: `${event.event}:${d.id ?? d.reference}` };
}

/** Payouts are OFF unless every switch is set. Default = refuse (existing behaviour). */
export function payoutsEnabled(env: { get(k: string): string | undefined } = { get: (k) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k) }): boolean {
  return (env.get("PAYOUT_PROVIDER") ?? "").toLowerCase() === "paystack" && env.get("PAYOUTS_ENABLED") === "true" && Boolean(env.get("PAYSTACK_SECRET_KEY"));
}

/** A request whose outcome we never learned (e.g. the call timed out) is reconciled by ASKING the provider — never guessed. */
export function isStuck(o: { status: WithdrawalState; processedAt: string | null; requestedAt: string }, now: Date, minutes = 10): boolean {
  if (o.status !== "processing" && o.status !== "requested") return false;
  return now.getTime() - new Date(o.processedAt ?? o.requestedAt).getTime() > minutes * 60_000;
}
