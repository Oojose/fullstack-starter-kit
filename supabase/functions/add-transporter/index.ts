import { getCallerId, jsonResponse, errorResponse } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/**
 * Managed off-platform transporter accounts are intentionally disabled.
 * Only existing TES transporters can be saved in a user's private address book.
 * Bank-entry and automatic-payout flows require separate financial approval.
 */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    await getCallerId(req);
    return jsonResponse({ error: "Off-platform transporter account creation is disabled. Search for an existing TES transporter by their verified phone number." }, 409);
  } catch (error) {
    return errorResponse(error);
  }
});
