/**
 * Security headers for every response from the app server. Pure and testable.
 *
 * The policy is enforced for production responses. Inline scripts remain allowed only because TanStack Start currently emits hydration scripts; no wildcard script or connection sources are permitted.
 */
export const ENFORCE_CSP = true;

// EscrowPay checkout is a top-level hosted flow; its merchant API stays server-side.
export const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://lsiijedcrbutnelurynw.supabase.co; connect-src 'self' https://lsiijedcrbutnelurynw.supabase.co wss://lsiijedcrbutnelurynw.supabase.co; worker-src 'self' blob:; manifest-src 'self'; media-src 'self' blob: data:; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self' https://*.escrowpay.app; frame-ancestors 'none'; upgrade-insecure-requests";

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

  headers.set("Content-Security-Policy", CSP);
  headers.delete("Content-Security-Policy-Report-Only");
  headers.delete("X-Powered-By");
  headers.delete("Server");

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
