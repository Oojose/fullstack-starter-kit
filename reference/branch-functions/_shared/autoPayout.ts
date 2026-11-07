import { payoutsEnabled, payoutReference } from "./payout.ts";
import { applyOutcome, holdTransfer, toRpc } from "./payoutEngine.ts";
import { settleQuickly } from "./withdrawalSettle.ts";
import { holderMatchesUser } from "./withdrawal.ts";
import { providerConfig, resolveAccount, createRecipient, initiateTransfer, ProviderError } from "./paymentProvider.ts";
import { decideAutoPayout, autopayKey, isAutopayKey, type AutoPayoutDecision } from "./autoPayoutRules.ts";

export type AutoPayoutResult = { status: "skipped" | "processing" | "completed" | "failed"; reason?: string; message?: string; withdrawalId?: string };

/**
 * After an order settles, send the transporter's delivery fee from their wallet to their verified bank account — no action needed from anyone.
 * Reuses the withdrawal machinery end to end, in the same order of operations as request-withdrawal (record -> HOLD -> ask the bank who owns the account ->
 * recipient -> transfer), so the webhook and the reconcile job finish or return it exactly as they do for a normal withdrawal. Deterministic references mean a retry
 * can never pay twice. NEVER throws into settlement: any failure is recorded on the order and the money stays safe in the transporter's wallet.
 * NOT RUN against a live Paystack account: test with TEST keys first.
 */
// deno-lint-ignore no-explicit-any
export async function tryAutoPayout(db: any, o: { orderId: string; agentId: string; amountMinor: number; currency: string }): Promise<AutoPayoutResult> {
  const record = async (note: string | null, withdrawalId?: string) => { await db.from("orders").update({ agent_payout_note: note, ...(withdrawalId ? { agent_payout_withdrawal_id: withdrawalId } : {}) }).eq("id", o.orderId); };
  const tell = async (title: string, body: string) => {
    const { data: ord } = await db.from("orders").select("buyer_id, seller_id").eq("id", o.orderId).single();
    const ids = [...new Set([ord?.buyer_id, ord?.seller_id].filter(Boolean))];
    if (ids.length) await db.from("notifications").insert(ids.map((u) => ({ user_id: u, event_type: "payment_settled", title, body, related_order_id: o.orderId })));
  };
  try {
    const [{ data: ap }, { data: pp }, { data: cfgRow }, { data: prev }, { data: bal }] = await Promise.all([
      db.from("agent_profiles").select("auto_payout, display_name").eq("user_id", o.agentId).maybeSingle(),
      db.from("payout_profiles").select("*").eq("user_id", o.agentId).eq("verification_status", "verified").order("is_default", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("auto_payout_config").select("enabled, max_transfer_minor").maybeSingle(),
      db.from("withdrawal_requests").select("id, status, idempotency_key").eq("user_id", o.agentId).like("idempotency_key", `autopay:${o.orderId}:%`),
      db.from("wallet_balances").select("available_minor").eq("user_id", o.agentId).eq("currency", o.currency).maybeSingle(),
    ]);
    const cfg = providerConfig();
    const decision: AutoPayoutDecision = decideAutoPayout({
      amountMinor: o.amountMinor, currency: o.currency, maxMinor: Number(cfgRow?.max_transfer_minor ?? 20_000_000), configEnabled: cfgRow?.enabled ?? true,
      providerReady: payoutsEnabled() && cfg !== null, transporterAutoPayout: Boolean(ap?.auto_payout), hasVerifiedBankAccount: Boolean(pp?.bank_code),
      previous: (prev ?? []).filter((p: { idempotency_key: string }) => isAutopayKey(p.idempotency_key)),
    });
    if (decision.action === "skip") {
      await record(decision.message);
      if (decision.reason === "no_payout_account" || decision.reason === "over_limit") await tell("Transporter payout needs attention", decision.message);
      return { status: "skipped", reason: decision.reason, message: decision.message };
    }
    if (!cfg) return { status: "skipped", reason: "provider_not_connected" };
    if (Number(bal?.available_minor ?? 0) < o.amountMinor) { await record("The fee hasn't reached the transporter's wallet yet."); return { status: "skipped", reason: "insufficient_available" }; }

    const { data: w, error: insErr } = await db.from("withdrawal_requests").insert({
      user_id: o.agentId, payout_profile_id: pp.id, amount_minor: o.amountMinor, currency: o.currency, idempotency_key: autopayKey(o.orderId, decision.attempt), status: "requested",
    }).select("id, user_id, amount_minor, currency, status").single();
    if (insErr || !w) { await record("Couldn't record the payout. Nothing was changed."); return { status: "failed", reason: "record_failed" }; }
    await record("Payout started.", w.id);
    const fail = async (msg: string): Promise<AutoPayoutResult> => {
      await applyOutcome(db, { ...w, status: "requested" }, "failed", msg).catch(() => {});      // releases the hold (no-op if it was never posted)
      await db.from("withdrawal_requests").update({ status: "failed", failure_reason: msg }).eq("id", w.id).eq("status", "requested");
      await record(`${msg} The fee is safe in the transporter's wallet.`, w.id);
      await tell("Transporter payout didn't go through", `${msg} Check the transporter's account details on the order.`);
      return { status: "failed", reason: "payout_failed", message: msg, withdrawalId: w.id };
    };

    const { error: holdErr } = await db.rpc("ledger_post_batch", { p_transfers: [toRpc(holdTransfer({ userId: o.agentId, withdrawalId: w.id, amountMinor: o.amountMinor, currency: o.currency }))] });
    if (holdErr) return await fail("The payout couldn't be reserved.");
    const reference = payoutReference(w.id);
    try {
      const resolved = await resolveAccount(cfg, { accountNumber: pp.account_identifier, bankCode: pp.bank_code });
      if (!holderMatchesUser(resolved.accountName, pp.account_holder_name)) return await fail("The bank says this account now belongs to a different name.");
      let recipient = pp.recipient_code as string | null;
      if (!recipient) { recipient = (await createRecipient(cfg, { name: resolved.accountName, accountNumber: pp.account_identifier, bankCode: pp.bank_code })).recipientCode; await db.from("payout_profiles").update({ recipient_code: recipient }).eq("id", pp.id); }
      const t = await initiateTransfer(cfg, { amountMinor: o.amountMinor, recipientCode: recipient, reference, reason: "TES delivery payout" });
      await db.from("withdrawal_requests").update({ status: "processing", provider_ref: reference, processed_at: new Date().toISOString(), failure_reason: t.status === "otp" ? "awaiting approval at the payment provider" : null }).eq("id", w.id);
      await db.from("audit_log").insert({ actor_user_id: null, action: "AUTO_PAYOUT_SENT", entity_type: "order", entity_id: o.orderId, after_state: { withdrawalId: w.id, amountMinor: o.amountMinor } });
      if (t.status === "otp") return { status: "processing", reason: "provider_needs_approval", withdrawalId: w.id };   // hold stays; reconcile/webhook finish it
      const settled = await settleQuickly(db, cfg, { id: w.id, user_id: o.agentId, amount_minor: o.amountMinor, currency: o.currency, status: "processing" });
      if (settled === "completed") { await record("Paid to the transporter's bank account.", w.id); return { status: "completed", withdrawalId: w.id }; }
      if (settled === "failed" || settled === "reversed") { await record("The bank couldn't complete the transfer. The fee is back in the transporter's wallet.", w.id); await tell("Transporter payout didn't go through", "The bank couldn't complete the transfer. Check the transporter's account details on the order."); return { status: "failed", reason: "transfer_failed", withdrawalId: w.id }; }
      return { status: "processing", withdrawalId: w.id };
    } catch (e) {
      if (e instanceof ProviderError && e.definitive) return await fail(e.message);
      // UNKNOWN outcome: the transfer may have gone through. Keep the hold; reconcile-withdrawals asks the provider later.
      await db.from("withdrawal_requests").update({ status: "processing", provider_ref: reference, processed_at: new Date().toISOString(), failure_reason: "awaiting confirmation from the provider" }).eq("id", w.id);
      return { status: "processing", reason: "outcome_unknown", withdrawalId: w.id };
    }
  } catch (e) {
    console.error("auto payout error", o.orderId, e);
    await db.from("orders").update({ agent_payout_note: "The automatic payout hit a problem. The fee is safe in the transporter's wallet." }).eq("id", o.orderId).then(() => {}, () => {});
    return { status: "failed", reason: "error" };
  }
}
