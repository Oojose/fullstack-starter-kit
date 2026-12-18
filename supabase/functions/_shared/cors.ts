/**
 * Browser CORS policy. User-facing browser calls are limited to the production app origin.
 * Set ALLOWED_ORIGIN explicitly for a separate environment; never fall back to wildcard access.
 * EscrowPay merchant API calls are server-to-server and must not be made from the browser.
 */
export const DEFAULT_PRODUCTION_ORIGIN = "https://fullstack-starter-kit-iwr4.vercel.app";

function isAllowedOrigin(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.origin === value && (parsed.protocol === "https:" || parsed.hostname === "localhost");
  } catch {
    return false;
  }
}

export function createCorsHeaders(getEnv: (key: string) => string | undefined): Record<string, string> {
  const configured = getEnv("ALLOWED_ORIGIN")?.trim();
  const origin = configured && configured !== "*" && isAllowedOrigin(configured)
    ? configured
    : DEFAULT_PRODUCTION_ORIGIN;

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

const denoEnv = (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env;
export const CORS_HEADERS = createCorsHeaders((key) => denoEnv?.get(key));
