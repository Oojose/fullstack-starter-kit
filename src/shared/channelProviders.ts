/**
 * Outbound WhatsApp / Telegram delivery (spec §23, §46). NOT run against live providers in this build.
 *
 *  - Telegram: Bot API `sendMessage` to the chat the user connected.
 *  - WhatsApp: Cloud API. TES messages are business-initiated, so they MUST use an approved TEMPLATE (free-form text is only allowed
 *    inside a 24-hour customer-service window). The template needs two body variables: {{1}} title and {{2}} body.
 *  - Off unless configured; an unconfigured channel fails the delivery with a clear reason instead of pretending.
 *  - Failures are classified: permanent (blocked bot, bad number) → stop; transient (429/5xx/network) → retry with back-off.
 */
export interface TelegramConfig { token: string }
export interface WhatsAppConfig { token: string; phoneNumberId: string; template: string; language: string; apiVersion: string }
type Env = { get(k: string): string | undefined };
const denoEnv: Env = { get: (k) => (globalThis as { Deno?: { env: Env } }).Deno?.env.get(k) };

export const telegramConfig = (env: Env = denoEnv): TelegramConfig | null => { const token = env.get("TELEGRAM_BOT_TOKEN"); return token ? { token } : null; };
export const whatsappConfig = (env: Env = denoEnv): WhatsAppConfig | null => {
  const token = env.get("WHATSAPP_TOKEN"), phoneNumberId = env.get("WHATSAPP_PHONE_NUMBER_ID"), template = env.get("WHATSAPP_TEMPLATE_NAME");
  return token && phoneNumberId && template ? { token, phoneNumberId, template, language: env.get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "en", apiVersion: env.get("WHATSAPP_API_VERSION") ?? "v20.0" } : null;
};

export const MAX_ATTEMPTS = 5;
/** 1 min, 5 min, 30 min, 2 h, 6 h. */
export const retryDelayMs = (attemptsSoFar: number): number => [60_000, 300_000, 1_800_000, 7_200_000, 21_600_000][Math.min(Math.max(attemptsSoFar, 1), 5) - 1]!;

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
/** Plain text only (no Markdown/HTML parse mode), so nothing in an item name can break the message or inject formatting. */
export function telegramText(title: string, body: string, link?: string): string { return clip(`${title}\n\n${body}${link ? `\n\n${link}` : ""}`, 4000); }
/** WhatsApp template variables can't contain newlines, tabs or 4+ consecutive spaces, and have length limits. */
export const templateParam = (s: string, max: number) => clip(s.replace(/\s+/g, " ").trim() || "-", max);

/** E.164 digits only, as WhatsApp expects ("234…", no plus sign). Returns null when it can't be a real number. */
export function whatsappRecipient(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/[^\d]/g, "");
  if (/^0\d{10}$/.test(d)) return `234${d.slice(1)}`;              // Nigerian local format
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}
export function whatsappBody(cfg: WhatsAppConfig, to: string, title: string, body: string) {
  return { messaging_product: "whatsapp", to, type: "template", template: { name: cfg.template, language: { code: cfg.language }, components: [{ type: "body", parameters: [{ type: "text", text: templateParam(title, 60) }, { type: "text", text: templateParam(body, 900) }] }] } };
}

export type SendResult = { ok: true; providerMessageId: string } | { ok: false; permanent: boolean; disconnect: boolean; reason: string };
/** Telegram: 400 (chat not found / bad request) and 403 (user blocked the bot) are final; 429 and 5xx are worth retrying. */
export function classifyTelegram(status: number, description: string): { permanent: boolean; disconnect: boolean } {
  if (status === 403 || /blocked|deactivated|kicked/i.test(description)) return { permanent: true, disconnect: true };
  if (status === 400 || status === 401 || status === 404) return { permanent: true, disconnect: /chat not found/i.test(description) };
  return { permanent: false, disconnect: false };
}
/** WhatsApp: auth/template/number problems are final; rate limits, 5xx and unknown errors are retried. 131026 = number can't receive WhatsApp. */
export function classifyWhatsApp(status: number, code: number | null): { permanent: boolean; disconnect: boolean } {
  if (code === 131026 || code === 131030) return { permanent: true, disconnect: true };
  if ([131047, 131051, 132000, 132001, 132005, 132007, 132012, 190, 100].includes(code ?? -1) || status === 400 || status === 401 || status === 403) return { permanent: true, disconnect: false };
  return { permanent: false, disconnect: false };
}

export async function sendTelegram(cfg: TelegramConfig, chatId: string, title: string, body: string, link?: string): Promise<SendResult> {
  let res: Response;
  try { res = await fetch(`https://api.telegram.org/bot${cfg.token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text: telegramText(title, body, link), disable_web_page_preview: true }) }); }
  catch { return { ok: false, permanent: false, disconnect: false, reason: "Telegram couldn't be reached." }; }
  const j = await res.json().catch(() => null);
  if (res.ok && j?.ok) return { ok: true, providerMessageId: String(j.result?.message_id ?? "") };
  const reason = String(j?.description ?? `Telegram error ${res.status}`).slice(0, 200);
  return { ok: false, ...classifyTelegram(res.status, reason), reason };
}
export async function sendWhatsApp(cfg: WhatsAppConfig, phone: string | null, title: string, body: string): Promise<SendResult> {
  const to = whatsappRecipient(phone);
  if (!to) return { ok: false, permanent: true, disconnect: false, reason: "The WhatsApp number on file isn't valid." };
  let res: Response;
  try { res = await fetch(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`, { method: "POST", headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" }, body: JSON.stringify(whatsappBody(cfg, to, title, body)) }); }
  catch { return { ok: false, permanent: false, disconnect: false, reason: "WhatsApp couldn't be reached." }; }
  const j = await res.json().catch(() => null);
  const id = j?.messages?.[0]?.id;
  if (res.ok && id) return { ok: true, providerMessageId: String(id) };
  const code = typeof j?.error?.code === "number" ? j.error.code : null;
  return { ok: false, ...classifyWhatsApp(res.status, code), reason: String(j?.error?.message ?? `WhatsApp error ${res.status}`).slice(0, 200) };
}
