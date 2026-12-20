import { CORS_HEADERS } from "../_shared/cors.ts";

// RETIRED_FAIL_CLOSED: legacy Paystack webhook is disabled; all new marketplace payment events use EscrowPay.
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return new Response(JSON.stringify({
    error: "Paystack payment webhook is retired. No payment, wallet or ledger record was changed.",
    code: "LEGACY_PAYSTACK_WEBHOOK_RETIRED",
  }), {
    status: 410,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS_HEADERS },
  });
});
