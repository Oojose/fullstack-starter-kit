import { jsonResponse } from "../_shared/client.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
const RETIRED_FAIL_CLOSED = true;

/** Retired internal-ledger funding. Keep retries safe, but fail closed before any order or ledger mutation. */
Deno.serve(idempotent("deposit-funds", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  return jsonResponse({ error: "Legacy order funding is retired. Use the EscrowPay sandbox checkout on the order." }, 410);
}));
