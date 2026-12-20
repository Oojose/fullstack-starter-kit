import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { CORS_HEADERS } from "./cors.ts";
import { isServiceRoleBearer, timingSafeEqual } from "./requireServiceRole.ts";
export { timingSafeEqual };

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

export async function resolveCallerId(auth: {
  getUser: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>;
}): Promise<string> {
  const { data, error } = await auth.getUser();
  if (error || !data.user) throw new HttpError(401, "Not authenticated.");
  return data.user.id;
}

export async function getCallerId(req: Request): Promise<string> {
  return resolveCallerId(authedClient(req).auth);
}

/** For internal/scheduled functions: only a caller holding the service-role key may run them. */
export function requireServiceRole(req: Request, what = "This job") {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!isServiceRoleBearer(req, key)) throw new HttpError(401, `${what} can only be run by the platform.`);
}

/** For cron-driven functions that authenticate with the shared CRON_SECRET (header `x-cron-secret`). Fails closed when the secret is not set. */
export function requireCronSecret(req: Request, what = "This job") {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || !timingSafeEqual(secret, req.headers.get("x-cron-secret") ?? "")) throw new HttpError(403, `${what} can only be run by the scheduler.`);
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return jsonResponse(e.code ? { error: e.message, code: e.code } : { error: e.message }, e.status);
  console.error(e); // structural error only — never log tokens/secrets, per §31
  return jsonResponse({ error: "Something went wrong processing this request." }, 500);
}
