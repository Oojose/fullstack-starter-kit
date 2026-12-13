import { providerConfig, verifyWebhookSignature } from "../_shared/paymentProvider.ts";
import { handleTransferEvent } from "../_shared/payoutWebhook.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";

/** Provider -> TES: transfer.success / transfer.failed / transfer.reversed. Deploy with --no-verify-jwt (config.toml sets verify_jwt = false); trust is the HMAC signature.
 *  The processing lives in _shared/payoutWebhook.ts so `payment-webhook` can handle the same events when Paystack's single webhook URL points there. NOT run against a live account. */
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const cfg = providerConfig(); if (!cfg) return new Response("Legacy Paystack webhook retired", { status: 200 });
  const raw = await req.text();
  if (!(await verifyWebhookSignature(raw, req.headers.get("x-paystack-signature"), cfg.secretKey))) { await reportSecurityEvent("webhook_signature_failed", { source: "payout-webhook", reason: "invalid signature" }); return new Response("Invalid signature", { status: 401 }); }
  let event; try { event = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }
  return await handleTransferEvent(event, cfg);
});
