import { serviceClient, jsonResponse, errorResponse, requireCronSecret } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { failedSignInBursts, FAILED_SIGN_IN_WINDOW_MS } from "../_shared/securityAlerts.ts";
import { reportSecurityEvent } from "../_shared/securityEvents.ts";

/** Cron (~every 5 min). Turns bursts of wrong passwords on one account into one security event each, then marks those attempts reported
 *  so the same burst is never reported twice. Re-running is safe. Needs the Auth hook from 20261106140000_failed_sign_in_alerts.sql. */
const MAX_REPORTS_PER_RUN = 20;
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    requireCronSecret(req, "This job");
    const db = serviceClient(); const now = Date.now();
    const since = new Date(now - FAILED_SIGN_IN_WINDOW_MS).toISOString();
    const { data, error } = await db.from("failed_sign_in_attempts").select("id, user_id, at").is("reported_at", null).gte("at", since).limit(5000);
    if (error) throw error;
    const rows = data ?? [];
    const bursts = failedSignInBursts(rows.map((r) => ({ userId: r.user_id as string, atMs: new Date(r.at as string).getTime() })), now).slice(0, MAX_REPORTS_PER_RUN);
    for (const b of bursts) {
      await reportSecurityEvent("repeated_failed_sign_ins", { count: b.count, user_id: b.userId });    // user_id stays in the database; chat messages show only safe keys
      const ids = rows.filter((r) => r.user_id === b.userId).map((r) => r.id as number);
      await db.from("failed_sign_in_attempts").update({ reported_at: new Date().toISOString() }).in("id", ids);
    }
    await db.from("failed_sign_in_attempts").delete().lt("at", new Date(now - 2 * 86_400_000).toISOString());   // keep two days
    return jsonResponse({ ok: true, reported: bursts.length });
  } catch (e) { return errorResponse(e); }
});
