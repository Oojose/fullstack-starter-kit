import { serviceClient } from "../_shared/client.ts";
import { providerConfig, verifyWebhookSignature, verifyTransfer } from "../_shared/paymentProvider.ts";
import { parseTransferEvent, withdrawalIdFromReference } from "../_shared/payout.ts";
import { applyOutcome } from "../_shared/payoutEngine.ts";

/** Provider -> TES: transfer.success / transfer.failed / transfer.reversed. Deploy with --no-verify-jwt; trust is the HMAC signature.
 *  Every event is also re-checked with the provider (status + amount) before any money moves. Idempotent. NOT run against a live account. */
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const cfg = providerConfig(); if (!cfg) return new Response("Not configured", { status: 503 });
  const raw = await req.text();
  if (!(await verifyWebhookSignature(raw, req.headers.get("x-paystack-signature"), cfg.secretKey))) return new Response("Invalid signature", { status: 401 });
  let event; try { event = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }
  const ev = parseTransferEvent(event); if (!ev) return new Response("Ignored", { status: 200 });
  const db = serviceClient();
  try {
    const log = (outcome: string) => db.from("payment_webhook_events").upsert({ provider: "paystack", event_id: ev.providerEventId, reference: ev.reference, outcome }, { onConflict: "provider,event_id", ignoreDuplicates: true });
    const id = withdrawalIdFromReference(ev.reference);
    const { data: w } = id ? await db.from("withdrawal_requests").select("id, user_id, amount_minor, currency, status").eq("id", id).maybeSingle() : { data: null };
    if (!w) { await log("unknown_reference"); return new Response("Ignored", { status: 200 }); }
    if (ev.amountMinor !== Number(w.amount_minor) || ev.currency !== w.currency) { await log("amount_or_currency_mismatch"); console.error("payout mismatch", w.id); return new Response("Ignored", { status: 200 }); }
    const v = await verifyTransfer(cfg, ev.reference);                         // never trust the webhook body alone
    const expected = ev.outcome === "success" ? "success" : ev.outcome;        // provider statuses: success | failed | reversed
    if (!v || v.status !== expected || v.amountMinor !== Number(w.amount_minor)) { await log("verify_failed"); return new Response("Ignored", { status: 200 }); }
    const r = await applyOutcome(db, w, ev.outcome, ev.outcome === "success" ? undefined : "The bank or provider could not complete the transfer.");
    await log(r.changed ? `applied_${ev.outcome}` : "noop");
    return new Response("OK", { status: 200 });
  } catch { console.error("payout webhook error"); return new Response("Retry", { status: 500 }); }   // 5xx on purpose: the provider retries
});
