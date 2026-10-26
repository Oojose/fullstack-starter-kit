import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import type { Seller } from "@/types/domain";
import { MOCK_SELLERS } from "@/lib/mock-data";
import * as mockDb from "@/lib/mock-db";

export interface PickupLocation { city: string; latitude: number | null; longitude: number | null }

export const sellersRepository = {
  /** Where this seller's deliveries start. Drives distance, fee, ETA and which agents are offered jobs. */
  async getPickup(): Promise<PickupLocation | null> {
    if (!isProductionMode) { const p = await mockDb.getSellerPickup(); return p ? { city: p.city, latitude: p.lat, longitude: p.lng } : null; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const { data, error } = await supabase.from("seller_profiles").select("pickup_city, pickup_latitude, pickup_longitude").eq("user_id", auth.user.id).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data?.pickup_city ? { city: data.pickup_city, latitude: data.pickup_latitude, longitude: data.pickup_longitude } : null;
  },

  async setPickup(loc: { city: string; latitude?: number; longitude?: number }): Promise<void> {
    if (!loc.city.trim()) throw new RepositoryError("A pickup city is required.", "validation");
    if (!isProductionMode) { await mockDb.setSellerPickup({ city: loc.city, lat: loc.latitude, lng: loc.longitude }); return; }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Sign in to change your pickup location.", "auth");
    // RLS (seller_profiles_update_own) limits this to the caller's own row.
    const { error } = await supabase.from("seller_profiles").update({ pickup_city: loc.city.trim(), pickup_latitude: loc.latitude ?? null, pickup_longitude: loc.longitude ?? null }).eq("user_id", auth.user.id);
    if (error) throw new RepositoryError(error.message, "network");
  },

  async list(): Promise<Seller[]> {
    if (!isProductionMode) return MOCK_SELLERS;
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("seller_profiles").select("*, profiles!inner(display_name, country)");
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
    if (!isProductionMode) return MOCK_SELLERS.find((s) => s.id === sellerId) ?? null;
    if (!supabase) throw notConfiguredError("Supabase");
    // Point query for a single seller.
    const { data, error } = await supabase.from("seller_profiles").select("*, profiles!inner(display_name, country)").eq("user_id", sellerId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    if (!data) return null;
    return {
      id: data.user_id, name: data.profiles.display_name, categories: data.categories ?? [],
      verificationStatus: data.verification_status, leadTimeDays: data.lead_time_days,
      onTimeRate: Number(data.on_time_rate), country: data.profiles.country ?? data.country ?? "",
      trustScore: Number(data.trust_score),
    };
  },
};
