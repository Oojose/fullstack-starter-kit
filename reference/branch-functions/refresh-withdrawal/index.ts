import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { providerConfig } from "../_shared/paymentProvider.ts";
import { settleWithProvider } from "../_shared/withdrawalSettle.ts";

/** Customer -> TES: "what is the real status of MY withdrawal right now?" Asks the payment provider (never trusts the browser), applies a confirmed
 *  result exactly once through the same ledger path as the webhook, and returns the status. Lets the screen show a completed payout within
 *  seconds instead of waiting for the next scheduled reconciliation. Cannot change anything the provider hasn't confirmed. NOT run against a live account. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const { withdrawalId } = await req.json().catch(() => ({}));
    if (typeof withdrawalId !== "string" || !withdrawalId) throw new HttpError(400, "withdrawalId is required.");
    const db = serviceClient();
    await enforceRateLimit(db, userId, "withdrawal_refresh", { limit: 60, windowMs: 60_000 }, "checking withdrawal status");
    const { data: w } = await db.from("withdrawal_requests").select("id, user_id, amount_minor, currency, status, failure_reason").eq("id", withdrawalId).eq("user_id", userId).maybeSingle();
    if (!w) throw new HttpError(404, "Withdrawal not found.");
    const cfg = providerConfig();
    if (cfg && (w.status === "requested" || w.status === "processing")) await settleWithProvider(db, cfg, w);
    const { data: now } = await db.from("withdrawal_requests").select("status, failure_reason, completed_at").eq("id", withdrawalId).eq("user_id", userId).single();
    return jsonResponse({ ok: true, status: now?.status ?? w.status, reason: now?.failure_reason ?? null, completedAt: now?.completed_at ?? null });
  } catch (e) { return errorResponse(e); }
});
