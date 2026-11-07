import { matchVirtualAccount, type VaRow } from "./virtualAccount.ts";
import type { VerifiedTransaction } from "./paymentProvider.ts";

/** Dependencies are injected so the money rules below are unit-testable without a network or a database. */
export interface DepositDeps {
  verify(reference: string): Promise<VerifiedTransaction>;
  findAccount(accountNumber: string): Promise<VaRow | null>;
  record(a: { reference: string; userId: string; amountMinor: number; currency: string; payer: string | null }): Promise<string>;   // deposit_record(); returns its outcome
}
export interface ClaimedCharge { reference: string; amountMinor?: number; currency?: string }

/** Outcomes that mean money reached Paystack but TES did NOT (and will not) credit anyone: an operator must look. */
export const ALERT_OUTCOMES = new Set(["unknown_virtual_account", "verify_failed", "customer_mismatch", "currency_mismatch", "amount_or_currency_mismatch", "not_a_virtual_account_transfer", "held", "unknown_user", "not_verified"]);

/**
 * A bank transfer into a user's dedicated virtual account. EVERY check is a hard stop, and the verified record from Paystack
 * (never the webhook body) decides who is credited and how much:
 *   verify with Paystack -> success + same amount/currency as claimed -> channel is a virtual-account transfer ->
 *   receiver account is an ACTIVE TES account (same currency, same Paystack customer) -> deposit_record() (idempotent, limits, review holds).
 * deposit_record() is keyed on the Paystack reference, so a duplicate webhook or a reconciliation pass can never credit twice.
 */
export async function processDedicatedDeposit(d: DepositDeps, c: ClaimedCharge): Promise<string> {
  const tx = await d.verify(c.reference);
  if (tx.status !== "success" || !Number.isSafeInteger(tx.amountMinor) || tx.amountMinor <= 0) return "verify_failed";
  if ((c.amountMinor !== undefined && tx.amountMinor !== c.amountMinor) || (c.currency !== undefined && tx.currency !== c.currency.toUpperCase())) return "amount_or_currency_mismatch";
  if (tx.channel !== "dedicated_nuban") return "not_a_virtual_account_transfer";
  const va = tx.receiverAccount ? await d.findAccount(tx.receiverAccount) : null;
  const m = matchVirtualAccount(va, tx);
  if (!m.ok) return m.outcome;
  return await d.record({ reference: c.reference, userId: va!.user_id, amountMinor: tx.amountMinor, currency: tx.currency, payer: tx.senderName });
}
