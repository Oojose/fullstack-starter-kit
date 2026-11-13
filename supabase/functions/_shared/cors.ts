/**
 * CORS. Authentication here is a bearer token in the Authorization header (never a cookie), so a wildcard origin cannot be used for CSRF — but a browser
 * on any other site still shouldn't be invited to call these functions. Set the ALLOWED_ORIGIN secret to your production origin
 * (e.g. https://app.example.com) and only that origin gets a CORS grant. Unset = "*" (development and Lovable previews).
 * Provider webhooks and cron jobs are server-to-server and do not use CORS at all.
 */
export function createCorsHeaders(getEnv: (key: string) => string | undefined): Record<string, string> {
  const origin = getEnv("ALLOWED_ORIGIN")?.trim();
  return {
    "Access-Control-Allow-Origin": origin && origin !== "*" ? origin : "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    ...(origin && origin !== "*" ? { Vary: "Origin" } : {}),
  };
}

const denoEnv = (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env;
export const CORS_HEADERS = createCorsHeaders((key) => denoEnv?.get(key));
