// @ts-nocheck -- Deno edge-function module, type-checked by Deno, not the web app
/**
 * Geocoding adapter. Real implementation against Google Maps Geocoding API — not a stub that
 * pretends to work. It needs GOOGLE_MAPS_API_KEY to actually call out; without it, every
 * function returns a typed "not configured" result instead of silently returning fake
 * coordinates. Per your instruction: "once connected, it will go live immediately" — the
 * fetch call, request shape, and response parsing are all real and complete. The only missing
 * piece is the key itself (`supabase secrets set GOOGLE_MAPS_API_KEY=...`).
 *
 * Provider choice: Google Maps Geocoding API. Swappable — nothing outside this file knows
 * which provider is behind GeocodingResult, so switching to Mapbox/HERE/etc. later only
 * touches this file.
 */

export interface GeocodingResult {
  status: "ok" | "not_configured" | "not_found" | "ambiguous" | "provider_error";
  latitude?: number;
  longitude?: number;
  formattedAddress?: string;
  city?: string;
  /** Present only when status is "ambiguous" — caller should ask the person to pick one. */
  candidates?: { formattedAddress: string; latitude: number; longitude: number }[];
  errorMessage?: string;
}

const GOOGLE_GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";

export async function geocodeAddress(address: string, opts?: { countryBias?: string }): Promise<GeocodingResult> {
  const apiKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
  if (!apiKey) return { status: "not_configured", errorMessage: "GOOGLE_MAPS_API_KEY is not set." };
  if (!address?.trim()) return { status: "not_found", errorMessage: "No address provided." };

  const params = new URLSearchParams({ address, key: apiKey });
  if (opts?.countryBias) params.set("region", opts.countryBias);

  let res: Response;
  try {
    res = await fetch(`${GOOGLE_GEOCODE_URL}?${params.toString()}`);
  } catch (e) {
    return { status: "provider_error", errorMessage: `Geocoding request failed: ${(e as Error).message}` };
  }
  if (!res.ok) return { status: "provider_error", errorMessage: `Geocoding provider returned HTTP ${res.status}.` };

  const body = await res.json();
  if (body.status === "ZERO_RESULTS") return { status: "not_found" };
  if (body.status !== "OK") return { status: "provider_error", errorMessage: `Geocoding provider status: ${body.status}` };

  const results = body.results as Array<{ formatted_address: string; geometry: { location: { lat: number; lng: number } }; address_components: { long_name: string; types: string[] }[] }>;
  if (results.length > 1) {
    return {
      status: "ambiguous",
      candidates: results.slice(0, 5).map((r) => ({ formattedAddress: r.formatted_address, latitude: r.geometry.location.lat, longitude: r.geometry.location.lng })),
    };
  }

  const r = results[0];
  const cityComponent = r.address_components.find((c) => c.types.includes("locality") || c.types.includes("administrative_area_level_2"));
  return { status: "ok", latitude: r.geometry.location.lat, longitude: r.geometry.location.lng, formattedAddress: r.formatted_address, city: cityComponent?.long_name };
}

/** Reverse geocoding — used when an agent/buyer shares a raw lat/lng (e.g. device GPS) and TES
 *  needs a human-readable city/address for it. Same configured/not-configured contract. */
export async function reverseGeocode(latitude: number, longitude: number): Promise<GeocodingResult> {
  const apiKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
  if (!apiKey) return { status: "not_configured", errorMessage: "GOOGLE_MAPS_API_KEY is not set." };

  const params = new URLSearchParams({ latlng: `${latitude},${longitude}`, key: apiKey });
  let res: Response;
  try {
    res = await fetch(`${GOOGLE_GEOCODE_URL}?${params.toString()}`);
  } catch (e) {
    return { status: "provider_error", errorMessage: `Reverse geocoding request failed: ${(e as Error).message}` };
  }
  if (!res.ok) return { status: "provider_error", errorMessage: `Geocoding provider returned HTTP ${res.status}.` };

  const body = await res.json();
  if (body.status === "ZERO_RESULTS") return { status: "not_found" };
  if (body.status !== "OK") return { status: "provider_error", errorMessage: `Geocoding provider status: ${body.status}` };

  const r = body.results[0];
  const cityComponent = r.address_components.find((c: { types: string[] }) => c.types.includes("locality"));
  return { status: "ok", latitude, longitude, formattedAddress: r.formatted_address, city: cityComponent?.long_name };
}
