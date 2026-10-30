import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

/** Mirrors supabase/functions/_shared/geocoding.ts#GeocodingResult. */
export interface GeocodeCandidate { formattedAddress: string; latitude: number; longitude: number; city?: string }
export interface GeocodeResult {
  status: "ok" | "not_configured" | "not_found" | "ambiguous" | "provider_error";
  latitude?: number; longitude?: number; formattedAddress?: string; city?: string;
  candidates?: GeocodeCandidate[]; errorMessage?: string;
  /** True when the result is a district or city centre rather than a street address. */
  approximate?: boolean;
}

export const locationsRepository = {
  async geocode(address: string): Promise<GeocodeResult> {
    const q = address.trim();
    if (!q) return { status: "not_found" };
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("geocode-address", { body: { address: q, countryBias: "ng" } });
    if (error) throw new RepositoryError(error.message, "network");
    return data as GeocodeResult;
  },
};
