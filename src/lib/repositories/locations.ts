import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import { searchGazetteer } from "@/lib/demo-gazetteer";

/** Mirrors supabase/functions/_shared/geocoding.ts#GeocodingResult. */
export interface GeocodeCandidate { formattedAddress: string; latitude: number; longitude: number; city?: string }
export interface GeocodeResult {
  status: "ok" | "not_configured" | "not_found" | "ambiguous" | "provider_error";
  latitude?: number; longitude?: number; formattedAddress?: string; city?: string;
  candidates?: GeocodeCandidate[]; errorMessage?: string;
  /** Demo gazetteer results are district/city centres, not street addresses. */
  approximate?: boolean;
}

export const locationsRepository = {
  async geocode(address: string): Promise<GeocodeResult> {
    const q = address.trim();
    if (!q) return { status: "not_found" };
    if (!isProductionMode) {
      await new Promise((r) => setTimeout(r, 250));
      const hits = searchGazetteer(q);
      if (hits.length === 0) return { status: "not_found" };
      const toCand = (h: (typeof hits)[number]): GeocodeCandidate => ({ formattedAddress: `${h.name}, Nigeria`, latitude: h.lat, longitude: h.lng, city: h.city });
      if (hits.length === 1) { const c = toCand(hits[0]!); return { status: "ok", latitude: c.latitude, longitude: c.longitude, formattedAddress: c.formattedAddress, city: c.city, approximate: true }; }
      return { status: "ambiguous", candidates: hits.slice(0, 5).map(toCand), approximate: true };
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("geocode-address", { body: { address: q, countryBias: "ng" } });
    if (error) throw new RepositoryError(error.message, "network");
    return data as GeocodeResult;
  },
};
