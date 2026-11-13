import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import { invokeFn } from "./invoke";

export interface KnownTransporter {
  agentId: string; name: string; phone: string | null; nickname: string | null; managed: boolean; claimed: boolean; onApp: boolean; autoPayout: boolean;
  bankName: string | null; accountLast4: string | null; hasPayout: boolean; createdAt: string;
}
export interface TransporterLookup { agentId: string; name: string; onApp: boolean; alreadyKnown: boolean }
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
  /** Add an existing, exact-match TES transporter to this person's private address book. */
  async add(input: { agentId: string; nickname?: string }): Promise<void> {
    await rpc("add_known_transporter", { p_agent: input.agentId, p_nickname: input.nickname ?? null });
  },
  async remove(agentId: string): Promise<void> { await rpc("remove_known_transporter", { p_agent: agentId }); },
  async setSourcingTransporter(requestId: string, agentId: string | null): Promise<void> { await rpc("set_sourcing_transporter", { p_request: requestId, p_agent: agentId }); },

  async payoutInfo(orderId: string): Promise<OrderPayoutInfo> { return rpc<OrderPayoutInfo>("order_transporter_payout", { p_order: orderId }); },
  /** Buyer or seller enters the transporter's bank account; the bank confirms the holder's name before it is saved. */
  async setPayout(orderId: string, bankCode: string, accountNumber: string): Promise<{ bankName: string; accountLast4: string; holder: string }> {
    return invokeFn("set-transporter-payout", { orderId, bankCode, accountNumber });
  },
  /** Managed off-platform accounts are intentionally disabled; they require a separately approved payout workflow. */
  async managedState(): Promise<{ managed: boolean; claimed: boolean; hasPayout: boolean }> { return { managed: false, claimed: false, hasPayout: false }; },
  async sourcingTransporter(requestId: string): Promise<{ chosen: boolean; agentId?: string; name?: string; onApp?: boolean }> { return rpc("sourcing_transporter", { p_request: requestId }); },
};
