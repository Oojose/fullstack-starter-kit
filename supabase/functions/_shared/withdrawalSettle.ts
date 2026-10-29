import { verifyTransfer, type ProviderConfig } from "./paymentProvider.ts";
import { payoutReference } from "./payout.ts";
import { applyOutcome, type WithdrawalRow } from "./payoutEngine.ts";

export type Settled = "completed" | "failed" | "reversed" | "pending";
/**
 * Ask the PROVIDER what happened to one withdrawal and apply only what it confirms (applyOutcome posts the ledger first, is idempotent, and
 * never acts twice). Used right after sending a transfer (so a bank that answers in seconds is shown as paid in seconds), by the customer's
 * "refresh" and by reconciliation. A provider that doesn't know the transfer yet, a pending/otp transfer, or a network error all return "pending":
 * we never guess and never release funds on an uncertain answer.
 */
export async function settleWithProvider(db: unknown, cfg: ProviderConfig, w: WithdrawalRow): Promise<Settled> {
  try {
    const v = await verifyTransfer(cfg, payoutReference(w.id));
    if (!v || v.amountMinor !== Number(w.amount_minor)) return "pending";
    if (v.status === "success") { await applyOutcome(db, w, "success"); return "completed"; }
    if (v.status === "reversed") { await applyOutcome(db, w, "reversed"); return "reversed"; }
    if (["failed", "abandoned", "blocked", "rejected"].includes(v.status)) { await applyOutcome(db, w, "failed", "The bank or provider could not complete the transfer."); return "failed"; }
    return "pending";
  } catch { return "pending"; }
}

/** Bounded wait for a fast bank: up to `tries` checks, `gapMs` apart (default ≈ 4 s in total). Always returns; never blocks longer than that. */
export async function settleQuickly(db: unknown, cfg: ProviderConfig, w: WithdrawalRow, tries = 4, gapMs = 1000): Promise<Settled> {
  for (let i = 0; i < tries; i++) {
    await new Promise((r) => setTimeout(r, gapMs));
    const s = await settleWithProvider(db, cfg, w);
    if (s !== "pending") return s;
  }
  return "pending";
}
