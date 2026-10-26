/** WhatsApp channel adapter contract — same shape as Telegram's (§17). Real implementation:
 *  supabase/functions/{link-channel,unlink-channel,ingest-whatsapp-webhook}/index.ts. */
import type { ChannelAdapter } from "@/integrations/telegram/adapter";

export type WhatsAppAdapter = ChannelAdapter;
