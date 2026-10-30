import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Seller } from "@/types/domain";

export interface PickupLocation { city: string; latitude: number | null; longitude: number | null }

/** Explicit list: select("*") would request the protected pickup coordinates and fail. Never add pickup_latitude / pickup_longitude here. */
const SELLER_COLUMNS = "user_id, business_name, categories, country, lead_time_days, verification_status, on_time_rate, trust_score, description, offerings, pickup_city, profiles!inner(display_name, country)";

export const sellersRepository = {
  /** Where this seller's deliveries start. Drives distance, fee, ETA and which agents are offered jobs. */
  async getPickup(): Promise<PickupLocation | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    // Exact coordinates are not readable from the table (column privilege); a seller reads only their own through my_pickup().
    const { data, error } = await supabase.rpc("my_pickup");
    if (error) throw new RepositoryError(error.message, "network");
    const row = (Array.isArray(data) ? data[0] : data) as { pickup_city: string | null; pickup_latitude: number | null; pickup_longitude: number | null } | undefined;
    return row?.pickup_city ? { city: row.pickup_city, latitude: row.pickup_latitude, longitude: row.pickup_longitude } : null;
  },

  async setPickup(loc: { city: string; latitude?: number; longitude?: number }): Promise<void> {
    if (!loc.city.trim()) throw new RepositoryError("A pickup city is required.", "validation");
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Sign in to change your pickup location.", "auth");
    // RLS (seller_profiles_update_own) limits this to the caller's own row.
    const { error } = await supabase.from("seller_profiles").update({ pickup_city: loc.city.trim(), pickup_latitude: loc.latitude ?? null, pickup_longitude: loc.longitude ?? null }).eq("user_id", auth.user.id);
    if (error) throw new RepositoryError(error.message, "network");
  },

  /** What this seller sells: catalogue categories plus anything they add in their own words. */
  async getCatalog(): Promise<{ categories: string[]; offerings: string[] }> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return { categories: [], offerings: [] };
    const { data, error } = await supabase.from("seller_profiles").select("categories, offerings").eq("user_id", auth.user.id).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return { categories: data?.categories ?? [], offerings: data?.offerings ?? [] };
  },

  async saveCatalog(input: { categories: string[]; offerings: string[] }): Promise<void> {
    if (input.categories.length === 0) throw new RepositoryError("Choose at least one category.", "validation");
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.rpc("save_seller_catalog", { p_categories: input.categories, p_offerings: input.offerings });
    if (error) throw new RepositoryError(error.message, "business");
  },

  async list(): Promise<Seller[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("seller_profiles").select(SELLER_COLUMNS);
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({
      id: r.user_id, name: r.profiles.display_name, categories: r.categories ?? [],
      verificationStatus: r.verification_status, leadTimeDays: r.lead_time_days,
      onTimeRate: Number(r.on_time_rate), country: r.profiles.country ?? r.country ?? "",
      trustScore: Number(r.trust_score),
    }));
  },

  async get(sellerId: string): Promise<Seller | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    // Point query for a single seller.
    const { data, error } = await supabase.from("seller_profiles").select(SELLER_COLUMNS).eq("user_id", sellerId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    if (!data) return null;
    return {
      id: data.user_id, name: (data.profiles as any)?.display_name, categories: data.categories ?? [],
      verificationStatus: data.verification_status, leadTimeDays: data.lead_time_days,
      onTimeRate: Number(data.on_time_rate), country: (data.profiles as any)?.country ?? data.country ?? "",
      trustScore: Number(data.trust_score),
    };
  },
};
