import { getCallerId, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/** Admin dispute decisions are applied to the saved EscrowPay payee transactions with AAL2 enforcement. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const authorization = req.headers.get("Authorization");
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!authorization || !url || !anon) throw new HttpError(503, "Sourcing dispute settlement is not configured.");
    const body = await req.json();
    if (typeof body.requestId !== "string" || typeof body.note !== "string") throw new HttpError(400, "requestId and note are required.");
    const response = await fetch(url + "/functions/v1/escrowpay-sourcing", {
      method: "POST",
      headers: { Authorization: authorization, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "resolve_dispute", requestId: body.requestId, sourcerPercent: body.sourcerPercent, note: body.note }),
    });
    const result = await response.json().catch(() => ({}));
    return new Response(JSON.stringify(result), { status: response.status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  } catch (error) {
    return errorResponse(error);
  }
});
