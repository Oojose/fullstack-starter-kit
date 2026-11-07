import { serviceClient } from "./client.ts";
import { verifyTransfer, type ProviderConfig } from "./paymentProvider.ts";
import { parseTransferEvent, withdrawalIdFromReference } from "./payout.ts";
import { applyOutcome } from "./payoutEngine.ts";
import { paymentAlert } from "./dvaProvision.ts";

/** Handles a SIGNATURE-VERIFIED transfer.success / transfer.failed / transfer.reversed event. Shared by `payout-webhook` and `payment-webhook`,
 *  because Paystack lets a business register ONE webhook URL per mode: transfer events arrive wherever that URL points.
 *  Every event is re-checked with the provider (status + amount) before any money moves. Idempotent. */
// deno-lint-ignore no-explicit-any
export async function handleTransferEvent(event: any, cfg: ProviderConfig): Promise<Response> {
  const ev = parseTransferEvent(event); if (!ev) return new Response("Ignored", { status: 200 });
  const db = serviceClient();
  try {
    const log = (outcome: string) => db.from("payment_webhook_events").upsert({ provider: "paystack", event_id: ev.providerEventId, reference: ev.reference, outcome }, { onConflict: "provider,event_id", ignoreDuplicates: true });
    const id = withdrawalIdFromReference(ev.reference);
    const { data: w } = id ? await db.from("withdrawal_requests").select("id, user_id, amount_minor, currency, status").eq("id", id).maybeSingle() : { data: null };
    if (!w) { await log("unknown_reference"); return new Response("Ignored", { status: 200 }); }
    if (ev.amountMinor !== Number(w.amount_minor) || ev.currency !== w.currency) { await log("amount_or_currency_mismatch"); await paymentAlert(db, "payout_amount_or_currency_mismatch", ev.reference); console.error("payout mismatch", w.id); return new Response("Ignored", { status: 200 }); }
    const v = await verifyTransfer(cfg, ev.reference);                         // never trust the webhook body alone
    const expected = ev.outcome === "success" ? "success" : ev.outcome;        // provider statuses: success | failed | reversed
    if (!v || v.status !== expected || v.amountMinor !== Number(w.amount_minor)) { await log("verify_failed"); return new Response("Ignored", { status: 200 }); }
    const r = await applyOutcome(db, w, ev.outcome, ev.outcome === "success" ? undefined : "The bank or provider could not complete the transfer.");
    await log(r.changed ? `applied_${ev.outcome}` : "noop");
    return new Response("OK", { status: 200 });
  } catch { console.error("payout webhook error"); return new Response("Retry", { status: 500 }); }   // 5xx on purpose: the provider retries
}
