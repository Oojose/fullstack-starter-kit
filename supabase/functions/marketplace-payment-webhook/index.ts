import { CORS_HEADERS } from "../_shared/cors.ts";

/** Retired Paystack split webhook. It deliberately performs no settlement or wallet mutation. */
const PAYSTACK_RETIRED_NOOP = true;
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: CORS_HEADERS });
  if (!PAYSTACK_RETIRED_NOOP) return new Response("Webhook disabled", { status: 503, headers: CORS_HEADERS });
  return new Response("Paystack marketplace split webhook retired", {
    status: 200, headers: { "Cache-Control": "no-store", ...CORS_HEADERS },
  });
});
