import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

export interface ConversationSummary { id: string; orderId: string | null; dealId: string | null; subject: string | null; lastMessageAt: string | null }

export const conversationsRepository = {
  async list(): Promise<ConversationSummary[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations").select("*").order("last_message_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, orderId: r.order_id, dealId: r.deal_id, subject: r.subject, lastMessageAt: r.last_message_at }));
  },

  async getForOrder(orderId: string): Promise<ConversationSummary | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations").select("*").eq("order_id", orderId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? { id: data.id, orderId: data.order_id, dealId: data.deal_id, subject: data.subject, lastMessageAt: data.last_message_at } : null;
  },

  async getForDeal(dealId: string): Promise<ConversationSummary | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations").select("*").eq("deal_id", dealId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? { id: data.id, orderId: data.order_id, dealId: data.deal_id, subject: data.subject, lastMessageAt: data.last_message_at } : null;
  },
};
