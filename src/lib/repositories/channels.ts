import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";
import { FEATURES } from "@/lib/feature-flags";

export interface ChannelConnection { channel: "whatsapp" | "telegram"; status: "pending" | "connected" | "disconnected" | "failed" }

/**
 * §21: deployment capability (FEATURES.whatsapp/telegram) and a person's own connection are
 * two different things. list() reflects the actual channel_connections row; connect() only
 * starts the flow (returns a deep link) — the row only becomes `connected` once the provider's
 * webhook confirms it, never from this call alone.
 */
export const channelsRepository = {
  async list(): Promise<ChannelConnection[]> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.from("channel_connections").select("channel, status");
    if (error) throw new RepositoryError(error.message, "network");
    return data ?? [];
  },

  async connect(channel: "whatsapp" | "telegram"): Promise<{ deepLink: string }> {
    if (!FEATURES[channel]) throw new RepositoryError(`${channel} isn't enabled on this deployment.`, "not_configured");
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("link-channel", { body: { channel } });
    if (error) throw new RepositoryError(error.message, "business");
    return data;
  },

  async disconnect(channel: "whatsapp" | "telegram"): Promise<void> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { error } = await supabase.functions.invoke("unlink-channel", { body: { channel } });
    if (error) throw new RepositoryError(error.message, "business");
  },
};
