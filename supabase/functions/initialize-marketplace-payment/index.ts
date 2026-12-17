import { CORS_HEADERS } from "../_shared/cors.ts";
// RETIRED_FAIL_CLOSED: this retired endpoint performs no provider or ledger mutation.

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return new Response(JSON.stringify({
    error: "Paystack marketplace checkout is retired. Use the approved EscrowPay marketplace checkout flow.",
    code: "PAYSTACK_RETIRED",
  }), { status: 410, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS_HEADERS } });
});
