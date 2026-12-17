import { CORS_HEADERS } from "../_shared/cors.ts";
// RETIRED_FAIL_CLOSED: this retired endpoint performs no provider or ledger mutation.

/** Retired Paystack payout-account verification. EscrowPay participant and payout onboarding is authoritative. */
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return new Response(JSON.stringify({
    error: "Paystack payout-account verification is retired. Use EscrowPay payout-account onboarding.",
    code: "PAYSTACK_RETIRED",
  }), { status: 410, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS_HEADERS } });
});
