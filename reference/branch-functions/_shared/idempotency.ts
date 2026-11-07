import { serviceClient, getCallerId, jsonResponse } from "./client.ts";
import { CORS_HEADERS } from "./cors.ts";
import { decide, parseIdempotencyKey, sha256Hex, type SavedRequest } from "./idempotencyRules.ts";

/**
 * Makes an endpoint safe to retry. The browser sends `Idempotency-Key: <uuid>` — one per user action, the same key on every retry of that action. The first request
 * runs; if it succeeds its answer is saved, and any repeat with the same key gets that saved answer back (header `Idempotent-Replay: true`) instead of creating a second
 * order or taking a second payment. A repeat while the first is still running gets 409. Failed requests are forgotten, so the person can fix the problem and retry with the same key.
 * No key (an older client, a webhook) = the handler runs exactly as before.
 *
 *   Deno.serve(idempotent("create-order", async (req) => { ... }));
 */
export function idempotent(scope: string, handler: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    const key = parseIdempotencyKey(req.headers.get("Idempotency-Key"));
    if (req.method !== "POST" || !key) return handler(req);
    let userId: string;
    try { userId = await getCallerId(req); } catch { return handler(req); }   // not signed in: the handler gives the proper 401
    const db = serviceClient();
    const requestHash = await sha256Hex(await req.clone().text());
    const where = { user_id: userId, scope, key };

    const { error: insertError } = await db.from("idempotency_keys").insert({ ...where, request_hash: requestHash, state: "in_progress" });
    if (insertError) {
      if (insertError.code !== "23505") return handler(req);   // the table is unavailable: do not block the person's action
      const { data: row } = await db.from("idempotency_keys").select("request_hash, state, status, response, updated_at").match(where).maybeSingle();
      if (!row) return jsonResponse({ error: "Please try again." }, 409);   // it was just forgotten (a failed first attempt)
      const saved: SavedRequest = { requestHash: row.request_hash, state: row.state, status: row.status, updatedAt: row.updated_at };
      const d = decide(saved, requestHash, Date.now());
      if (d === "mismatch") return jsonResponse({ error: "This request key was already used for a different request." }, 422);
      if (d === "replay") return new Response(row.response ?? "{}", { status: row.status ?? 200, headers: { "Content-Type": "application/json", "Idempotent-Replay": "true", ...CORS_HEADERS } });
      if (d === "busy") return jsonResponse({ error: "This request is already being processed. Please wait a moment." }, 409);
      const { data: taken } = await db.from("idempotency_keys").update({ updated_at: new Date().toISOString() }).match(where).eq("updated_at", row.updated_at).select("key").maybeSingle();
      if (!taken) return jsonResponse({ error: "This request is already being processed. Please wait a moment." }, 409);   // someone else took it over first
    }

    let res: Response;
    try { res = await handler(req); }
    catch (e) { await db.from("idempotency_keys").delete().match(where); throw e; }
    if (res.status >= 200 && res.status < 300) {
      await db.from("idempotency_keys").update({ state: "done", status: res.status, response: await res.clone().text(), updated_at: new Date().toISOString() }).match(where);
    } else {
      await db.from("idempotency_keys").delete().match(where);   // a refusal (not enough money, invalid) can be retried with the same key once fixed
    }
    return res;
  };
}
