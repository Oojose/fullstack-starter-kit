/**
 * Telegram channel adapter contract (§17, §28). TES is the source of truth; this is a
 * transport layer only. The real implementation lives server-side in
 * supabase/functions/{link-channel,unlink-channel,ingest-telegram-webhook}/index.ts — this
 * interface exists so the frontend's expectations of "what a channel adapter can do" are
 * explicit and shared with the WhatsApp adapter, per the common-interface requirement.
 */
export interface ChannelAdapter {
  connectAccount(userId: string): Promise<{ deepLink: string }>;
  disconnectAccount(userId: string): Promise<void>;
  sendMessage(chatId: string, body: string): Promise<{ providerMessageId: string }>;
  sendNotification(chatId: string, title: string, body: string, deepLink?: string): Promise<{ providerMessageId: string }>;
  verifyWebhook(req: Request): boolean;
  normalizeInboundMessage(payload: unknown): { chatId: string; body: string; providerMessageId: string } | null;
  getDeliveryStatus(providerMessageId: string): Promise<"sent" | "delivered" | "failed" | "unknown">;
}

export type TelegramAdapter = ChannelAdapter;
