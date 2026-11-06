/**
 * Outbound SMS through Twilio. Off unless configured: TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN and either TWILIO_MESSAGING_SERVICE_SID (preferred; carries the registered
 * sender ID) or TWILIO_FROM (a number or approved alphanumeric sender). Nigerian and many other networks require a registered sender ID: see supabase/PRODUCTION_KEYS.md.
 * The request is built by pure functions so it can be unit-tested without the network. Failures are classified: permanent (bad number, opted out, not a mobile, bad credentials)
 * stop immediately; transient (429 / 5xx / network) retry with back-off.
 */
import type { SendResult } from "./channelProviders.ts";

export interface SmsConfig { accountSid: string; authToken: string; messagingServiceSid: string | null; from: string | null }
type Env = { get(k: string): string | undefined };
const denoEnv: Env = { get: (k) => (globalThis as { Deno?: { env: Env } }).Deno?.env.get(k) };

export function smsConfig(env: Env = denoEnv): SmsConfig | null {
  const accountSid = env.get("TWILIO_ACCOUNT_SID")?.trim(), authToken = env.get("TWILIO_AUTH_TOKEN")?.trim();
  const messagingServiceSid = env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim() || null, from = env.get("TWILIO_FROM")?.trim() || null;
  return accountSid && authToken && (messagingServiceSid || from) ? { accountSid, authToken, messagingServiceSid, from } : null;
}

/** One SMS segment is 160 characters (70 with a non-GSM character such as ₦), so keep it short: the title and a clipped body, plain text, one line. */
export function smsText(title: string, body: string, link?: string | null): string {
  const one = (s: string) => s.replace(/\s+/g, " ").trim();
  const text = `TES: ${one(title)}. ${one(body)}`;
  const room = link ? 300 - link.length - 1 : 300;
  return `${text.length <= room ? text : `${text.slice(0, room - 1)}…`}${link ? ` ${link}` : ""}`;
}

export function buildTwilioRequest(cfg: SmsConfig, to: string, text: string): { url: string; headers: Record<string, string>; body: string } {
  const form = new URLSearchParams({ To: to, Body: text });
  if (cfg.messagingServiceSid) form.set("MessagingServiceSid", cfg.messagingServiceSid); else form.set("From", cfg.from!);
  return {
    url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages.json`,
    headers: { Authorization: `Basic ${btoa(`${cfg.accountSid}:${cfg.authToken}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  };
}

/** Only 429 and 5xx are worth retrying. Everything else (21211 invalid number, 21610 the person replied STOP, 21614 not a mobile, 21408 region not enabled, 20003 bad credentials) will not fix itself. */
export function classifyTwilio(status: number): { permanent: boolean } {
  if (status === 429 || status >= 500) return { permanent: false };
  return { permanent: true };
}

export async function sendSms(cfg: SmsConfig, to: string, text: string): Promise<SendResult> {
  if (!/^\+[1-9][0-9]{7,14}$/.test(to)) return { ok: false, permanent: true, disconnect: false, reason: "The phone number on the account isn't valid." };
  const req = buildTwilioRequest(cfg, to, text);
  let res: Response;
  try { res = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body }); }
  catch { return { ok: false, permanent: false, disconnect: false, reason: "The SMS service couldn't be reached." }; }
  const j = await res.json().catch(() => null);
  if (res.ok && j?.sid) return { ok: true, providerMessageId: String(j.sid) };
  return { ok: false, ...classifyTwilio(res.status), disconnect: false, reason: String(j?.message ?? `SMS provider error ${res.status}`).slice(0, 200) };
}
