import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import * as mockDb from "@/lib/mock-db";
import { maskAccount, type PayoutProfileInput, type PayoutVerification } from "@/lib/withdrawal";

/** Minor units (kobo/cents) everywhere — formatting to major units happens only at the edge, in the UI. */
export interface WalletBalancesView { availableMinor: number; reservedMinor: number; pendingMinor: number; withdrawnMinor: number }
export interface WalletActivityItem { id: string; at: string; type: string; direction: "in" | "out"; amountMinor: number; currency: string; orderId: string | null }
export interface PayoutAccount { id: string; accountHolderName: string; bankName: string; masked: string; currency: string; country: string; verificationStatus: PayoutVerification; isDefault: boolean }
/** The caller's own dedicated bank-transfer account (RLS limits the rows to the owner). Only `active` carries account details. */
export interface VirtualAccountView { status: "none" | "requested" | "active" | "failed"; currency: string; accountNumber?: string; bankName?: string; accountName?: string; reason?: string }
export interface VirtualAccountRequest { consent: boolean; firstName: string; lastName: string; phone: string; bvn?: string; accountNumber?: string; bankCode?: string }
export type VirtualAccountResult = { ok: true; view: VirtualAccountView; note?: string } | { ok: false; code: string; message: string };
export type WithdrawalStatus = "requested" | "processing" | "completed" | "failed" | "reversed" | "rejected";
/** `id`/`status` are present in production: `completed` only when the payment provider itself has confirmed the payout. */
export type WithdrawalResult = { ok: true; id?: string; status?: WithdrawalStatus; note?: string } | { ok: false; code: string; message: string };

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }

export const walletRepository = {
  async get(currency = "NGN"): Promise<{ balances: WalletBalancesView; activity: WalletActivityItem[] }> {
    if (!isProductionMode) {
      const w = await mockDb.getWallet(currency);
      return { balances: { availableMinor: w.balances.availableMinor, reservedMinor: w.balances.reservedMinor, pendingMinor: w.balances.pendingMinor, withdrawnMinor: w.balances.withdrawnMinor }, activity: w.activity };
    }
    const db = client();
    const [{ data: bal, error: e1 }, { data: led, error: e2 }] = await Promise.all([
      db.from("wallet_balances").select("*").eq("currency", currency).maybeSingle(),
      // Only the available-account side of each transfer is "my money moving" (RLS already limits rows to the caller).
      db.from("financial_ledger").select("id, created_at, entry_type, direction, amount_minor, currency, order_id, account").like("account", "user_available:%").eq("currency", currency).eq("status", "posted").order("created_at", { ascending: false }).limit(30),
    ]);
    if (e1 || e2) throw new RepositoryError((e1 ?? e2)!.message, "network");
    // deno-lint-ignore no-explicit-any
    const activity = (led ?? []).map((r: any) => ({ id: r.id, at: r.created_at, type: r.entry_type, direction: (r.direction === "credit" ? "in" : "out") as "in" | "out", amountMinor: Number(r.amount_minor), currency: r.currency, orderId: r.order_id }));
    return { balances: { availableMinor: Number(bal?.available_minor ?? 0), reservedMinor: Number(bal?.reserved_minor ?? 0), pendingMinor: Number(bal?.pending_minor ?? 0), withdrawnMinor: Number(bal?.withdrawn_minor ?? 0) }, activity };
  },

  async listPayoutAccounts(): Promise<PayoutAccount[]> {
    if (!isProductionMode) return (await mockDb.listPayoutProfiles()).map((p) => ({ id: p.id, accountHolderName: p.accountHolderName, bankName: p.bankName, masked: p.masked, currency: p.currency, country: p.country, verificationStatus: p.verificationStatus, isDefault: p.isDefault }));
    const { data, error } = await client().from("payout_profiles").select("*").order("created_at", { ascending: true });
    if (error) throw new RepositoryError(error.message, "network");
    // deno-lint-ignore no-explicit-any
    return (data ?? []).map((r: any) => ({ id: r.id, accountHolderName: r.account_holder_name, bankName: r.bank_name, masked: maskAccount(r.account_identifier), currency: r.currency, country: r.country, verificationStatus: r.verification_status, isDefault: r.is_default }));
  },

  /** The payment provider's banks (name + code). Empty when bank payouts aren't available — the form then falls back to a typed bank name. */
  async listBanks(): Promise<{ name: string; code: string }[]> {
    if (!isProductionMode) return [];
    const { data, error } = await client().functions.invoke("payout-banks", { body: {} });
    if (error) return [];
    return (data?.banks ?? []) as { name: string; code: string }[];
  },

  /** New accounts start unverified — only TES operations can verify one (a database trigger enforces it). */
  async addPayoutAccount(input: PayoutProfileInput): Promise<void> {
    if (!isProductionMode) { await mockDb.addPayoutProfile(input); return; }
    const db = client();
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) throw new RepositoryError("Sign in to add a payout account.", "auth");
    const { error } = await db.from("payout_profiles").insert({ user_id: auth.user.id, account_holder_name: input.accountHolderName.trim(), bank_name: input.bankName.trim(), account_identifier: input.accountIdentifier.replace(/[\s-]/g, ""), currency: input.currency, country: input.country, bank_code: input.bankCode ?? null });
    if (error) throw new RepositoryError(error.message, "validation");
  },

  /** Production: the signed-in customer's own virtual account (or `none`). Never another user's — enforced by row-level security. */
  async getVirtualAccount(currency = "NGN"): Promise<VirtualAccountView> {
    if (!isProductionMode) return { status: "none", currency };
    const { data, error } = await client().from("virtual_accounts").select("status, currency, account_number, bank_name, account_name, failure_reason").eq("provider", "paystack").eq("currency", currency).maybeSingle();
    if (error) throw new RepositoryError(error.message, "network");
    if (!data) return { status: "none", currency };
    return { status: data.status === "closed" ? "none" : data.status, currency: data.currency, ...(data.status === "active" ? { accountNumber: data.account_number, bankName: data.bank_name, accountName: data.account_name } : {}), ...(data.status === "failed" ? { reason: data.failure_reason ?? undefined } : {}) };
  },

  /** Ask the server to create/retrieve the account. Reports exactly what the server says (active, pending or failed with a reason) — never assumes success. BVN/bank details are sent once and not kept. */
  async requestVirtualAccount(input: VirtualAccountRequest): Promise<VirtualAccountResult> {
    if (!isProductionMode) return { ok: false, code: "demo", message: "Bank-transfer deposits are only available in production mode." };
    const { data, error } = await client().functions.invoke("create-virtual-account", { body: input });
    if (error) {
      try { const body = await (error as unknown as { context: Response }).context.json(); return { ok: false, code: body.code ?? "error", message: body.error ?? error.message }; } catch { return { ok: false, code: "error", message: error.message }; }
    }
    if (!data?.ok) return { ok: false, code: data?.code ?? "error", message: data?.error ?? "We couldn't set up your account number." };
    return { ok: true, view: { status: data.status, currency: data.currency, accountNumber: data.accountNumber, bankName: data.bankName, accountName: data.accountName, reason: data.reason }, note: data.note };
  },

  /** Production: start a real top-up. Returns the provider's checkout URL. Nothing is credited until the provider's signed webhook is verified server-side. */
  async startTopUp(amountMinor: number, callbackUrl: string): Promise<{ authorizationUrl: string }> {
    if (!isProductionMode) throw new RepositoryError("Use “Add test funds” in demo mode.", "validation");
    const { data, error } = await client().functions.invoke("initiate-topup", { body: { amountMinor, currency: "NGN", callbackUrl } });
    if (error) { let msg = error.message; try { msg = (await (error as unknown as { context: Response }).context.json()).error ?? msg; } catch { /* keep generic */ } throw new RepositoryError(msg, "business"); }
    return { authorizationUrl: data.authorizationUrl };
  },

  /** DEMO ONLY — stands in for a payment rail. No top-up command exists on the server yet, so production never offers this. */
  async demoTopUp(amountMinor: number, currency: string): Promise<void> { if (!isProductionMode) await mockDb.demoTopUp(amountMinor, currency); },

  /** DEMO ONLY — stands in for TES operations. Does nothing in production (accounts can't be self-verified). */
  async demoVerify(profileId: string): Promise<void> { if (!isProductionMode) await mockDb.demoVerifyPayoutProfile(profileId); },

  /** Returns the refusal reason instead of throwing, so the UI can show it plainly. Never reports success it can't back up. */
  async requestWithdrawal(input: { amountMinor: number; currency: string; payoutProfileId: string }): Promise<WithdrawalResult> {
    if (!isProductionMode) { const d = await mockDb.requestWithdrawal(input); return d.ok ? { ok: true } : { ok: false, code: d.code, message: d.message }; }
    const { data, error } = await client().functions.invoke("request-withdrawal", { body: { ...input, idempotencyKey: crypto.randomUUID() } });
    if (error) {
      // supabase-js hides the JSON body of a 409 inside error.context — the refusal reason is in there.
      try { const body = await (error as unknown as { context: Response }).context.json(); return { ok: false, code: body.code ?? "error", message: body.error ?? error.message }; } catch { return { ok: false, code: "error", message: error.message }; }
    }
    return data?.ok ? { ok: true, id: data.id, status: data.status, note: data.note } : { ok: false, code: data?.code ?? "error", message: data?.error ?? "The withdrawal could not be requested." };
  },

  /** Production: ask the server for the REAL status of one of my withdrawals (it asks the payment provider; the browser can't set it). */
  async refreshWithdrawal(id: string): Promise<{ status: WithdrawalStatus; reason: string | null }> {
    if (!isProductionMode) return { status: "completed", reason: null };
    const { data, error } = await client().functions.invoke("refresh-withdrawal", { body: { withdrawalId: id } });
    if (error || !data?.ok) throw new RepositoryError(error?.message ?? "Couldn't check the withdrawal.", "network");
    return { status: data.status, reason: data.reason ?? null };
  },
};
