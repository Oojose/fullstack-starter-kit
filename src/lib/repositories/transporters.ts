import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

export interface KnownTransporter {
  agentId: string; name: string; phone: string | null; nickname: string | null; managed: boolean; claimed: boolean; onApp: boolean; createdAt: string;
}
export interface TransporterLookup { agentId: string; name: string; onApp: boolean; alreadyKnown: boolean }
export interface OrderTransporterStatus { hasTransporter: boolean; agentId?: string; name?: string; managed?: boolean; claimed?: boolean }

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
/* eslint-disable @typescript-eslint/no-explicit-any */
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new RepositoryError(error.message, "business");
  return data as T;
}

/** A seller's or Sourcer's private list of existing TES transporters. */
export const transportersRepository = {
  async mine(): Promise<KnownTransporter[]> {
    const rows = await rpc<any[]>("my_transporters");
    return (rows ?? []).map((r) => ({ agentId: r.agent_id, name: r.name, phone: r.phone, nickname: r.nickname, managed: !!r.managed, claimed: !!r.claimed, onApp: !!r.on_app, createdAt: r.created_at }));
  },
  /** Is this number already a transporter on TES? Returns a first name only. */
  async find(phone: string): Promise<TransporterLookup | null> {
    const rows = await rpc<any[]>("find_transporter", { p_phone: phone });
    const r = rows?.[0];
    return r ? { agentId: r.agent_id, name: r.name, onApp: !!r.on_app, alreadyKnown: !!r.already_known } : null;
  },
  /** Add an existing, exact-match TES transporter to this person's private address book. */
  async add(input: { agentId: string; nickname?: string }): Promise<void> {
    await rpc("add_known_transporter", { p_agent: input.agentId, p_nickname: input.nickname ?? null });
  },
  async remove(agentId: string): Promise<void> { await rpc("remove_known_transporter", { p_agent: agentId }); },
  async setSourcingTransporter(requestId: string, agentId: string | null): Promise<void> { await rpc("set_sourcing_transporter", { p_request: requestId, p_agent: agentId }); },

  async status(orderId: string): Promise<OrderTransporterStatus> { return rpc("order_transporter_status", { p_order: orderId }); },
  async sourcingTransporter(requestId: string): Promise<{ chosen: boolean; agentId?: string; name?: string; onApp?: boolean }> { return rpc("sourcing_transporter", { p_request: requestId }); },
};
