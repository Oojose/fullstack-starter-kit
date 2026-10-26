import { planOutcome, holdTransfer, completeTransfer, releaseTransfer, reverseTransfer, type ProviderOutcome, type WithdrawalState } from "./payout.ts";

/** Row shape we need from withdrawal_requests. */
export interface WithdrawalRow { id: string; user_id: string; amount_minor: number; currency: string; status: WithdrawalState }
const toRpc = (t: { from: string; to: string; amountMinor: number; currency: string; entryType: string; idempotencyKey: string }) => ({ from: t.from, to: t.to, amount: t.amountMinor, currency: t.currency, type: t.entryType, key: t.idempotencyKey });

/** Apply a provider outcome: post the money movement FIRST (atomic, idempotent), then change the status. If the posting fails nothing changes and the
 *  caller gets an error to retry — a withdrawal is never marked completed/failed without its money really having moved. */
// deno-lint-ignore no-explicit-any
export async function applyOutcome(db: any, w: WithdrawalRow, outcome: ProviderOutcome, note?: string): Promise<{ changed: boolean; next: WithdrawalState }> {
  const plan = planOutcome(w.status, outcome);
  if (plan.action === "none") return { changed: false, next: w.status };
  const a = { userId: w.user_id, withdrawalId: w.id, amountMinor: Number(w.amount_minor), currency: w.currency };
  const t = plan.action === "complete" ? completeTransfer(a) : plan.action === "release" ? releaseTransfer(a) : reverseTransfer(a);
  const { error } = await db.rpc("ledger_post_batch", { p_transfers: [toRpc(t)] });
  if (error) throw new Error("ledger posting failed");
  const now = new Date().toISOString();
  await db.from("withdrawal_requests").update({ status: plan.next, ...(plan.next === "completed" ? { completed_at: now } : {}), processed_at: now, failure_reason: plan.next === "failed" ? (note ?? outcome) : null }).eq("id", w.id);
  await db.from("notifications").insert({ user_id: w.user_id, event_type: "payment_settled", title: plan.next === "completed" ? "Withdrawal sent" : "Withdrawal returned to your wallet", body: plan.next === "completed" ? `${w.amount_minor / 100} ${w.currency} was sent to your bank account.` : `${w.amount_minor / 100} ${w.currency} is back in your wallet. ${note ?? ""}`.trim() });
  return { changed: true, next: plan.next };
}
export { holdTransfer, toRpc };
