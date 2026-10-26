import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import { MOCK_CONVERSATIONS } from "@/lib/mock-data";

export interface ConversationSummary { id: string; orderId: string | null; dealId: string | null; subject: string | null; lastMessageAt: string | null }

export const conversationsRepository = {
  async list(): Promise<ConversationSummary[]> {
    if (!isProductionMode) return MOCK_CONVERSATIONS.map((c) => ({ id: c.id, orderId: c.orderId, dealId: c.dealId, subject: c.subject, lastMessageAt: null }));
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations").select("*").order("last_message_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, orderId: r.order_id, dealId: r.deal_id, subject: r.subject, lastMessageAt: r.last_message_at }));
  },

  async getForOrder(orderId: string): Promise<ConversationSummary | null> {
    if (!isProductionMode) {
      const c = MOCK_CONVERSATIONS.find((c) => c.orderId === orderId);
      return c ? { id: c.id, orderId: c.orderId, dealId: c.dealId, subject: c.subject, lastMessageAt: null } : null;
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations").select("*").eq("order_id", orderId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? { id: data.id, orderId: data.order_id, dealId: data.deal_id, subject: data.subject, lastMessageAt: data.last_message_at } : null;
  },

  async getForDeal(dealId: string): Promise<ConversationSummary | null> {
    if (!isProductionMode) {
      const c = MOCK_CONVERSATIONS.find((c) => c.dealId === dealId);
      return c ? { id: c.id, orderId: c.orderId ?? null, dealId, subject: c.subject, lastMessageAt: null } : null;
    }
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations").select("*").eq("deal_id", dealId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? { id: data.id, orderId: data.order_id, dealId: data.deal_id, subject: data.subject, lastMessageAt: data.last_message_at } : null;
  },
};
