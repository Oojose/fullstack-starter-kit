import { serviceClient, getCallerId, jsonResponse, errorResponse } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { loadWithdrawalLevel } from "../_shared/withdrawalLevel.ts";

/** "Where do I stand?" for the signed-in person: their withdrawal level, today's limit, what is left of it, and what would raise it.
 *  Uses the same helper as the withdrawal itself, so the screen cannot disagree with what is enforced. Read-only. NOT run against a live account. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const db = serviceClient();
    await enforceRateLimit(db, userId, "withdrawal_level", { limit: 30, windowMs: 60_000 }, "checking your withdrawal level");
    const level = await loadWithdrawalLevel(db, userId, "NGN");
    return jsonResponse({
      ok: true, currency: "NGN", tier: level.tier.tier, dailyLimitMinor: level.limits.dailyLimitMinor, remainingMinor: level.remainingMinor,
      next: level.tier.next,
    });
  } catch (e) { return errorResponse(e); }
});
