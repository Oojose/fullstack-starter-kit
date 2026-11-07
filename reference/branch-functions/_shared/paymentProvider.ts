/**
 * Payment-provider integration for WALLET TOP-UPS (money coming in). Written against Paystack's documented API shape
 * (initialize transaction, signed `charge.success` webhook, verify transaction). It has NOT been run against a live or sandbox
 * Paystack account in this build — test it with sandbox keys before enabling it.
 *
 * Safety rules baked in:
 *  - If the provider isn't configured, every call REFUSES. Nothing pretends to work.
 *  - The wallet is credited ONLY after (1) the webhook signature verifies, AND (2) a server-to-server verify call confirms
 *    status = success with the SAME amount and currency we asked for. A forged webhook cannot credit anyone.
 *  - Crediting is idempotent (ledger key + processed-event table), so provider retries can never double-credit.
 */
export interface ProviderConfig { secretKey: string; baseUrl: string }

export function providerConfig(env: { get(k: string): string | undefined } = { get: (k) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k) }): ProviderConfig | null {
  if ((env.get("PAYMENT_PROVIDER") ?? "").toLowerCase() !== "paystack") return null;
  const secretKey = env.get("PAYSTACK_SECRET_KEY");
  return secretKey ? { secretKey, baseUrl: env.get("PAYSTACK_BASE_URL") ?? "https://api.paystack.co" } : null;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
/** Constant-time string compare so signature checks don't leak how many characters matched. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Paystack signs the RAW request body with HMAC-SHA512 using the secret key; the hex digest is in `x-paystack-signature`. */
export async function verifyWebhookSignature(rawBody: string, signature: string | null, secretKey: string): Promise<boolean> {
  if (!signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secretKey), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  return safeEqual(expected, signature.trim().toLowerCase());
}

export interface ChargeSuccess { reference: string; amountMinor: number; currency: string; providerEventId: string }
/** Pull the fields we act on out of a webhook payload; anything malformed or not a successful charge is ignored (null). */
// deno-lint-ignore no-explicit-any
export function parseChargeSuccess(event: any): ChargeSuccess | null {
  if (!event || event.event !== "charge.success" || event.data?.status !== "success") return null;
  const d = event.data; const amountMinor = Number(d.amount);
  if (typeof d.reference !== "string" || !d.reference || !Number.isSafeInteger(amountMinor) || amountMinor <= 0 || typeof d.currency !== "string") return null;
  return { reference: d.reference, amountMinor, currency: String(d.currency).toUpperCase(), providerEventId: String(d.id ?? d.reference) };
}

/** Does what the provider says happened match what we asked for? Both amount AND currency must be identical. */
export function matchesIntent(c: { amountMinor: number; currency: string }, intent: { amount_minor: number; currency: string }): boolean {
  return c.amountMinor === Number(intent.amount_minor) && c.currency === intent.currency.toUpperCase();
}

/** The intent is limited so one typo can't create a ₦50 million checkout. Min/max are configurable. */
export function validateTopUpAmount(amountMinor: number, min = 10_000, max = 500_000_000): string | null {
  if (!Number.isSafeInteger(amountMinor)) return "Enter a valid amount.";
  if (amountMinor < min) return `The minimum top-up is ${min / 100}.`;
  if (amountMinor > max) return `The maximum top-up is ${max / 100}.`;
  return null;
}

/** `definitive` = the provider clearly refused (a 4xx): nothing happened. Otherwise (network error, 5xx, timeout) the OUTCOME IS UNKNOWN and must be
 *  reconciled by asking the provider — never assumed either way. This distinction matters for money going OUT. */
export class ProviderError extends Error { constructor(message: string, public definitive: boolean, public httpStatus?: number) { super(message); } }
export async function call(cfg: ProviderConfig, path: string, init?: RequestInit) {
  let res: Response;
  try { res = await fetch(`${cfg.baseUrl}${path}`, { ...init, headers: { Authorization: `Bearer ${cfg.secretKey}`, "Content-Type": "application/json", ...(init?.headers ?? {}) } }); }
  catch { throw new ProviderError("Couldn't reach the payment provider.", false); }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.status) throw new ProviderError(json?.message ?? `Provider error (${res.status}).`, res.status >= 400 && res.status < 500, res.status);
  return json.data;
}
export async function initializeCheckout(cfg: ProviderConfig, o: { email: string; amountMinor: number; currency: string; reference: string; callbackUrl?: string }): Promise<{ authorizationUrl: string }> {
  const d = await call(cfg, "/transaction/initialize", { method: "POST", body: JSON.stringify({ email: o.email, amount: o.amountMinor, currency: o.currency, reference: o.reference, callback_url: o.callbackUrl }) });
  return { authorizationUrl: d.authorization_url };
}
/** Result of the server-to-server verify call. The extra fields (channel, receiver account, customer code, sender) come from Paystack's
 *  own response, not the webhook body, and are what a virtual-account deposit is matched on. */
export interface VerifiedTransaction { status: string; amountMinor: number; currency: string; channel: string | null; receiverAccount: string | null; customerCode: string | null; senderName: string | null; reference: string | null }
// deno-lint-ignore no-explicit-any
export function toVerifiedTransaction(d: any): VerifiedTransaction {
  const auth = d?.authorization ?? {};
  const rcv = auth.receiver_bank_account_number ?? d?.metadata?.receiver_account_number ?? d?.dedicated_account?.account_number ?? null;
  return {
    status: String(d?.status), amountMinor: Number(d?.amount), currency: String(d?.currency ?? "").toUpperCase(),
    channel: (d?.channel ?? auth.channel ?? null) as string | null, receiverAccount: rcv ? String(rcv) : null,
    customerCode: d?.customer?.customer_code ? String(d.customer.customer_code) : null,
    senderName: auth.sender_name ? String(auth.sender_name) : null, reference: d?.reference ? String(d.reference) : null,
  };
}
export async function verifyTransaction(cfg: ProviderConfig, reference: string): Promise<VerifiedTransaction> {
  return toVerifiedTransaction(await call(cfg, `/transaction/verify/${encodeURIComponent(reference)}`));
}

// ---------------- payouts (money OUT) — written from Paystack's documented API; NOT run against a live account ----------------
export async function listBanks(cfg: ProviderConfig): Promise<{ name: string; code: string }[]> {
  const d = await call(cfg, "/bank?country=nigeria&currency=NGN&perPage=200");
  // deno-lint-ignore no-explicit-any
  return (d as any[]).filter((b) => b.active !== false).map((b) => ({ name: String(b.name), code: String(b.code) }));
}
/** Ask the bank who owns the account. The returned NAME is what we compare to the user's legal name — never the name they typed. */
export async function resolveAccount(cfg: ProviderConfig, o: { accountNumber: string; bankCode: string }): Promise<{ accountName: string }> {
  const d = await call(cfg, `/bank/resolve?account_number=${encodeURIComponent(o.accountNumber)}&bank_code=${encodeURIComponent(o.bankCode)}`);
  return { accountName: String(d.account_name) };
}
export async function createRecipient(cfg: ProviderConfig, o: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }> {
  const d = await call(cfg, "/transferrecipient", { method: "POST", body: JSON.stringify({ type: "nuban", name: o.name, account_number: o.accountNumber, bank_code: o.bankCode, currency: "NGN" }) });
  return { recipientCode: String(d.recipient_code) };
}
/** `otp` means the provider is waiting for a human to approve — we can't complete that automatically, so callers treat it as NOT sent. */
export async function initiateTransfer(cfg: ProviderConfig, o: { amountMinor: number; recipientCode: string; reference: string; reason: string }): Promise<{ status: "pending" | "success" | "otp" | "other" }> {
  const d = await call(cfg, "/transfer", { method: "POST", body: JSON.stringify({ source: "balance", amount: o.amountMinor, recipient: o.recipientCode, reference: o.reference, reason: o.reason, currency: "NGN" }) });
  const s = String(d.status); return { status: s === "otp" ? "otp" : s === "success" ? "success" : s === "pending" || s === "received" ? "pending" : "other" };
}
/** What the provider says TES holds, per currency (minor units). Used by the daily money check. */
export async function getBalances(cfg: ProviderConfig): Promise<Record<string, number>> {
  const d = await call(cfg, "/balance");
  const out: Record<string, number> = {};
  for (const b of Array.isArray(d) ? d : []) { const c = String(b?.currency ?? "").toUpperCase(), n = Number(b?.balance); if (/^[A-Z]{3}$/.test(c) && Number.isFinite(n)) out[c] = Math.round(n); }
  return out;
}
/** null = the provider has no transfer with that reference (definitively never created). */
export async function verifyTransfer(cfg: ProviderConfig, reference: string): Promise<{ status: string; amountMinor: number; currency: string } | null> {
  try { const d = await call(cfg, `/transfer/verify/${encodeURIComponent(reference)}`); return { status: String(d.status), amountMinor: Number(d.amount), currency: String(d.currency).toUpperCase() }; }
  catch (e) { if (e instanceof ProviderError && e.httpStatus === 404) return null; throw e; }
}
