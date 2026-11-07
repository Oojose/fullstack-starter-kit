import { getCallerId, serviceClient, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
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
    const userId = await getCallerId(req); // must be signed in; result itself isn't scoped to the user
    await enforceRateLimit(serviceClient(), userId, "geocode", { limit: 30, windowMs: 60_000 }, "searching addresses");   // each call costs money
    const { address, countryBias } = await req.json();
    if (typeof address !== "string" || !address.trim()) throw new HttpError(400, "address is required.");
    if (address.length > 300) throw new HttpError(400, "That address is too long.");

    const result = await geocodeAddress(address, { countryBias });
    return jsonResponse(result);
  } catch (e) { return errorResponse(e); }
});
