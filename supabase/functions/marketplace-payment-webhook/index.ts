import { serviceClient } from "../_shared/client.ts";
import { providerConfig, verifyWebhookSignature, parseChargeSuccess, verifyTransaction, matchesIntent } from "../_shared/paymentProvider.ts";

/**
 * Dedicated marketplace split webhook. It only confirms a payment after raw-body HMAC
 * verification AND server-to-server Paystack verification. It never credits a TES wallet,
 * releases funds, or initiates a transfer.
 */
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const cfg = providerConfig();
  if (!cfg) return new Response("Legacy Paystack webhook retired", { status: 200 });
  const raw = await req.text();
  if (!await verifyWebhookSignature(raw, req.headers.get("x-paystack-signature"), cfg.secretKey)) {
    return new Response("Unauthorized", { status: 401 });
  }
  let event: unknown;
  try { event = JSON.parse(raw); } catch { return new Response("Bad request", { status: 400 }); }
  const charge = parseChargeSuccess(event);
  if (!charge) return new Response("Ignored", { status: 200 });

  // Defensive companion to initialize-marketplace-payment: do not mark any marketplace
  // split as funded/settled while TES's delivery-conditional model is unsupported.
  // A future approved provider flow must implement its own verified settlement state machine.
  if (Deno.env.get("TES_MARKETPLACE_DIRECT_SPLIT_APPROVED") !== "true") {
    return new Response("Marketplace split checkout is disabled pending approved conditional settlement", { status: 200 });
  }

  const db = serviceClient();
  const { data: payment } = await db.from("payments").select("id,order_id,amount,currency,status,paystack_reference,payment_model,provider_verified_at")
    .eq("paystack_reference", charge.reference).eq("payment_model", "paystack_marketplace_split").maybeSingle();
  if (!payment) return new Response("Unknown reference", { status: 200 });
  if (payment.provider_verified_at) return new Response("Already processed", { status: 200 });

  try {
    const verified = await verifyTransaction(cfg, charge.reference);
    const amountMinor = Math.round(Number(payment.amount) * 100);
    if (verified.status !== "success" || verified.amountMinor !== amountMinor || verified.currency !== payment.currency.toUpperCase() ||
        !matchesIntent(charge, { amount_minor: amountMinor, currency: payment.currency })) {
      await db.from("payments").update({ status: "failed" }).eq("id", payment.id).neq("status", "settled");
      return new Response("Payment verification mismatch", { status: 200 });
    }

    const { error } = await db.from("payments").update({
      status: "processing",
      settled_at: new Date().toISOString(),
      provider_verified_at: new Date().toISOString(),
      provider_settlement_status: "pending"
    }).eq("id", payment.id).eq("status", "processing");
    if (error) throw error;

    // Order status is a workflow marker only. It does not mean TES has custody or has released funds.
    await db.from("orders").update({ status: "FUNDED" }).eq("id", payment.order_id).eq("status", "SUBMITTED");
    await db.from("payment_webhook_events").upsert({
      provider: "paystack", event_id: charge.providerEventId, reference: charge.reference, outcome: "marketplace_split_payment_verified"
    }, { onConflict: "provider,event_id", ignoreDuplicates: true });
    return new Response("OK", { status: 200 });
  } catch {
    console.error("Marketplace payment webhook verification failed");
    return new Response("Retry", { status: 500 });
  }
});
