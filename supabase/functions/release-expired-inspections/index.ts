import { serviceClient, jsonResponse, errorResponse, requireCronSecret } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { evaluateRelease, isInspectionActive } from "../_shared/inspection.ts";
import { settleOrder } from "../_shared/settleOrder.ts";

/** Cron (~every 5 min). Does not depend on any browser being open. Releases ONLY orders whose buyer confirmed receipt,
 *  whose agreed inspection window has ended, with no dispute. Re-running is safe: execute_settlement allows one settlement per order. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    requireCronSecret(req, "This job");
    const db = serviceClient(); const now = new Date();
    const { data: due } = await db.from("orders").select("*").eq("status", "DELIVERED_PENDING_REVIEW").not("receipt_confirmed_at", "is", null).lte("inspection_ends_at", now.toISOString()).limit(100);
    const dueIds = (due ?? []).map((o: { id: string }) => o.id);
    const { data: providerPayments } = dueIds.length
      ? await db.from("payments").select("order_id").in("order_id", dueIds).in("payment_model", ["escrowpay_marketplace", "paystack_marketplace_split"])
      : { data: [] };
    const providerOrderIds = new Set((providerPayments ?? []).map((p: { order_id: string }) => p.order_id));
    let released = 0; const failures: string[] = [];
    for (const o of due ?? []) {
      // Provider-held escrow is released only through EscrowPay after the provider confirms the
      // transaction is funded, no hold exists, receipt was confirmed, and the inspection window ended.
      if (providerOrderIds.has(o.id)) {
        const base = Deno.env.get("SUPABASE_URL");
        const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
        if (!base || !serviceKey) { failures.push(`${o.id}: platform credentials unavailable`); continue; }
        try {
          const response = await fetch(`${base}/functions/v1/escrowpay-marketplace`, {
            method: "POST",
            headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": "application/json" },
            body: JSON.stringify({ action: "system_release", orderId: o.id }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) failures.push(`${o.id}: ${String(result.error ?? "provider release not confirmed")}`);
          else released++;
        } catch {
          failures.push(`${o.id}: provider release outcome unknown; reconciliation required`);
        }
        continue;
      }
      const reason = evaluateRelease({ status: o.status, receiptConfirmedAt: new Date(o.receipt_confirmed_at), inspectionActive: isInspectionActive({ buyerAgreedAt: o.inspection_buyer_agreed_at, sellerAgreedAt: o.inspection_seller_agreed_at }), inspectionEndsAt: new Date(o.inspection_ends_at), buyerReleasedEarly: false, now });
      if (reason !== "window_expired") continue;
      try { await settleOrder(o.id, reason, null); await db.from("scheduled_jobs").update({ status: "done" }).eq("idempotency_key", `inspection_release:${o.id}`); released++; }
      catch (e) { failures.push(`${o.id}: ${(e as Error).message}`); }
    }
    return jsonResponse({ ok: true, released, failures });
  } catch (e) { return errorResponse(e); }
});
