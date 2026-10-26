import { getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { geocodeAddress } from "../_shared/geocoding.ts";

/**
 * Auth-gated (not public) to avoid becoming a free geocoding proxy for anyone with the anon
 * key — geocoding API calls cost real money per request. Used by both the buyer's delivery
 * address (DepositControl) and the seller's pickup address (Settings → Pickup location).
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    await getCallerId(req); // must be signed in; result itself isn't scoped to the user
    const { address, countryBias } = await req.json();
    if (!address?.trim()) throw new HttpError(400, "address is required.");

    const result = await geocodeAddress(address, { countryBias });
    return jsonResponse(result);
  } catch (e) { return errorResponse(e); }
});
