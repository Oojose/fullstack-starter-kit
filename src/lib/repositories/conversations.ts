import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

export interface ConversationSummary {
  id: string;
  orderId: string | null;
  dealId: string | null;
  subject: string | null;
  lastMessageAt: string | null;
  lastMessageBody: string | null;
  lastMessageSenderId: string | null;
  unread: boolean;
}

type ConversationRow = { id: string; order_id: string | null; deal_id: string | null; subject: string | null; last_message_at: string | null };
const summary = (row: ConversationRow, last?: { body: string; created_at: string; sender_user_id: string | null; read_at: string | null }, userId?: string): ConversationSummary => ({
  id: row.id,
  orderId: row.order_id,
  dealId: row.deal_id,
  subject: row.subject,
  lastMessageAt: last?.created_at ?? row.last_message_at,
  lastMessageBody: last?.body ?? null,
  lastMessageSenderId: last?.sender_user_id ?? null,
  unread: Boolean(last && userId && last.sender_user_id !== userId && !last.read_at),
});

export const conversationsRepository = {
  async list(): Promise<ConversationSummary[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations")
      .select("id, order_id, deal_id, subject, last_message_at")
      .order("last_message_at", { ascending: false });
    if (error) throw new RepositoryError(error.message, "network");
    const rows = (data ?? []) as ConversationRow[];
    if (!rows.length) return [];

    const [{ data: auth }, { data: messages, error: messageError }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("messages")
        .select("conversation_id, body, created_at, sender_user_id, read_at, direction")
        .in("conversation_id", rows.map((row) => row.id))
        .order("created_at", { ascending: false }),
    ]);
    if (messageError) throw new RepositoryError(messageError.message, "network");
    const latest = new Map<string, { body: string; created_at: string; sender_user_id: string | null; read_at: string | null }>();
    const unreadConversations = new Set<string>();
    for (const message of messages ?? []) {
      if (!latest.has(message.conversation_id)) latest.set(message.conversation_id, message);
      if (auth.user?.id && message.direction !== "system" && message.sender_user_id !== auth.user.id && !message.read_at) {
        unreadConversations.add(message.conversation_id);
      }
    }
    return rows.map((row) => ({ ...summary(row, latest.get(row.id), auth.user?.id), unread: unreadConversations.has(row.id) }));
  },

  async getById(conversationId: string): Promise<ConversationSummary | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations")
      .select("id, order_id, deal_id, subject, last_message_at")
      .eq("id", conversationId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? summary(data as ConversationRow) : null;
  },

  async getForOrder(orderId: string): Promise<ConversationSummary | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations")
      .select("id, order_id, deal_id, subject, last_message_at")
      .eq("order_id", orderId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? summary(data as ConversationRow) : null;
  },

  async getForDeal(dealId: string): Promise<ConversationSummary | null> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("conversations")
      .select("id, order_id, deal_id, subject, last_message_at")
      .eq("deal_id", dealId).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    return data ? summary(data as ConversationRow) : null;
  },
};
