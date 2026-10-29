// @ts-nocheck -- Deno edge-function module, type-checked by Deno, not the web app
/**
 * Road-routing adapter — real Google Maps Directions API call, same "complete code, needs only
 * a key" contract as geocoding.ts. Falls back to the haversine estimate (delivery.ts) when not
 * configured — unlike geocoding, routing has a reasonable non-fake fallback (straight-line
 * distance scaled by an assumed road-indirectness factor), so degraded-but-honest service is
 * possible without the API; it's clearly labeled as an estimate either way.
 */
import { haversineKm } from "./delivery.ts";

export interface RoutingResult {
  status: "ok" | "estimated" | "not_configured" | "no_route" | "provider_error";
  distanceKm: number;
  durationMinutes?: number; // only present for status "ok" — real traffic-aware duration
  polyline?: string; // encoded route polyline, for map display
  errorMessage?: string;
}

/** Real routes are longer than straight-line distance; this scales the haversine fallback so
 *  it's not misleadingly optimistic when the routing API isn't configured. Calibrated loosely
 *  against typical urban road networks — a real route is the only way to know the true figure. */
const ROAD_INDIRECTNESS_FACTOR = 1.35;

const GOOGLE_DIRECTIONS_URL = "https://maps.googleapis.com/maps/api/directions/json";

export async function getRoute(opts: {
  originLat: number; originLng: number; destLat: number; destLng: number; mode?: "driving" | "bicycling" | "walking";
}): Promise<RoutingResult> {
  const apiKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
  const fallback: RoutingResult = {
    status: "estimated",
    distanceKm: Math.round(haversineKm(opts.originLat, opts.originLng, opts.destLat, opts.destLng) * ROAD_INDIRECTNESS_FACTOR * 10) / 10,
  };
  if (!apiKey) return { ...fallback, status: "not_configured" };

  const params = new URLSearchParams({
    origin: `${opts.originLat},${opts.originLng}`, destination: `${opts.destLat},${opts.destLng}`,
    mode: opts.mode ?? "driving", key: apiKey,
  });

  let res: Response;
  try {
    res = await fetch(`${GOOGLE_DIRECTIONS_URL}?${params.toString()}`);
  } catch (e) {
    return { ...fallback, status: "provider_error", errorMessage: `Routing request failed: ${(e as Error).message}` };
  }
  if (!res.ok) return { ...fallback, status: "provider_error", errorMessage: `Routing provider returned HTTP ${res.status}.` };

  const body = await res.json();
  if (body.status === "ZERO_RESULTS") return { ...fallback, status: "no_route" };
  if (body.status !== "OK") return { ...fallback, status: "provider_error", errorMessage: `Routing provider status: ${body.status}` };

  const leg = body.routes[0]?.legs?.[0];
  if (!leg) return { ...fallback, status: "no_route" };

  return {
    status: "ok",
    distanceKm: Math.round((leg.distance.value / 1000) * 10) / 10,
    durationMinutes: Math.round(leg.duration.value / 60),
    polyline: body.routes[0].overview_polyline?.points,
  };
}
