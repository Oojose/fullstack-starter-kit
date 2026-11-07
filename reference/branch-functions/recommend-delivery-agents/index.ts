import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { rankEligibleAgents } from "../_shared/dispatchEngine.ts";

/** Read-only: the seller asks "who would you suggest?" for a given vehicle. Returns eligible agents best-first with the numbers behind the ranking. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sellerId = await getCallerId(req);
    const { deliveryMode } = await req.json();
    if (!deliveryMode) throw new HttpError(400, "deliveryMode is required.");
    const db = serviceClient();
    const { data: sp } = await db.from("seller_profiles").select("pickup_city").eq("user_id", sellerId).maybeSingle();
    if (!sp?.pickup_city) return jsonResponse({ agents: [], reason: "Set your pickup location in Settings first." });
    const { ranked } = await rankEligibleAgents(db, { pickupCity: sp.pickup_city, vehicleMode: deliveryMode });
    return jsonResponse({ agents: ranked.slice(0, 8).map((r) => ({ agentId: r.agentId, name: r.name, rank: r.rank, score: r.score, rating: r.rating, completed: r.totalCompleted, failed: r.totalFailed, activeWorkload: r.activeWorkload })) });
  } catch (e) { return errorResponse(e); }
});
