import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import { invokeFn } from "./invoke";

export interface TimelineMessage {
  id: string; senderId: string | null; sender: string; channel: "in_app" | "whatsapp" | "telegram" | "email" | "system"; body: string; createdAt: string; deliveredAt: string | null; readAt: string | null; failedAt: string | null;
}

/** Backs the unified communication timeline (§16) — one ordered list, channel as metadata. */
export const messagesRepository = {
  async list(conversationId: string): Promise<TimelineMessage[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("messages").select("*, profiles(display_name)").eq("conversation_id", conversationId).order("created_at");
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({
      id: r.id, senderId: r.sender_user_id ?? null, sender: r.direction === "system" ? "System" : r.profiles?.display_name ?? "Unknown", channel: r.channel, body: r.body, createdAt: r.created_at,
      deliveredAt: r.delivered_at ?? null, readAt: r.read_at ?? null, failedAt: r.failed_at ?? null,
    }));
  },

  /** "My app has received everything addressed to me": gives the sender their second tick. Quiet: a failure here must never get in the way. */
  async markDelivered(): Promise<void> { await supabase?.rpc("mark_messages_delivered"); },

  /** "I am looking at this conversation": turns the sender's ticks green. */
  async markRead(conversationId: string): Promise<void> { await supabase?.rpc("mark_conversation_read", { p_conversation: conversationId }); },

  /** `idempotencyKey` makes a retry safe: the same key never posts the message twice. */
  async send(conversationId: string, body: string, idempotencyKey?: string): Promise<void> {
    await invokeFn("process-channel-message", { conversationId, body }, { idempotencyKey });
  },
};
