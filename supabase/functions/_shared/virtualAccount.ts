/**
 * Paystack Dedicated Virtual Accounts (DVA) — NGN bank-transfer deposits. Written against Paystack's published documentation
 * (paystack.com/docs/payments/dedicated-virtual-accounts, /identity-verification/validate-customer). NOT run against a Paystack
 * account in this build: test with sk_test_ keys and `test-bank` first.
 *
 * Multi-step flow (chosen so the mapping to a TES user is fixed BEFORE any asynchronous event can arrive):
 *   1 create/fetch the Paystack customer  -> customer_code saved on virtual_accounts immediately
 *   2 validate the customer (BVN + bank account) -> customeridentification.success | .failed   (required for Nigerian financial/general services)
 *   3 create the dedicated account         -> synchronous response, and/or dedicatedaccount.assign.success | .failed
 * BVN, bank account number and bank code are passed straight to Paystack and are NEVER stored or logged by TES.
 */
import { call, ProviderError, type ProviderConfig } from "./paymentProvider.ts";

type Env = { get(k: string): string | undefined };
const denoEnv = (): Env => ({ get: (k) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k) });

/** `test-bank` with a test key (Paystack's documented test provider); otherwise Wema (documented live option). Override with PAYSTACK_DVA_PREFERRED_BANK (e.g. titan-paystack). */
export function dvaPreferredBank(secretKey: string, env: Env = denoEnv()): string {
  return env.get("PAYSTACK_DVA_PREFERRED_BANK") ?? (secretKey.startsWith("sk_test_") ? "test-bank" : "wema-bank");
}
/** Validation is REQUIRED unless explicitly set to "optional" (only correct for a merchant category Paystack exempts). Safe default = require it. */
export function dvaValidationRequired(env: Env = denoEnv()): boolean { return (env.get("PAYSTACK_DVA_VALIDATION") ?? "required").toLowerCase() !== "optional"; }

export const CONSENT_VERSION = "dva-v1";
/** An account request with no outcome after this long may be retried by the owner (the previous attempt is considered abandoned). */
export const STALE_REQUEST_MS = 15 * 60_000;

/** +234XXXXXXXXXX from 0XXXXXXXXXX / 234XXXXXXXXXX / +234XXXXXXXXXX; null when it isn't a plausible Nigerian mobile number. */
export function normalizeNgPhone(raw: string): string | null {
  const d = String(raw ?? "").replace(/[\s()-]/g, "");
  const m = /^(?:\+?234|0)([789][01]\d{8})$/.exec(d);
  return m ? `+234${m[1]}` : null;
}

export interface DvaInput { consent: boolean; firstName: string; lastName: string; phone: string; bvn?: string; accountNumber?: string; bankCode?: string }
export interface DvaValid { firstName: string; lastName: string; phone: string; bvn?: string; accountNumber?: string; bankCode?: string }
const NAME = /^[\p{L}][\p{L} '’.-]{0,59}$/u;
/** Returns the cleaned input or the first thing wrong, phrased for the customer. */
export function validateDvaInput(i: Partial<DvaInput> | null | undefined, validationRequired: boolean): { ok: true; value: DvaValid } | { ok: false; code: string; message: string } {
  if (!i || i.consent !== true) return { ok: false, code: "consent_required", message: "Please confirm that you agree to TES creating a bank account number from your details." };
  const firstName = String(i.firstName ?? "").trim(), lastName = String(i.lastName ?? "").trim();
  if (!NAME.test(firstName) || !NAME.test(lastName)) return { ok: false, code: "invalid_name", message: "Enter your first and last name exactly as they appear on your BVN and bank account." };
  const phone = normalizeNgPhone(String(i.phone ?? ""));
  if (!phone) return { ok: false, code: "invalid_phone", message: "Enter a valid Nigerian mobile number." };
  const v: DvaValid = { firstName, lastName, phone };
  if (validationRequired) {
    const bvn = String(i.bvn ?? "").replace(/\s/g, ""), acct = String(i.accountNumber ?? "").replace(/[\s-]/g, ""), bank = String(i.bankCode ?? "").trim();
    if (!/^\d{11}$/.test(bvn)) return { ok: false, code: "invalid_bvn", message: "Enter your 11-digit BVN." };
    if (!/^\d{10}$/.test(acct)) return { ok: false, code: "invalid_account_number", message: "Enter the 10-digit account number of a bank account in your name." };
    if (!/^\d{3,6}$/.test(bank)) return { ok: false, code: "invalid_bank", message: "Choose the bank that holds that account." };
    v.bvn = bvn; v.accountNumber = acct; v.bankCode = bank;
  }
  return { ok: true, value: v };
}

// ---------------- provider calls ----------------
export interface ProviderAccount { accountNumber: string; accountName: string; bankName: string; bankSlug: string | null; currency: string; active: boolean; id: string | null }
// deno-lint-ignore no-explicit-any
export function parseDedicatedAccount(d: any): ProviderAccount | null {
  if (!d || typeof d !== "object" || !d.account_number) return null;
  return { accountNumber: String(d.account_number), accountName: String(d.account_name ?? ""), bankName: String(d.bank?.name ?? ""), bankSlug: d.bank?.slug ? String(d.bank.slug) : null, currency: String(d.currency ?? "NGN").toUpperCase(), active: d.active !== false && d.active !== 0, id: d.id != null ? String(d.id) : null };
}

/** Create the customer; if it already exists (or the earlier attempt crashed after Paystack created it) fetch it by email instead. */
export async function createOrGetCustomer(cfg: ProviderConfig, o: { email: string; firstName: string; lastName: string; phone: string; userId: string }): Promise<{ customerCode: string; account: ProviderAccount | null }> {
  try {
    const d = await call(cfg, "/customer", { method: "POST", body: JSON.stringify({ email: o.email, first_name: o.firstName, last_name: o.lastName, phone: o.phone, metadata: { tes_user_id: o.userId } }) });
    if (d?.customer_code) return { customerCode: String(d.customer_code), account: parseDedicatedAccount(d.dedicated_account) };
  } catch (e) { if (!(e instanceof ProviderError && e.definitive)) throw e; }
  const c = await fetchCustomer(cfg, o.email);
  if (!c) throw new ProviderError("The payment provider couldn't create your customer record.", true);
  return c;
}
export async function fetchCustomer(cfg: ProviderConfig, emailOrCode: string): Promise<{ customerCode: string; account: ProviderAccount | null } | null> {
  try { const d = await call(cfg, `/customer/${encodeURIComponent(emailOrCode)}`); return d?.customer_code ? { customerCode: String(d.customer_code), account: parseDedicatedAccount(d.dedicated_account) } : null; }
  catch (e) { if (e instanceof ProviderError && e.httpStatus === 404) return null; throw e; }
}
/** Starts asynchronous validation. Result arrives as customeridentification.success | .failed. The identifiers are not retained. */
export async function validateCustomer(cfg: ProviderConfig, customerCode: string, o: { firstName: string; lastName: string; bvn: string; accountNumber: string; bankCode: string }): Promise<void> {
  await call(cfg, `/customer/${encodeURIComponent(customerCode)}/identification`, { method: "POST", body: JSON.stringify({ country: "NG", type: "bank_account", account_number: o.accountNumber, bvn: o.bvn, bank_code: o.bankCode, first_name: o.firstName, last_name: o.lastName }) });
}
/** May answer with the account straight away, or only start the assignment (then dedicatedaccount.assign.* arrives). */
export async function createDedicatedAccount(cfg: ProviderConfig, o: { customerCode: string; preferredBank: string }): Promise<ProviderAccount | null> {
  const d = await call(cfg, "/dedicated_account", { method: "POST", body: JSON.stringify({ customer: o.customerCode, preferred_bank: o.preferredBank }) });
  return parseDedicatedAccount(d);
}
/** Successful transactions in a window (for reconciliation). Filtering by channel is done by the caller on the verified record. */
// deno-lint-ignore no-explicit-any
export async function listTransactions(cfg: ProviderConfig, o: { from: string; to: string; page: number; perPage: number }): Promise<any[]> {
  const q = new URLSearchParams({ status: "success", from: o.from, to: o.to, page: String(o.page), perPage: String(o.perPage) });
  return (await call(cfg, `/transaction?${q}`)) as unknown[] as never[];
}

// ---------------- webhook events ----------------
export interface IdentificationEvent { outcome: "success" | "failed"; customerCode: string; reason: string | null; eventId: string }
// deno-lint-ignore no-explicit-any
export function parseIdentificationEvent(event: any): IdentificationEvent | null {
  const outcome = event?.event === "customeridentification.success" ? "success" : event?.event === "customeridentification.failed" ? "failed" : null;
  const code = event?.data?.customer_code;
  if (!outcome || typeof code !== "string" || !code) return null;
  return { outcome, customerCode: code, reason: typeof event.data.reason === "string" ? event.data.reason.slice(0, 200) : null, eventId: `${event.event}:${code}` };
}
export interface AssignEvent { outcome: "success" | "failed"; customerCode: string; account: ProviderAccount | null; reason: string | null; eventId: string }
/** Paystack documents the event names but not the assign payload; this reads the customer code defensively and the caller then re-fetches the customer from Paystack as the authoritative source. */
// deno-lint-ignore no-explicit-any
export function parseAssignEvent(event: any): AssignEvent | null {
  const outcome = event?.event === "dedicatedaccount.assign.success" ? "success" : event?.event === "dedicatedaccount.assign.failed" ? "failed" : null;
  const code = event?.data?.customer?.customer_code ?? event?.data?.customer_code;
  if (!outcome || typeof code !== "string" || !code) return null;
  return { outcome, customerCode: code, account: parseDedicatedAccount(event.data.dedicated_account), reason: typeof event.data.reason === "string" ? event.data.reason.slice(0, 200) : (typeof event.data?.identification?.reason === "string" ? event.data.identification.reason.slice(0, 200) : null), eventId: `${event.event}:${code}` };
}

/** What the customer is told when Paystack refuses. Keeps Paystack's reason (it names no personal data) and says what to do next. */
export function actionableFailure(reason: string | null | undefined): string {
  const r = (reason ?? "").trim();
  if (/bvn|account/i.test(r)) return `${r}. Check that your first and last name, BVN and bank account all belong to you and match your bank records, then try again.`;
  if (r) return `${r}. You can try again, or contact TES support if this keeps happening.`;
  return "We couldn't set up your account number. Check your details and try again, or contact TES support.";
}

// ---------------- matching a deposit to the right user ----------------
export interface VaRow { id: string; user_id: string; currency: string; account_number: string | null; provider_customer_code: string | null; status: string }
export type MatchResult = { ok: true } | { ok: false; outcome: "unknown_virtual_account" | "currency_mismatch" | "customer_mismatch" };
/** The receiver account must belong to an ACTIVE TES account, in the same currency, and — when both sides carry one — the Paystack customer must agree. */
export function matchVirtualAccount(va: VaRow | null, tx: { receiverAccount: string | null; currency: string; customerCode: string | null }): MatchResult {
  if (!va || va.status !== "active" || !tx.receiverAccount || va.account_number !== tx.receiverAccount) return { ok: false, outcome: "unknown_virtual_account" };
  if (va.currency !== tx.currency) return { ok: false, outcome: "currency_mismatch" };
  if (va.provider_customer_code && tx.customerCode && va.provider_customer_code !== tx.customerCode) return { ok: false, outcome: "customer_mismatch" };
  return { ok: true };
}
