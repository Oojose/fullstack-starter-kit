import { CORS_HEADERS } from "../_shared/cors.ts";

// RETIRED_FAIL_CLOSED: this legacy route is intentionally incapable of wallet or payout operations.
const RETIRED_RESPONSE = {
  error: "Legacy TES wallet withdrawals are retired. New marketplace payments and settlement are handled through EscrowPay.",
  code: "LEGACY_WITHDRAWAL_RETIRED",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  return new Response(JSON.stringify(RETIRED_RESPONSE), {
    status: 410,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
});
