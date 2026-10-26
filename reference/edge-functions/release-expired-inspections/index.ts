import { serviceClient, jsonResponse, errorResponse } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { evaluateRelease, isInspectionActive } from "../_shared/inspection.ts";
import { settleOrder } from "../_shared/settleOrder.ts";

/** Cron (~every 5 min). Does not depend on any browser being open. Releases ONLY orders whose buyer confirmed receipt,
 *  whose agreed inspection window has ended, with no dispute. Re-running is safe: execute_settlement allows one settlement per order. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const secret = Deno.env.get("CRON_SECRET");
    if (!secret || req.headers.get("x-cron-secret") !== secret) return jsonResponse({ error: "Forbidden." }, 403);
    const db = serviceClient(); const now = new Date();
    const { data: due } = await db.from("orders").select("*").eq("status", "DELIVERED_PENDING_REVIEW").not("receipt_confirmed_at", "is", null).lte("inspection_ends_at", now.toISOString()).limit(100);
    let released = 0; const failures: string[] = [];
    for (const o of due ?? []) {
      const reason = evaluateRelease({ status: o.status, receiptConfirmedAt: new Date(o.receipt_confirmed_at), inspectionActive: isInspectionActive({ buyerAgreedAt: o.inspection_buyer_agreed_at, sellerAgreedAt: o.inspection_seller_agreed_at }), inspectionEndsAt: new Date(o.inspection_ends_at), buyerReleasedEarly: false, now });
      if (reason !== "window_expired") continue;
      try { await settleOrder(o.id, reason, null); await db.from("scheduled_jobs").update({ status: "done" }).eq("idempotency_key", `inspection_release:${o.id}`); released++; }
      catch (e) { failures.push(`${o.id}: ${(e as Error).message}`); }
    }
    return jsonResponse({ ok: true, released, failures });
  } catch (e) { return errorResponse(e); }
});
