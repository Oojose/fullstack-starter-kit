// @ts-nocheck -- Deno module; type-checked by Deno
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { CORS_HEADERS } from "./cors.ts";

/**
 * Two clients, two trust levels:
 * - `authedClient(req)` runs AS the calling user (forwards their JWT) so RLS still applies —
 *   used to read data the way the user is allowed to see it.
 * - `serviceClient()` uses the service-role key, bypasses RLS, and is the ONLY thing allowed
 *   to write orders/payments/deals/events/audit/notifications. It must never be reachable
 *   from the browser — it only exists inside this Edge Function runtime.
 */
export function authedClient(req: Request) {
  const authHeader = req.headers.get("Authorization") ?? "";
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } }
  );
}

export function serviceClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );
}

export async function getCallerId(req: Request): Promise<string> {
  const client = authedClient(req);
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new HttpError(401, "Not authenticated.");
  return data.user.id;
}

/** For internal/scheduled functions: only a caller holding the service-role key may run them. Without this check a function that has no
 *  other guard is reachable by ANYONE who knows the public anon key (platform JWT verification accepts it). Constant-time compare. */
export function requireServiceRole(req: Request, what = "This job") {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const expected = new TextEncoder().encode(`Bearer ${key ?? ""}`), got = new TextEncoder().encode(req.headers.get("Authorization") ?? "");
  let diff = expected.length ^ got.length;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ (got[i] ?? 0);
  if (!key || diff !== 0) throw new HttpError(401, `${what} can only be run by the platform.`);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return jsonResponse({ error: e.message }, e.status);
  console.error(e); // structural error only — never log tokens/secrets, per §31
  return jsonResponse({ error: "Something went wrong processing this request." }, 500);
}
