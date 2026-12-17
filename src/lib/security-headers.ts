/**
 * Security headers for every response from the app server. Pure and testable.
 *
 * CSP is sent as Content-Security-Policy-Report-Only first: the app uses inline hydration scripts, and enforcing a policy that was never
 * observed against the running site could blank it. Watch the browser console for "[Report Only]" violations on every screen, fix or allow
 * what is legitimate, then set ENFORCE_CSP = true. Everything else here is safe to enforce now.
 */
export const ENFORCE_CSP = false; // Keep the full application policy in report-only pending route-by-route hydration validation.

const SUPABASE = "https://*.supabase.co wss://*.supabase.co";
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'", // TanStack Start hydration; replace with nonces when enforcing strictly
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://*.supabase.co",
  "connect-src 'self' " + SUPABASE,
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "X-DNS-Prefetch-Control": "off",
  "X-Permitted-Cross-Domain-Policies": "none",
};

export function applySecurityHeaders(res: Response): Response {
  if (res.status === 101 || (res as unknown as { webSocket?: unknown }).webSocket) {
    return res; // protocol upgrades pass through untouched
  }

  const headers = new Headers(res.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }

  // Enforce clickjacking protection independently of the broader report-only CSP.
  headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  headers.set(
    ENFORCE_CSP ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
    CSP,
  );
  headers.delete("X-Powered-By");
  headers.delete("Server");

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
