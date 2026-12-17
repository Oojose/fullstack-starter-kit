import { CORS_HEADERS } from "../_shared/cors.ts";
import { jsonResponse } from "../_shared/client.ts";
// RETIRED_FAIL_CLOSED: this retired endpoint performs no provider or ledger mutation.

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return jsonResponse({ error: "TES wallet delivery-fee debits are retired. A separate EscrowPay delivery transaction is required; no wallet debit was made.", code: "WALLET_RETIRED" }, 410);
});
