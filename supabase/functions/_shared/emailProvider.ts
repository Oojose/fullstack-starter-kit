/**
 * Outbound email through a transactional provider with a free tier — Resend first, Brevo as the alternative (spec: not Supabase's built-in mailer).
 *  - Provider choice is by which API key is set: RESEND_API_KEY, else BREVO_API_KEY. EMAIL_FROM (an address on a domain verified with the provider) is required.
 *  - Off unless configured; an unconfigured server reports it honestly instead of pretending to send.
 *  - Failures are classified: permanent (bad address, rejected content, auth) → stop; transient (429 / 5xx / network) → retry later.
 *  - The request is built by pure functions so it can be unit-tested without the network.
 */
import type { SendResult } from "./channelProviders.ts";

export type EmailProviderName = "resend" | "brevo";
export interface EmailConfig { provider: EmailProviderName; apiKey: string; from: string; fromName: string }
export interface EmailMessage { to: string; subject: string; html: string; text: string; idempotencyKey?: string }
type Env = { get(k: string): string | undefined };
const denoEnv: Env = { get: (k) => (globalThis as { Deno?: { env: Env } }).Deno?.env.get(k) };

export function emailConfig(env: Env = denoEnv): EmailConfig | null {
  const from = env.get("EMAIL_FROM")?.trim();
  const fromName = env.get("EMAIL_FROM_NAME")?.trim() || "TES";
  if (!from || !isEmail(from)) return null;
  const resend = env.get("RESEND_API_KEY"), brevo = env.get("BREVO_API_KEY");
  if (resend) return { provider: "resend", apiKey: resend, from, fromName };
  if (brevo) return { provider: "brevo", apiKey: brevo, from, fromName };
  return null;
}

export function isEmail(s: string | null | undefined): s is string { return typeof s === "string" && s.length <= 254 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(s); }
/** Header values must never carry a line break (header injection). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

export function buildEmailRequest(cfg: EmailConfig, m: EmailMessage): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const subject = oneLine(m.subject).slice(0, 200), to = oneLine(m.to);
  if (cfg.provider === "resend") {
    return {
      url: "https://api.resend.com/emails",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", ...(m.idempotencyKey ? { "Idempotency-Key": m.idempotencyKey } : {}) },
      body: { from: `${oneLine(cfg.fromName)} <${cfg.from}>`, to: [to], subject, html: m.html, text: m.text },
    };
  }
  return {
    url: "https://api.brevo.com/v3/smtp/email",
    headers: { "api-key": cfg.apiKey, "Content-Type": "application/json", accept: "application/json" },
    body: { sender: { name: oneLine(cfg.fromName), email: cfg.from }, to: [{ email: to }], subject, htmlContent: m.html, textContent: m.text },
  };
}

/** 429 and 5xx are worth retrying; anything else (bad address, unverified domain, bad key) will not fix itself. */
export function classifyEmailFailure(status: number): { permanent: boolean } { return { permanent: !(status === 429 || status >= 500) }; }

export async function sendEmail(cfg: EmailConfig, m: EmailMessage): Promise<SendResult> {
  if (!isEmail(m.to)) return { ok: false, permanent: true, disconnect: false, reason: "The email address on the account isn't valid." };
  const req = buildEmailRequest(cfg, m);
  let res: Response;
  try { res = await fetch(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(req.body) }); }
  catch { return { ok: false, permanent: false, disconnect: false, reason: "The email service couldn't be reached." }; }
  const j = await res.json().catch(() => null);
  const id = j?.id ?? j?.messageId;
  if (res.ok && id) return { ok: true, providerMessageId: String(id) };
  return { ok: false, ...classifyEmailFailure(res.status), disconnect: false, reason: String(j?.message ?? j?.error?.message ?? `Email provider error ${res.status}`).slice(0, 200) };
}
