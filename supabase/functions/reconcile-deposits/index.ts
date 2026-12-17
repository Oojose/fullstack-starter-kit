import { CORS_HEADERS } from "../_shared/cors.ts";
import { jsonResponse } from "../_shared/client.ts";
// RETIRED_FAIL_CLOSED: this retired endpoint performs no provider or ledger mutation.

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return jsonResponse({ error: "Legacy Paystack deposit reconciliation is retired. Historical records remain available for manual audit; no wallet balance will be credited.", code: "PAYSTACK_RETIRED" }, 410);
});
