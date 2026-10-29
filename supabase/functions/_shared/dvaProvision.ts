import { actionableFailure, createDedicatedAccount, fetchCustomer, type ProviderAccount } from "./virtualAccount.ts";
import type { ProviderConfig } from "./paymentProvider.ts";
import { ProviderError } from "./paymentProvider.ts";
// deno-lint-ignore no-explicit-any
type Db = any;

export interface VaRecord { id: string; user_id: string; currency: string; status: string; provider_customer_code: string | null; validation_status: string; account_number: string | null }

const notify = (db: Db, userId: string, title: string, body: string) => db.from("notifications").insert({ user_id: userId, event_type: "virtual_account", title, body });
/** Unusual outcomes are written to the audit log so a finance operator sees them in payment_ops_overview() (no secrets, no payloads). */
export const paymentAlert = (db: Db, kind: string, ref: string | null, extra: Record<string, unknown> = {}) =>
  db.from("audit_log").insert({ actor_user_id: null, action: "PAYMENT_ALERT", entity_type: "payment", metadata: { kind, ref, ...extra } });

/** Requested -> active. Only moves FORWARD: an active account is never downgraded by a late or replayed event. A unique-index conflict (account number already mapped to another user) is reported, not overwritten. */
export async function activateAccount(db: Db, row: VaRecord, a: ProviderAccount): Promise<"activated" | "already_active" | "conflict" | "currency_mismatch"> {
  if (row.status === "active") return "already_active";
  if (a.currency !== row.currency || !a.active) return "currency_mismatch";
  const { data, error } = await db.from("virtual_accounts").update({ status: "active", account_number: a.accountNumber, account_name: a.accountName, bank_name: a.bankName, bank_slug: a.bankSlug, provider_account_id: a.id, failure_reason: null, updated_at: new Date().toISOString() }).eq("id", row.id).in("status", ["requested", "failed"]).select("id");
  if (error) { await paymentAlert(db, "virtual_account_conflict", row.id); return "conflict"; }
  if (!data?.length) return "already_active";
  await notify(db, row.user_id, "Your account number is ready", "You can now add money to your wallet by bank transfer to your personal account number.");
  return "activated";
}
/** Requested -> failed only. Never overwrites an active account. */
export async function failAccount(db: Db, row: VaRecord, reason: string | null, validation?: "failed"): Promise<boolean> {
  const msg = actionableFailure(reason);
  const { data } = await db.from("virtual_accounts").update({ status: "failed", failure_reason: msg, ...(validation ? { validation_status: validation } : {}), updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", "requested").select("id");
  if (data?.length) await notify(db, row.user_id, "We couldn't set up your account number", msg);
  return Boolean(data?.length);
}
/** Step 3. Adopt an account Paystack already holds for this customer; otherwise create one. A definitive refusal fails the request with a reason; an unknown outcome leaves it requested (webhook or retry decides). */
export async function ensureAccount(db: Db, cfg: ProviderConfig, row: VaRecord, preferredBank: string): Promise<"activated" | "already_active" | "pending" | "failed" | "conflict"> {
  if (!row.provider_customer_code) return "pending";
  try {
    const existing = (await fetchCustomer(cfg, row.provider_customer_code))?.account ?? null;
    const acct = existing ?? await createDedicatedAccount(cfg, { customerCode: row.provider_customer_code, preferredBank });
    if (!acct) return "pending";                                    // assignment started; dedicatedaccount.assign.* will finish it
    const r = await activateAccount(db, row, acct);
    return r === "currency_mismatch" ? (await failAccount(db, row, "The account was created in an unsupported currency"), "failed") : r;
  } catch (e) {
    if (e instanceof ProviderError && e.definitive) { await failAccount(db, row, e.message); return "failed"; }
    return "pending";
  }
}
