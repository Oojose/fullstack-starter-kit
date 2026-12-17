import { CORS_HEADERS } from "../_shared/cors.ts";
import { jsonResponse } from "../_shared/client.ts";
const RETIRED_FAIL_CLOSED = true;

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  return jsonResponse({ error: "Paystack top-ups are retired. Do not send funds to a legacy TES virtual account.", code: "PAYSTACK_RETIRED" }, 410);
});
