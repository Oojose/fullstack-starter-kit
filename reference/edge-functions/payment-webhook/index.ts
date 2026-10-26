import { serviceClient } from "../_shared/client.ts";
import { providerConfig, verifyWebhookSignature, parseChargeSuccess, matchesIntent, verifyTransaction } from "../_shared/paymentProvider.ts";

/**
 * Provider -> TES. Deploy with `--no-verify-jwt` (the provider can't send a Supabase JWT); trust comes from the HMAC signature.
 * Order of checks, each one a hard stop:
 *   1. signature over the RAW body  2. event is a well-formed successful charge  3. we know the reference (an intent WE created)
 *   4. not already processed  5. amount + currency match the intent  6. server-to-server verify says success with the same amount
 * Only then is the ledger credited (bank -> user's available), idempotently. Always answers 200 for events we deliberately
 * ignore so the provider doesn't retry forever; answers 5xx only for genuine failures we WANT retried.
 */
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const cfg = providerConfig();
  if (!cfg) return new Response("Not configured", { status: 503 });
  const raw = await req.text();
  if (!(await verifyWebhookSignature(raw, req.headers.get("x-paystack-signature"), cfg.secretKey))) return new Response("Invalid signature", { status: 401 });

  let event; try { event = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }
  const charge = parseChargeSuccess(event);
  if (!charge) return new Response("Ignored", { status: 200 });

  const db = serviceClient();
  try {
    const log = (outcome: string) => db.from("payment_webhook_events").upsert({ provider: "paystack", event_id: charge.providerEventId, reference: charge.reference, outcome }, { onConflict: "provider,event_id", ignoreDuplicates: true });
    const { data: intent } = await db.from("topup_intents").select("*").eq("reference", charge.reference).maybeSingle();

    // Bank transfer into a user's dedicated virtual account: there is no intent; the account number identifies the user.
    // NOTE: the exact field that carries the receiving account number must be confirmed against a real sandbox event before go-live.
    if (!intent && event.data?.channel === "dedicated_nuban") {
      const acct = String(event.data?.dedicated_account?.account_number ?? event.data?.authorization?.receiver_bank_account_number ?? "");
      const { data: va } = acct ? await db.from("virtual_accounts").select("user_id, currency").eq("account_number", acct).eq("status", "active").maybeSingle() : { data: null };
      if (!va || va.currency !== charge.currency) { await log("unknown_virtual_account"); return new Response("Ignored", { status: 200 }); }
      const v = await verifyTransaction(cfg, charge.reference);
      if (v.status !== "success" || v.amountMinor !== charge.amountMinor || v.currency !== charge.currency) { await log("verify_failed"); return new Response("Ignored", { status: 200 }); }
      const { data: out, error } = await db.rpc("deposit_record", { p_provider: "paystack", p_ref: charge.reference, p_user: va.user_id, p_source: "virtual_account", p_amount: charge.amountMinor, p_currency: charge.currency, p_verified: true, p_payer: event.data?.authorization?.sender_name ?? null });
      if (error) { console.error("deposit record failed"); return new Response("Retry", { status: 500 }); }
      await log(String(out));
      return new Response("OK", { status: 200 });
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
