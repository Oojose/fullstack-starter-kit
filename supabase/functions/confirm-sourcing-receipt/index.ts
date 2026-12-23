import { getCallerId, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/** Receipt confirmation triggers EscrowPay payee releases and the unused-budget refund. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const authorization = req.headers.get("Authorization");
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!authorization || !url || !anon) throw new HttpError(503, "Sourcing settlement is not configured.");
    const body = await req.json();
    if (typeof body.requestId !== "string") throw new HttpError(400, "requestId is required.");
    const response = await fetch(url + "/functions/v1/escrowpay-sourcing", {
      method: "POST",
      headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify(body.dispute ? { action: "open_dispute", requestId: body.requestId, reason: body.reason } : { action: "confirm_receipt", requestId: body.requestId }),
    });
    const result = await response.json().catch(() => ({}));
    return new Response(JSON.stringify(result), { status: response.status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  } catch (error) {
    return errorResponse(error);
  }
});
