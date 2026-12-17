import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { isServiceRoleBearer } from "../_shared/requireServiceRole.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const base = "https://production-business-api.escrowpay.app/api/v1";
const headers = (key: string) => ({ Accept: "application/json", "X-API-Key": key });
const unwrap = (x: any) => x?.data && typeof x.data === "object" ? x.data : x;

async function alertOperators(db: ReturnType<typeof createClient>, eventId: string, alertType: string) {
  const { error } = await db.from("marketplace_provider_webhook_alerts").insert({ webhook_event_id: eventId, alert_type: alertType });
  if (error?.code === "23505") return;
  if (error) { console.error("escrowpay processor: operator alert could not be recorded"); return; }
  const { data: admins } = await db.from("profiles").select("id").eq("is_platform_admin", true);
  if (admins?.length) await db.from("notifications").insert(admins.map((admin) => ({
    user_id: admin.id, event_type: "escrowpay_webhook_dead_letter",
    title: "EscrowPay event requires review",
    body: "A verified provider event could not be reconciled and has been moved to the dead-letter queue. Review provider operations before taking action.",
  })));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !service) return json({ error: "Scheduler database configuration is not available" }, 503);
  const db = createClient(url, service);
  const serviceAuthorized = isServiceRoleBearer(req, service);
  const cron = req.headers.get("x-cron-secret") ?? "";
  const { data: cronAuthorized, error: cronError } = serviceAuthorized
    ? { data: true, error: null }
    : await db.rpc("verify_cron_secret", { p_secret: cron });
  if (cronError || cronAuthorized !== true) return json({ error: "Forbidden" }, 403);
  const apiKey = Deno.env.get("ESCROWPAY_API_KEY") ?? "";
  const secretKey = Deno.env.get("ESCROWPAY_SECRET_KEY") ?? "";
  const key = apiKey || secretKey;
  const credentialType = !key ? "missing" : key.startsWith("ep_test_sk_") ? "test" : key.startsWith("ep_live_sk_") ? "live" : "unrecognized";
  if (credentialType !== "test") return json({ error: "Sandbox provider configuration is not available", credentialType, apiKeyPresent: Boolean(apiKey), secretKeyPresent: Boolean(secretKey) }, 503);
  const contextRes = await fetch(base + "/credential-context", { headers: headers(key) });
  const context = unwrap(await contextRes.json().catch(() => ({})));
  if (!contextRes.ok || context.environment !== "test") return json({ error: "EscrowPay credential context is not confirmed as test" }, 503);

  const stats = { inboxProcessed: 0, inboxFailed: 0, dueReleases: 0, releasesLocked: 0, refundsAttempted: 0, refundsLocked: 0, failures: [] as string[] };
  // Recover abandoned claims after a worker crash, then select only events whose retry delay has elapsed.
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await db.from("marketplace_provider_webhook_events").update({
    processing_status: "received", next_attempt_at: new Date().toISOString(),
    last_error: "Recovered after processor lease expired.",
  }).eq("provider_name", "escrowpay").eq("processing_status", "processing").lt("last_attempt_at", staleBefore);

  const { data: inbox } = await db.from("marketplace_provider_webhook_events")
    .select("id,provider_transaction_id,attempt_count").eq("provider_name", "escrowpay")
    .eq("processing_status", "received").is("dead_lettered_at", null)
    .or("next_attempt_at.is.null,next_attempt_at.lte." + new Date().toISOString())
    .order("received_at", { ascending: true }).limit(50);

  for (const event of inbox ?? []) {
    const attempt = Number(event.attempt_count ?? 0) + 1;
    const { data: claim, error: claimError } = await db.from("marketplace_provider_webhook_events")
      .update({ processing_status: "processing", attempt_count: attempt, last_attempt_at: new Date().toISOString(), next_attempt_at: null, last_error: null })
      .eq("id", event.id).eq("processing_status", "received").select("id").maybeSingle();
    if (claimError || !claim) continue; // Another worker already claimed this event.
    try {
      const res = await fetch(base + "/transactions/" + encodeURIComponent(event.provider_transaction_id), { headers: headers(key) });
      const tx = unwrap(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error("provider transaction lookup failed");
      const { data: payment } = await db.from("payments").select("id,order_id,amount,currency")
        .eq("provider_name", "escrowpay").eq("provider_transaction_id", event.provider_transaction_id).maybeSingle();
      if (!payment) throw new Error("Payment mapping is not available yet.");
      const { data: order } = await db.from("orders").select("id,status,marketplace_resolution_status")
        .eq("id", payment.order_id).maybeSingle();
      const metadata = tx.metadata && typeof tx.metadata === "object" ? tx.metadata : {};
      const reference = String(tx.external_reference ?? metadata.tes_order_id ?? "");
      const expectedMinor = Math.round(Number(payment.amount) * 100);
      const actualMinor = Number(tx.amount_minor ?? 0);
      if (!order || (reference && reference !== payment.order_id) ||
          (Number.isSafeInteger(actualMinor) && actualMinor > 0 && actualMinor !== expectedMinor) ||
          String(tx.currency ?? "NGN").toUpperCase() !== String(payment.currency).toUpperCase()) {
        await db.from("marketplace_provider_webhook_events").update({
          processing_status: "dead_letter", dead_lettered_at: new Date().toISOString(),
          error_code: "transaction_mismatch", last_error: "Provider transaction did not match the recorded payment.",
          processed_at: new Date().toISOString(),
        }).eq("id", event.id);
        await alertOperators(db, event.id, "transaction_mismatch");
        stats.inboxFailed++;
        continue;
      }
      const funded = Number(tx.funded_minor ?? 0);
      const released = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refunded = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const held = Number(tx.escrow_held_minor ?? tx.available_minor ?? funded - released - refunded);
      const status = String(tx.status ?? "").toLowerCase();
      const hold = ["under_review","compliance_hold","administrative_hold","on_hold","held"].includes(status) ||
        tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      const valid = [funded,released,refunded,held].every(Number.isSafeInteger) && funded >= 0 && released >= 0 && refunded >= 0 && held >= 0 && released + refunded + held <= funded;
      if (!valid) throw new Error("provider balance fields inconsistent");
      const fullyReleased = funded > 0 && released >= funded - refunded;
      const fullyRefunded = funded > 0 && refunded >= funded - released;
      await db.from("payments").update({
        provider_last_status: status,
        provider_funded_amount: funded / 100,
        provider_released_amount: released / 100,
        provider_refunded_amount: refunded / 100,
        provider_funded_at: funded > 0 ? (tx.funded_at ?? new Date().toISOString()) : null,
        provider_released_at: fullyReleased ? (tx.released_at ?? new Date().toISOString()) : null,
        provider_refunded_at: fullyRefunded ? (tx.refunded_at ?? new Date().toISOString()) : null,
        provider_settlement_status: hold ? "pending" : fullyReleased ? "settled" : "pending",
        refund_status: fullyRefunded ? "succeeded" : refunded > 0 ? "processing" : "not_requested",
        provider_metadata: { last_reconciled_at: new Date().toISOString(), compliance_hold: hold, held_minor: held },
        ...(fullyReleased ? { status: "settled", settled_at: new Date().toISOString() } : fullyRefunded ? { status: "refunded" } : funded > 0 ? { status: "processing" } : {}),
      }).eq("id", payment.id);
      const { data: pendingOperations } = await db.from("marketplace_provider_operations")
        .select("id,operation,status,amount_minor,response_summary")
        .eq("payment_id", payment.id).in("status", ["processing", "unknown", "under_review"]).limit(50);
      for (const operation of pendingOperations ?? []) {
        const baseline = operation.response_summary && typeof operation.response_summary === "object"
          ? operation.response_summary as Record<string, unknown> : {};
        const baselineReleased = Number(baseline.baseline_released_minor ?? 0);
        const baselineRefunded = Number(baseline.baseline_refunded_minor ?? 0);
        const target = Number(operation.amount_minor ?? 0);
        const releaseDone = ["release", "partial_release"].includes(operation.operation) &&
          Number.isSafeInteger(released) && released >= baselineReleased + target;
        const refundDone = operation.operation === "refund" &&
          Number.isSafeInteger(refunded) && refunded >= baselineRefunded + target;
        const completed = releaseDone || refundDone;
        await db.from("marketplace_provider_operations").update({
          status: hold && !completed ? "under_review" : completed ? "succeeded" : operation.status === "under_review" ? "unknown" : operation.status,
          response_summary: { ...baseline, reconciled_released_minor: released, reconciled_refunded_minor: refunded, provider_status: status },
          ...(completed ? { completed_at: new Date().toISOString() } : {}),
          updated_at: new Date().toISOString(),
        }).eq("id", operation.id);
      }
      if (fullyRefunded) {
        await db.from("marketplace_refund_requests").update({
          status: "refunded", provider_reference: event.provider_transaction_id,
          provider_response: { provider_status: status, refunded_minor: refunded },
          completed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        }).eq("payment_id", payment.id).in("status", ["approved_for_provider_refund", "provider_pending"]);
      }
      if (!hold && status === "funded") {
        const { error: orderUpdateError } = await db.from("orders").update({ status: "FUNDED" }).eq("id", order.id).in("status", ["SUBMITTED","APPROVED"]);
        if (orderUpdateError) throw new Error("funded order status update failed");
      }
      if (fullyReleased) await db.from("orders").update({ status: "SETTLED", settled_at: new Date().toISOString(), settlement_reason: "provider_reconciled_release" }).eq("id", order.id).neq("status", "REFUNDED");
      if (fullyRefunded) await db.from("orders").update({ status: "REFUNDED", marketplace_resolution_status: "provider_refunded" }).eq("id", order.id);
      const { error: processedError } = await db.from("marketplace_provider_webhook_events").update({
        processing_status: "processed", processed_at: new Date().toISOString(),
        error_code: hold ? "compliance_hold" : null, last_error: null, next_attempt_at: null,
      }).eq("id", event.id);
      if (processedError) throw new Error("Could not mark provider event processed.");
      stats.inboxProcessed++;
    } catch {
      const exhausted = attempt >= 12;
      const delaySeconds = Math.min(6 * 60 * 60, 60 * (2 ** Math.min(attempt - 1, 8)));
      const nextAttempt = new Date(Date.now() + delaySeconds * 1000).toISOString();
      await db.from("marketplace_provider_webhook_events").update({
        processing_status: exhausted ? "dead_letter" : "received",
        dead_lettered_at: exhausted ? new Date().toISOString() : null,
        next_attempt_at: exhausted ? null : nextAttempt,
        last_error: "Provider event processing failed; reconciliation retry scheduled.",
        error_code: exhausted ? "retry_exhausted" : "processing_failed",
      }).eq("id", event.id);
      if (exhausted) await alertOperators(db, event.id, "retry_exhausted");
      stats.inboxFailed++;
      stats.failures.push(exhausted ? "A provider event was moved to the dead-letter queue." : "A provider event remains queued for retry.");
    }
  }

  const serviceHeaders = { Authorization: "Bearer " + service, apikey: service, "Content-Type": "application/json" };
  const { data: refunds } = await db.from("marketplace_refund_requests").select("id,order_id")
    .eq("status", "approved_for_provider_refund").order("requested_at", { ascending: true }).limit(25);
  for (const refund of refunds ?? []) {
    if (Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true" || Deno.env.get("ESCROWPAY_AUTOMATIC_REFUNDS_ENABLED") !== "true") {
      stats.refundsLocked++;
      continue;
    }
    const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
      method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "system_refund", orderId: refund.order_id }),
    });
    if (response.ok) stats.refundsAttempted++;
    else stats.failures.push("An approved refund remains pending provider review.");
  }

  const now = new Date().toISOString();
  const { data: due } = await db.from("orders").select("id").eq("status", "DELIVERED_PENDING_REVIEW")
    .not("receipt_confirmed_at", "is", null).lte("inspection_ends_at", now).limit(100);
  for (const order of due ?? []) {
    const { data: payment } = await db.from("payments").select("id,payment_model").eq("order_id", order.id)
      .eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace").maybeSingle();
    if (!payment) continue; // Never fall back to retired internal-wallet settlement.
    if (Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true" || Deno.env.get("ESCROWPAY_AUTOMATIC_RELEASE_ENABLED") !== "true") {
      stats.releasesLocked++;
      continue;
    }
    const response = await fetch(url + "/functions/v1/escrowpay-marketplace", {
      method: "POST", headers: serviceHeaders, body: JSON.stringify({ action: "system_release", orderId: order.id }),
    });
    if (response.ok) stats.dueReleases++;
    else stats.failures.push("A due provider release remains pending reconciliation.");
  }
  return json({ ok: true, environment: "test", ...stats });
});
