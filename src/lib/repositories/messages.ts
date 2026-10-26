import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import { MOCK_MESSAGES } from "@/lib/mock-data";

export interface TimelineMessage {
  id: string; sender: string; channel: "in_app" | "whatsapp" | "telegram" | "email" | "system"; body: string; createdAt: string;
}

/** Backs the unified communication timeline (§16) — one ordered list, channel as metadata. */
export const messagesRepository = {
  async list(conversationId: string): Promise<TimelineMessage[]> {
    if (!isProductionMode) return MOCK_MESSAGES.filter((m) => m.conversationId === conversationId);
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("messages").select("*, profiles(display_name)").eq("conversation_id", conversationId).order("created_at");
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({
      id: r.id, sender: r.direction === "system" ? "System" : r.profiles?.display_name ?? "Unknown", channel: r.channel, body: r.body, createdAt: r.created_at,
    }));
  },

  async send(conversationId: string, body: string): Promise<void> {
    if (!isProductionMode) return; // demo mode: no-op, timeline is static fixture data
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.functions.invoke("process-channel-message", { body: { conversationId, body } });
    if (error) throw new RepositoryError(error.message, "business");
  },
};
