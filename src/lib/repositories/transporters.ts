import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import { invokeFn } from "./invoke";

export interface KnownTransporter {
  agentId: string; name: string; phone: string | null; nickname: string | null; managed: boolean; claimed: boolean; onApp: boolean; autoPayout: boolean;
  bankName: string | null; accountLast4: string | null; hasPayout: boolean; createdAt: string;
}
export interface TransporterLookup { agentId: string; name: string; onApp: boolean; alreadyKnown: boolean }
export interface AddedTransporter { agentId: string; name: string; onApp: boolean; created: boolean; inviteLink: string | null }
export interface OrderPayoutInfo {
  hasTransporter: boolean; agentId?: string; name?: string; managed?: boolean; claimed?: boolean; canEnterPayout?: boolean; hasPayout?: boolean;
  bankName?: string | null; accountLast4?: string | null; autoPayout?: boolean; orderStatus?: string; payoutStatus?: string | null; payoutNote?: string | null;
}

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }
/* eslint-disable @typescript-eslint/no-explicit-any */
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new RepositoryError(error.message, "business");
  return data as T;
}

/** A seller's or Sourcer's own list of transporters they know — on TES or not — and everything about paying them. */
export const transportersRepository = {
  async mine(): Promise<KnownTransporter[]> {
    const rows = await rpc<any[]>("my_transporters");
    return (rows ?? []).map((r) => ({ agentId: r.agent_id, name: r.name, phone: r.phone, nickname: r.nickname, managed: !!r.managed, claimed: !!r.claimed, onApp: !!r.on_app, autoPayout: !!r.auto_payout, bankName: r.bank_name, accountLast4: r.account_last4 || null, hasPayout: !!r.has_payout, createdAt: r.created_at }));
  },
  /** Is this number already a transporter on TES? Returns a first name only. */
  async find(phone: string): Promise<TransporterLookup | null> {
    const rows = await rpc<any[]>("find_transporter", { p_phone: phone });
    const r = rows?.[0];
    return r ? { agentId: r.agent_id, name: r.name, onApp: !!r.on_app, alreadyKnown: !!r.already_known } : null;
  },
  /** Add by name + phone. If they're not on TES, TES generates an account for them. */
  async add(input: { name: string; phone: string; nickname?: string }): Promise<AddedTransporter> {
    return invokeFn<AddedTransporter>("add-transporter", { ...input });
  },
  async remove(agentId: string): Promise<void> { await rpc("remove_known_transporter", { p_agent: agentId }); },
  async setSourcingTransporter(requestId: string, agentId: string | null): Promise<void> { await rpc("set_sourcing_transporter", { p_request: requestId, p_agent: agentId }); },

  async payoutInfo(orderId: string): Promise<OrderPayoutInfo> { return rpc<OrderPayoutInfo>("order_transporter_payout", { p_order: orderId }); },
  /** Buyer or seller enters the transporter's bank account; the bank confirms the holder's name before it is saved. */
  async setPayout(orderId: string, bankCode: string, accountNumber: string): Promise<{ bankName: string; accountLast4: string; holder: string }> {
    return invokeFn("set-transporter-payout", { orderId, bankCode, accountNumber });
  },
  /** The transporter, after signing in with their phone number: take over the generated account. */
  async managedState(): Promise<{ managed: boolean; claimed: boolean; hasPayout: boolean }> { return rpc("my_managed_state"); },
  async sourcingTransporter(requestId: string): Promise<{ chosen: boolean; agentId?: string; name?: string; onApp?: boolean }> { return rpc("sourcing_transporter", { p_request: requestId }); },
  async claim(last4: string): Promise<void> { await rpc("claim_managed_account", { p_last4: last4 }); },
};
