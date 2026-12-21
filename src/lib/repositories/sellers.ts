import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Seller } from "@/types/domain";

export interface PickupLocation { city: string; latitude: number | null; longitude: number | null }

async function ensureSellerProfile() {
  if (!supabase) throw notConfiguredError("Supabase");
  const { error } = await supabase.rpc("ensure_seller_profile");
  if (error) throw new RepositoryError(error.message, "business");
}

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
    // Create the caller's own seller row on first explicit setup; the RPC checks their seller role.
    await ensureSellerProfile();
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
    await ensureSellerProfile();
    const { error } = await supabase.rpc("save_seller_catalog", { p_categories: input.categories, p_offerings: input.offerings });
    if (error) throw new RepositoryError(error.message, "business");
  },


  /** One seller's storefront card, by id. The database returns it only for a single id (never a list) and never includes the pickup coordinates. */
  async get(sellerId: string): Promise<Seller | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.rpc("seller_card", { p_id: sellerId });
    if (error) throw new RepositoryError(/too fast/i.test(error.message) ? error.message : "We couldn't load this seller. Try again.", "network");
    if (!data) return null;
    const c = data as Record<string, any>;
    return {
      id: c.user_id, name: c.display_name, categories: c.categories ?? [],
      verificationStatus: c.verification_status, leadTimeDays: c.lead_time_days,
      onTimeRate: Number(c.on_time_rate), country: c.profile_country ?? c.country ?? "",
      trustScore: Number(c.trust_score),
    };
  },
};
