import { CORS_HEADERS } from "../_shared/cors.ts";

// RETIRED_FAIL_CLOSED: the former TES wallet withdrawal and Paystack payout path is permanently disabled.
Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  return new Response(JSON.stringify({
    error: "TES wallet withdrawals are retired. No wallet balance or payout was changed.",
    code: "LEGACY_WITHDRAWAL_RETIRED",
  }), {
    status: 410,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
});
