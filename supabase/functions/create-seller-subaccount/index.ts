import { CORS_HEADERS } from "../_shared/cors.ts";
// RETIRED_FAIL_CLOSED: this retired endpoint performs no provider or ledger mutation.

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return new Response(JSON.stringify({
    error: "Paystack seller subaccounts are retired. Configure a verified EscrowPay party payout account instead.",
    code: "PAYSTACK_RETIRED",
  }), { status: 410, headers: { "Content-Type": "application/json", ...CORS_HEADERS } });
});
