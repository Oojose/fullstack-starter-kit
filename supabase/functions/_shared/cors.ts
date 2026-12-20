/** Restrict browser access to the production TES app. Provider callbacks are server-to-server. */
export const DEFAULT_PRODUCTION_ORIGIN = "https://fullstack-starter-kit-iwr4.vercel.app";

export function createCorsHeaders(getEnv: (key: string) => string | undefined): Record<string, string> {
  const configured = getEnv("ALLOWED_ORIGIN")?.trim();
  const valid = (value: string) => {
    try {
      const parsed = new URL(value);
      return parsed.origin === value && parsed.protocol === "https:";
    } catch {
      return false;
    }
  };
  const origin = configured && configured !== "*" && valid(configured)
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
