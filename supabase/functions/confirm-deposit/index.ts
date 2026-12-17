import { CORS_HEADERS } from "../_shared/cors.ts";
import { jsonResponse } from "../_shared/client.ts";
// RETIRED_FAIL_CLOSED: this retired endpoint performs no provider or ledger mutation.

/**
 * Legacy internal-ledger order funding is retired. All new marketplace payments must use
 * the EscrowPay provider-held transaction flow; this endpoint remains as a fail-closed
 * compatibility response so stale clients cannot create an unbacked internal escrow balance.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  return jsonResponse({ error: "Legacy order funding is retired. Use the EscrowPay sandbox checkout on the order." }, 410);
});
