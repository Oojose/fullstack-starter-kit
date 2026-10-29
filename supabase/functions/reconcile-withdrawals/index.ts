import { serviceClient, jsonResponse, errorResponse } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, verifyTransfer } from "../_shared/paymentProvider.ts";
import { payoutReference, isStuck } from "../_shared/payout.ts";
import { applyOutcome } from "../_shared/payoutEngine.ts";

/** Cron (every ~10 min, header x-cron-secret). For every withdrawal still unresolved after the grace period, ASK the provider what happened:
 *  success -> complete; failed/reversed -> give the hold back; the provider has never heard of it (404) for over an hour -> give the hold back;
 *  still pending -> leave it. Never guesses. NOT run against a live account. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const secret = Deno.env.get("CRON_SECRET");
    if (!secret || req.headers.get("x-cron-secret") !== secret) return jsonResponse({ error: "Forbidden." }, 403);
    const cfg = providerConfig(); if (!cfg) return jsonResponse({ ok: true, checked: 0, note: "provider not configured" });
    const db = serviceClient(); const now = new Date();
    const { data: rows } = await db.from("withdrawal_requests").select("id, user_id, amount_minor, currency, status, requested_at, processed_at").in("status", ["requested", "processing"]).limit(100);
    let resolved = 0; const left: string[] = [];
    for (const w of rows ?? []) {
      if (!isStuck({ status: w.status, processedAt: w.processed_at, requestedAt: w.requested_at }, now, 2)) continue;
      try {
        const v = await verifyTransfer(cfg, payoutReference(w.id));
        if (v === null) { if (now.getTime() - new Date(w.requested_at).getTime() > 3_600_000) { await applyOutcome(db, w, "failed", "The transfer was never created with the provider."); resolved++; } else left.push(w.id); }
        else if (v.status === "success") { await applyOutcome(db, w, "success"); resolved++; }
        else if (["failed", "abandoned", "blocked", "rejected", "reversed"].includes(v.status)) { await applyOutcome(db, w, v.status === "reversed" ? "reversed" : "failed", "The bank or provider could not complete the transfer."); resolved++; }
        else left.push(w.id);                                                   // still pending at the provider
      } catch { left.push(w.id); }                                              // couldn't ask right now: try again next run
    }
    return jsonResponse({ ok: true, resolved, stillPending: left.length });
  } catch (e) { return errorResponse(e); }
});
