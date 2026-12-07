import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { evaluateWithdrawal, holderMatchesUser, PROVIDER_NOT_CONNECTED_MESSAGE } from "../_shared/withdrawal.ts";
import { payoutsEnabled, payoutReference } from "../_shared/payout.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { checkSafeguards } from "../_shared/withdrawalSafeguards.ts";
import { parseThresholds, payoutAlerts } from "../_shared/securityAlerts.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseWithdrawalRequirement } from "../_shared/mfa.ts";
import { loadWithdrawalLevel } from "../_shared/withdrawalLevel.ts";
import { tierHint } from "../_shared/withdrawalTiers.ts";
import { applyOutcome, holdTransfer, toRpc } from "../_shared/payoutEngine.ts";
import { settleQuickly } from "../_shared/withdrawalSettle.ts";
import { providerConfig, resolveAccount, createRecipient, initiateTransfer, ProviderError } from "../_shared/paymentProvider.ts";

/**
 * Withdrawal command. With payouts NOT enabled (the default) it refuses and holds nothing — it never simulates success.
 * With PAYOUT_PROVIDER=paystack + PAYOUTS_ENABLED=true + a key, the order of operations is chosen so money can never be lost or paid twice:
 *   1 validate (verified account, own name, enough AVAILABLE funds)   2 record the request   3 HOLD the money (atomic; refuses overdraft)
 *   4 ask the BANK who owns the account and compare to the user's legal name   5 create the provider recipient   6 send the transfer
 * A clear refusal at any step releases the hold. If the outcome of step 6 is UNKNOWN (timeout / 5xx), the hold stays and reconcile-withdrawals asks
 * the provider later — we never guess. Final status arrives via payout-webhook.
 * NOT RUN against a live Paystack account: test with TEST keys and a Paystack test recipient first (see supabase/README.md).
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const { amountMinor, currency, payoutProfileId, idempotencyKey } = await req.json();
    if (!idempotencyKey) throw new HttpError(400, "idempotencyKey is required.");
    const db = serviceClient();
    await requireMfa(req, db, userId, parseWithdrawalRequirement(Deno.env.get("MFA_WITHDRAWAL_POLICY")));   // anyone with two-step sign-in set up must have used it this session
    await enforceRateLimit(db, userId, "withdrawal", { limit: 5, windowMs: 3_600_000 }, "requesting withdrawals");
    // A generated account (a transporter added by someone else) can't withdraw until the person has claimed it. Their only payout is the automatic one.
    const { data: gen } = await db.from("agent_profiles").select("managed, claimed_at").eq("user_id", userId).maybeSingle();
    if (gen?.managed && !gen.claimed_at) return jsonResponse({ ok: false, code: "claim_required", error: "Confirm your account first: open Settings → Payments and enter the last 4 digits of the account we pay you into." }, 403);
    // Money out needs the verification this country and role require (identity, payout account, business where relevant).
    const { data: cap } = await db.rpc("capability_check", { p_user: userId, p_capability: "withdraw" });
    if (!cap?.allowed) return jsonResponse({ ok: false, code: "verification_required", error: "Complete your verification before withdrawing.", missing: cap?.missing ?? [] }, 403);
    const [{ data: profile }, { data: me }, { data: bal }, { data: existing }] = await Promise.all([
      db.from("payout_profiles").select("*").eq("id", payoutProfileId).eq("user_id", userId).maybeSingle(),
      db.from("profiles").select("display_name").eq("id", userId).single(),
      db.from("wallet_balances").select("*").eq("user_id", userId).eq("currency", currency).maybeSingle(),
      db.from("withdrawal_requests").select("id, idempotency_key").eq("user_id", userId).eq("idempotency_key", idempotencyKey),
    ]);
    const cfg = providerConfig(); const enabled = payoutsEnabled() && cfg !== null;
    const balances = { availableMinor: Number(bal?.available_minor ?? 0), reservedMinor: Number(bal?.reserved_minor ?? 0), pendingMinor: Number(bal?.pending_minor ?? 0), withdrawableMinor: Number(bal?.available_minor ?? 0), withdrawnMinor: Number(bal?.withdrawn_minor ?? 0) };
    const decision = evaluateWithdrawal({
      amountMinor, balances, userLegalName: me?.display_name ?? "", idempotencyKey, existing: (existing ?? []).map((e) => ({ id: e.id, idempotencyKey: e.idempotency_key })),
      profile: profile ? { id: profile.id, userId, accountHolderName: profile.account_holder_name, bankName: profile.bank_name, accountIdentifier: profile.account_identifier, currency: profile.currency, country: profile.country, verificationStatus: profile.verification_status, isDefault: profile.is_default } : null,
      providerConnected: enabled,
    });
    if (!decision.ok) return jsonResponse({ ok: false, code: decision.code, error: decision.message, existingId: decision.existingId }, decision.code === "duplicate" ? 200 : 409);
    if (!enabled || !cfg) return jsonResponse({ ok: false, code: "provider_not_connected", error: PROVIDER_NOT_CONNECTED_MESSAGE }, 409);

    if (currency !== "NGN") throw new HttpError(400, "Only NGN withdrawals are supported right now.");
    if (!profile.bank_code) return jsonResponse({ ok: false, code: "bank_code_missing", error: "Choose your bank from the list on this payout account first." }, 409);

    // Safeguards: a cooling-off period after the payout account changed, and a rolling 24-hour limit on money sent out.
    const level = await loadWithdrawalLevel(db, userId, currency);
    const refused = checkSafeguards({
      amountMinor,
      nowMs: Date.now(),
      detailsChangedAtMs: new Date(profile.details_changed_at ?? profile.created_at).getTime(),
      sentLast24hMinor: level.sentLast24hMinor,
      limits: level.limits,
    });
    if (refused) {
      return jsonResponse({ ok: false, ...refused, error: `${refused.message} ${tierHint(level.tier)}` }, 409);
    }

    const { data: w, error: insErr } = await db.from("withdrawal_requests").insert({ user_id: userId, payout_profile_id: profile.id, amount_minor: amountMinor, currency, idempotency_key: idempotencyKey, status: "requested" }).select("id, user_id, amount_minor, currency, status, failure_reason").single();
    if (insErr || !w) throw new HttpError(500, "Couldn't record the withdrawal. Nothing was changed.");
    // The database BEFORE INSERT guard is authoritative for the NGN 50,000 rolling-24-hour KYC threshold and structuring holds.
    // A rejected row is recorded for audit, but no ledger hold or provider transfer may follow it.
    if (w.status === "rejected") {
      const failure = String(w.failure_reason ?? "This withdrawal was blocked by a financial-safety rule.");
      const structuringHold = failure.startsWith("withdrawal_structuring_hold:");
      const message = failure.replace(/^[a-z_]+:\s*/, "");
      if (structuringHold) {
        await reportSecurityEvent("withdrawal_structuring", {
          source: "request-withdrawal",
          userId,
          amountMajor: amountMinor / 100,
          currency,
          reason: "potential structuring across sub-threshold withdrawals",
        });
      }
      return jsonResponse({ ok: false, code: structuringHold ? "withdrawal_restricted" : "verification_required", error: message }, 403);
    }
    const reference = payoutReference(w.id);
    // Unusual payout volume: tell the operators about a large single withdrawal, or a high total across the platform in the last hour.
    const { data: hour } = await db.from("withdrawal_requests").select("amount_minor").gte("requested_at", new Date(Date.now() - 3_600_000).toISOString()).in("status", ["requested", "processing", "completed"]);
    const hourTotalMinor = (hour ?? []).reduce((sum, r) => sum + Number(r.amount_minor), 0);
    for (const type of payoutAlerts(amountMinor, hourTotalMinor, parseThresholds((k) => Deno.env.get(k)))) await reportSecurityEvent(type, { source: "request-withdrawal", amountMajor: amountMinor / 100, hourTotalMajor: hourTotalMinor / 100, currency });
    const fail = async (msg: string, code: string, status: "failed" | "rejected" = "failed") => {
      await applyOutcome(db, { ...w, status: "requested" }, "failed", msg).catch(() => {});             // release the hold (no-op if it was never posted)
      if (status === "rejected") await db.from("withdrawal_requests").update({ status: "rejected", failure_reason: msg }).eq("id", w.id);
      return jsonResponse({ ok: false, code, error: `${msg} No money has moved.` }, 409);
    };

    // 3. HOLD — atomic and idempotent; the ledger refuses an overdraft, so two parallel requests can't both succeed.
    const { error: holdErr } = await db.rpc("ledger_post_batch", { p_transfers: [toRpc(holdTransfer({ userId, withdrawalId: w.id, amountMinor, currency }))] });
    if (holdErr) { await db.from("withdrawal_requests").update({ status: "rejected", failure_reason: "insufficient available funds" }).eq("id", w.id); return jsonResponse({ ok: false, code: "insufficient_available", error: "You don't have enough available funds for this withdrawal." }, 409); }

    try {
      // 4. The BANK's name for the account must match the user's legal name (not what they typed).
      const resolved = await resolveAccount(cfg, { accountNumber: profile.account_identifier, bankCode: profile.bank_code });
      if (!holderMatchesUser(resolved.accountName, me?.display_name ?? "")) return await fail("The bank says this account belongs to a different name than your TES account.", "account_name_mismatch", "rejected");
      // 5. recipient (cached on the profile; cleared automatically if the bank or number changes)
      let recipient = profile.recipient_code as string | null;
      if (!recipient) { recipient = (await createRecipient(cfg, { name: resolved.accountName, accountNumber: profile.account_identifier, bankCode: profile.bank_code })).recipientCode; await db.from("payout_profiles").update({ recipient_code: recipient }).eq("id", profile.id); }
      // 6. send
      const t = await initiateTransfer(cfg, { amountMinor, recipientCode: recipient, reference, reason: "TES withdrawal" });
      // Tell the owner as soon as money is on its way, so a withdrawal they did not make is noticed while it can still be stopped.
      await db.from("notifications").insert({ user_id: userId, event_type: "payment_settled", title: "Withdrawal requested", body: `${(amountMinor / 100).toLocaleString("en-NG")} ${currency} to the account ending ${String(profile.account_identifier).slice(-4)}. If you did not do this, change your password and contact support now.` }).then(() => {}, () => {});
      if (t.status === "otp") {
        // The transfer EXISTS at the provider, waiting for approval. Releasing the hold here could let it be approved later and pay out twice,
        // so the money stays reserved and the withdrawal stays "processing" (never "completed"). reconcile-withdrawals / the payout webhook resolve it;
        // an operator must approve it at the provider or turn transfer OTP off. It surfaces in the stuck-withdrawals alert after 30 minutes.
        await db.from("withdrawal_requests").update({ status: "processing", provider_ref: reference, processed_at: new Date().toISOString(), failure_reason: "awaiting approval at the payment provider" }).eq("id", w.id);
        await db.from("audit_log").insert({ actor_user_id: userId, action: "WITHDRAWAL_AWAITING_PROVIDER_APPROVAL", entity_type: "withdrawal", entity_id: w.id, after_state: { summary: "Transfer needs approval at the payment provider" } });
        return jsonResponse({ ok: true, id: w.id, status: "processing", code: "provider_needs_approval", note: "Your withdrawal is waiting for approval and has not been sent yet. Your money stays reserved until it is resolved." }, 202);
      }
      await db.from("withdrawal_requests").update({ status: "processing", provider_ref: reference, processed_at: new Date().toISOString() }).eq("id", w.id);
      await db.from("audit_log").insert({ actor_user_id: userId, action: "WITHDRAWAL_REQUESTED", entity_type: "withdrawal", entity_id: w.id, after_state: { summary: `Withdrawal of ${amountMinor / 100} ${currency} sent to the payout provider` } });
      // Fast banks confirm within seconds: look for a few seconds, and report "completed" only if the provider itself says so.
      const settled = await settleQuickly(db, cfg, { id: w.id, user_id: userId, amount_minor: amountMinor, currency, status: "processing" });
      if (settled === "completed") return jsonResponse({ ok: true, id: w.id, status: "completed" }, 200);
      if (settled === "failed" || settled === "reversed") return jsonResponse({ ok: false, id: w.id, status: settled, code: "transfer_failed", error: "The bank couldn't complete this transfer. Your money is back in your wallet." }, 409);
      return jsonResponse({ ok: true, id: w.id, status: "processing" }, 202);
    } catch (e) {
      if (e instanceof ProviderError && e.definitive) return await fail(e.message, "provider_rejected");
      // UNKNOWN outcome: do NOT release (the transfer may have gone through). Keep the hold; reconcile-withdrawals will ask the provider.
      await db.from("withdrawal_requests").update({ status: "processing", provider_ref: reference, processed_at: new Date().toISOString(), failure_reason: "awaiting confirmation from the provider" }).eq("id", w.id);
      console.error("payout outcome unknown", w.id);
      return jsonResponse({ ok: true, id: w.id, status: "processing", note: "We're confirming this with the provider." }, 202);
    }
  } catch (e) { return errorResponse(e); }
});
