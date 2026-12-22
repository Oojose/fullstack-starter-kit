import { getCallerId, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/** Compatibility entry point: quote approval now creates separate EscrowPay payee checkouts. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const authorization = req.headers.get("Authorization");
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!authorization || !url || !anon) throw new HttpError(503, "Sourcing checkout is not configured.");
    const body = await req.json();
    if (typeof body.requestId !== "string" || typeof body.quoteId !== "string") {
      throw new HttpError(400, "requestId and quoteId are required.");
    }
    const response = await fetch(url + "/functions/v1/escrowpay-sourcing", {
      method: "POST",
      headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_checkout", requestId: body.requestId, quoteId: body.quoteId }),
    });
    const result = await response.json().catch(() => ({}));
    return new Response(JSON.stringify(result), {
      status: response.status,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  } catch (error) {
    return errorResponse(error);
  }
});
