import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import type { AgentDeliveryProfile } from "@/types/domain";
import * as mockDb from "@/lib/mock-db";

/**
 * An agent's own delivery capability — registration-time "options" per your spec. A profile
 * self-update is safe to do directly against Postgres via RLS (agent_profiles_owner already
 * grants the owner full CRUD); no Edge Function needed, unlike order/deal mutations which
 * enforce a state machine.
 */
export type AgentCapability = "deal_broker" | "delivery";

export const agentProfileRepository = {
  /** What this agent does on TES: broker deals, deliver goods, or both (at least one). Turning delivery off stops job offers. */
  async getCapabilities(): Promise<AgentCapability[]> {
    if (!isProductionMode) return mockDb.getAgentCapabilities();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    const { data, error } = await supabase.from("agent_profiles").select("capabilities").eq("user_id", auth.user.id).single();
    if (error) throw new RepositoryError(error.message, "network");
    return data.capabilities as AgentCapability[];
  },
  async setCapabilities(caps: AgentCapability[]): Promise<AgentCapability[]> {
    if (!isProductionMode) return mockDb.setAgentCapabilities(caps);
    if (!supabase) throw notConfiguredError("Supabase");
    if (caps.length === 0) throw new RepositoryError("An agent needs at least one capability.", "validation");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    // The table's own check constraint also enforces "at least one, and only known values".
    const { error } = await supabase.from("agent_profiles").update({ capabilities: caps }).eq("user_id", auth.user.id);
    if (error) throw new RepositoryError(error.message, "validation");
    return caps;
  },

  async get(): Promise<AgentDeliveryProfile> {
    if (!isProductionMode) return mockDb.getAgentDeliveryProfile();
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    const { data, error } = await supabase.from("agent_profiles").select("vehicle_type, service_city, service_radius_km, is_available").eq("user_id", auth.user.id).single();
    if (error) throw new RepositoryError(error.message, "network");
    return { vehicleType: data.vehicle_type, serviceCity: data.service_city, serviceRadiusKm: Number(data.service_radius_km), isAvailable: data.is_available };
  },

  async update(patch: Partial<AgentDeliveryProfile>): Promise<AgentDeliveryProfile> {
    if (!isProductionMode) return mockDb.updateAgentDeliveryProfile(patch);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) throw new RepositoryError("Not signed in.", "auth");
    const { error } = await supabase.from("agent_profiles").update({
      vehicle_type: patch.vehicleType, service_city: patch.serviceCity, service_radius_km: patch.serviceRadiusKm, is_available: patch.isAvailable,
    }).eq("user_id", auth.user.id);
    if (error) throw new RepositoryError(error.message, "network");
    return this.get();
  },
};
