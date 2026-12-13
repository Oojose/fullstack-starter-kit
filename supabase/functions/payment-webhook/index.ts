import { serviceClient } from "../_shared/client.ts";
import { providerConfig, verifyWebhookSignature, parseChargeSuccess, matchesIntent, verifyTransaction } from "../_shared/paymentProvider.ts";
import { parseIdentificationEvent, parseAssignEvent, fetchCustomer, dvaPreferredBank } from "../_shared/virtualAccount.ts";
import { processDedicatedDeposit, ALERT_OUTCOMES } from "../_shared/dvaDeposit.ts";
import { handleTransferEvent } from "../_shared/payoutWebhook.ts";
import { activateAccount, failAccount, ensureAccount, paymentAlert, type VaRecord } from "../_shared/dvaProvision.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";

/**
 * Provider -> TES. Deploy with `--no-verify-jwt` (the provider can't send a Supabase JWT); trust comes from the HMAC signature.
 * Order of checks, each one a hard stop:
 *   1. signature over the RAW body  2. event is a well-formed successful charge  3. we know the reference (an intent WE created)
 *   4. not already processed  5. amount + currency match the intent  6. server-to-server verify says success with the same amount
 * Only then is the ledger credited (bank -> user's available), idempotently. Always answers 200 for events we deliberately
 * ignore so the provider doesn't retry forever; answers 5xx only for genuine failures we WANT retried.
 *
 * Also handles the dedicated-virtual-account lifecycle (customeridentification.*, dedicatedaccount.assign.*). Those events only ever move a
 * request FORWARD (requested -> active | failed) and are mapped to a TES user through the Paystack customer code saved before the request
 * was sent. Bank-transfer deposits (charge.success, channel dedicated_nuban) are matched on the account number in Paystack's VERIFIED record.
 */
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const cfg = providerConfig();
  if (!cfg) return new Response("Legacy Paystack webhook retired", { status: 200 });
  const raw = await req.text();
  if (!(await verifyWebhookSignature(raw, req.headers.get("x-paystack-signature"), cfg.secretKey))) { await reportSecurityEvent("webhook_signature_failed", { source: "payment-webhook", reason: "invalid signature" }); return new Response("Invalid signature", { status: 401 }); }

  let event; try { event = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }
  const db = serviceClient();
  const logEvent = (eventId: string, reference: string | null, outcome: string) => db.from("payment_webhook_events").upsert({ provider: "paystack", event_id: eventId, reference, outcome }, { onConflict: "provider,event_id", ignoreDuplicates: true });
  const VA_COLS = "id, user_id, currency, status, provider_customer_code, validation_status, account_number";

  // Paystack allows ONE webhook URL per mode, so payout (transfer.*) events can land here: hand them to the same verified handler payout-webhook uses.
  if (typeof event?.event === "string" && event.event.startsWith("transfer.")) return await handleTransferEvent(event, cfg);

  const ident = parseIdentificationEvent(event);
  if (ident) {
    try {
      const { data: row } = await db.from("virtual_accounts").select(VA_COLS).eq("provider", "paystack").eq("provider_customer_code", ident.customerCode).maybeSingle();
      if (!row) { await logEvent(ident.eventId, null, "unknown_customer"); await paymentAlert(db, "unknown_customer", null, { event: event.event }); return new Response("Ignored", { status: 200 }); }
      const va = row as VaRecord;
      if (ident.outcome === "failed") { const changed = await failAccount(db, va, ident.reason, "failed"); await logEvent(ident.eventId, null, changed ? "validation_failed" : "noop"); return new Response("OK", { status: 200 }); }
      if (va.status === "active") { await logEvent(ident.eventId, null, "noop"); return new Response("OK", { status: 200 }); }
      await db.from("virtual_accounts").update({ validation_status: "passed", updated_at: new Date().toISOString() }).eq("id", va.id).neq("status", "active");
      const cfgKey = cfg.secretKey;
      const r = await ensureAccount(db, cfg, { ...va, validation_status: "passed" }, dvaPreferredBank(cfgKey));
      await logEvent(ident.eventId, null, `validation_passed_${r}`);
      return new Response("OK", { status: 200 });
    } catch { console.error("identification event error"); return new Response("Retry", { status: 500 }); }
  }

  const assign = parseAssignEvent(event);
  if (assign) {
    try {
      const { data: row } = await db.from("virtual_accounts").select(VA_COLS).eq("provider", "paystack").eq("provider_customer_code", assign.customerCode).maybeSingle();
      if (!row) { await logEvent(assign.eventId, null, "unknown_customer"); await paymentAlert(db, "unknown_customer", null, { event: event.event }); return new Response("Ignored", { status: 200 }); }
      const va = row as VaRecord;
      if (assign.outcome === "failed") { const changed = await failAccount(db, va, assign.reason); await logEvent(assign.eventId, null, changed ? "assign_failed" : "noop"); return new Response("OK", { status: 200 }); }
      // The webhook only tells us to look: the account details come from Paystack's own customer record, and must agree with the event if it carried any.
      const fetched = (await fetchCustomer(cfg, assign.customerCode))?.account ?? null;
      if (!fetched || (assign.account && assign.account.accountNumber !== fetched.accountNumber)) { await logEvent(assign.eventId, null, "assign_unconfirmed"); return new Response("Retry", { status: 500 }); }
      const r = await activateAccount(db, va, fetched);
      await logEvent(assign.eventId, null, `assign_${r}`);
      return new Response("OK", { status: 200 });
    } catch { console.error("assign event error"); return new Response("Retry", { status: 500 }); }
  }

  const charge = parseChargeSuccess(event);
  if (!charge) return new Response("Ignored", { status: 200 });

  try {
    const log = (outcome: string) => db.from("payment_webhook_events").upsert({ provider: "paystack", event_id: charge.providerEventId, reference: charge.reference, outcome }, { onConflict: "provider,event_id", ignoreDuplicates: true });
    const { data: intent } = await db.from("topup_intents").select("*").eq("reference", charge.reference).maybeSingle();

    // Bank transfer into a user's dedicated virtual account: there is no intent; Paystack's verified record names the receiving account.
    if (!intent && (event.data?.channel === "dedicated_nuban" || event.data?.authorization?.channel === "dedicated_nuban")) {
      const outcome = await processDedicatedDeposit({
        verify: (ref) => verifyTransaction(cfg, ref),
        findAccount: async (n) => (await db.from("virtual_accounts").select("id, user_id, currency, account_number, provider_customer_code, status").eq("provider", "paystack").eq("account_number", n).maybeSingle()).data ?? null,
        record: async (a) => { const { data, error } = await db.rpc("deposit_record", { p_provider: "paystack", p_ref: a.reference, p_user: a.userId, p_source: "virtual_account", p_amount: a.amountMinor, p_currency: a.currency, p_verified: true, p_payer: a.payer }); if (error) throw new Error("deposit record failed"); return String(data); },
      }, { reference: charge.reference, amountMinor: charge.amountMinor, currency: charge.currency });
      await log(outcome);
      if (ALERT_OUTCOMES.has(outcome)) await paymentAlert(db, outcome, charge.reference);
      return new Response("OK", { status: 200 });   // an exception above falls to the catch below -> 5xx -> Paystack retries
    }
    if (!intent) { await log("unknown_reference"); return new Response("Ignored", { status: 200 }); }
    if (intent.status === "credited") { await log("already_credited"); return new Response("OK", { status: 200 }); }
    if (!matchesIntent(charge, intent)) { await log("amount_or_currency_mismatch"); console.error("topup mismatch", charge.reference); return new Response("Ignored", { status: 200 }); }

    const v = await verifyTransaction(cfg, charge.reference);                               // never trust the webhook body alone
    if (v.status !== "success" || !matchesIntent(v, intent)) { await log("verify_failed"); return new Response("Ignored", { status: 200 }); }

    // The database decides: credit now, or hold for a finance operator (large amounts, disabled currency, daily limit). Idempotent per reference.
    const { data: outcome, error } = await db.rpc("deposit_record", { p_provider: "paystack", p_ref: intent.reference, p_user: intent.user_id, p_source: "checkout", p_amount: intent.amount_minor, p_currency: intent.currency, p_verified: true });
    if (error) { console.error("deposit record failed"); return new Response("Retry", { status: 500 }); }   // 5xx on purpose: let the provider retry
    await db.from("topup_intents").update({ status: outcome === "credited" || outcome === "duplicate_ignored" ? "credited" : "pending", credited_at: outcome === "credited" ? new Date().toISOString() : null }).eq("reference", intent.reference);
    await log(String(outcome));
    return new Response("OK", { status: 200 });
  } catch (_e) { console.error("webhook error"); return new Response("Retry", { status: 500 }); }
});
