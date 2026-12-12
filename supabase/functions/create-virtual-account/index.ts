import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { holderMatchesUser } from "../_shared/withdrawal.ts";
import { providerConfig, ProviderError } from "../_shared/paymentProvider.ts";
import { CONSENT_VERSION, STALE_REQUEST_MS, createOrGetCustomer, dvaPreferredBank, dvaValidationRequired, validateCustomer, validateDvaInput, actionableFailure } from "../_shared/virtualAccount.ts";
import { ensureAccount, failAccount, type VaRecord } from "../_shared/dvaProvision.ts";

/**
 * Customer -> TES: create (or retrieve) MY dedicated NGN virtual account. Idempotent: one row per (user, provider, currency); a repeat call
 * returns the existing account or the in-progress state and never creates a second account.
 * Gates, each a hard stop: signed-in user -> provider configured -> admin has switched `virtual_account` on for NG -> identity verified ->
 * express consent -> names match the TES account -> rate limit. BVN / bank details go to Paystack only; they are never stored or logged.
 * Result is ALWAYS reported truthfully: active (with details) | pending | failed (with an actionable reason). NOT run against a live Paystack account.
 */
const COLS = "id, user_id, currency, status, provider_customer_code, validation_status, account_number, bank_name, account_name, failure_reason, requested_at, created_at";
const view = (r: { status: string; account_number: string | null; bank_name: string | null; account_name: string | null; failure_reason: string | null; currency: string }) =>
  ({ status: r.status, currency: r.currency, ...(r.status === "active" ? { accountNumber: r.account_number, bankName: r.bank_name, accountName: r.account_name } : {}), ...(r.status === "failed" ? { reason: r.failure_reason } : {}) });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const body = await req.json().catch(() => ({}));
    const db = serviceClient();
    const CUR = "NGN";

    // Current state first: a repeat request is answered from it without touching the provider again.
    const { data: existing } = await db.from("virtual_accounts").select(COLS).eq("user_id", userId).eq("provider", "paystack").eq("currency", CUR).maybeSingle();
    if (existing?.status === "active") return jsonResponse({ ok: true, ...view(existing) });

    // Free-first launch policy: do not start DVA onboarding until the provider has approved
    // a compliant path that does not require paid customer identity validation. This is an
    // explicit server-side gate; hiding the form in the UI alone is not a security control.
    if (Deno.env.get("DVA_FREE_ONBOARDING_APPROVED") !== "true") {
      return jsonResponse({ ok: false, code: "dva_deferred", error: "Dedicated virtual-account setup is paused until Paystack confirms an approved no-cost customer-validation path." }, 503);
    }

    const fresh = existing?.status === "requested" && Date.now() - new Date(existing.requested_at ?? existing.created_at).getTime() < STALE_REQUEST_MS;
    if (fresh) return jsonResponse({ ok: true, ...view(existing), note: "Your account number is being set up. This usually takes a few minutes." }, 202);

    const cfg = providerConfig();
    if (!cfg) return jsonResponse({ ok: false, code: "provider_not_configured", error: "Adding money by bank transfer isn't available yet." }, 503);
    const { data: methods } = await db.rpc("country_payment_methods_available", { p_country: "NG" });
    if (!(methods ?? []).some((m: { method: string; provider: string; currency: string }) => m.method === "virtual_account" && m.provider === "paystack" && m.currency === CUR))
      return jsonResponse({ ok: false, code: "not_enabled", error: "Adding money by bank transfer isn't switched on for Nigeria yet." }, 503);

    const [{ data: profile }, { data: u }, { data: sum }] = await Promise.all([
      db.from("profiles").select("display_name, country").eq("id", userId).single(),
      db.auth.admin.getUserById(userId),
      db.rpc("verification_summary", { p_user: userId }),
    ]);
    const email = u?.user?.email;
    if (!email) throw new HttpError(409, "Your account needs an email address first.");
    if ((profile?.country ?? "NG") !== "NG") throw new HttpError(409, "Bank-transfer deposits are only available for Nigerian accounts right now.");
    if (Deno.env.get("DVA_REQUIRE_IDENTITY") !== "false" && !sum?.identity_verified)
      return jsonResponse({ ok: false, code: "verification_required", error: "Complete identity verification before you get an account number.", missing: ["identity"] }, 403);

    const validationRequired = dvaValidationRequired();
    const v = validateDvaInput(body, validationRequired);
    if (!v.ok) return jsonResponse({ ok: false, code: v.code, error: v.message }, 400);
    if (!holderMatchesUser(`${v.value.firstName} ${v.value.lastName}`, profile?.display_name ?? ""))
      return jsonResponse({ ok: false, code: "name_mismatch", error: "The name you entered doesn't match the name on your TES account." }, 409);
    await enforceRateLimit(db, userId, "virtual_account", { limit: 5, windowMs: 3_600_000 }, "requesting an account number");

    // Claim the request atomically: only one concurrent caller proceeds (insert wins, or a conditional update of a failed/stale row wins).
    const nowIso = new Date().toISOString();
    let row = existing as VaRecord | null;
    if (!row) {
      const ins = await db.from("virtual_accounts").insert({ user_id: userId, provider: "paystack", country: "NG", currency: CUR, status: "requested", requested_at: nowIso, consent_at: nowIso, consent_version: CONSENT_VERSION, validation_status: validationRequired ? "pending" : "not_required" }).select(COLS).single();
      if (ins.error || !ins.data) return jsonResponse({ ok: true, status: "requested", currency: CUR, note: "Your account number is being set up." }, 202);   // lost the race: someone else owns this request
      row = ins.data;
    } else {
      const cutoff = new Date(Date.now() - STALE_REQUEST_MS).toISOString();
      const claim = await db.from("virtual_accounts").update({ status: "requested", requested_at: nowIso, consent_at: nowIso, consent_version: CONSENT_VERSION, failure_reason: null, updated_at: nowIso }).eq("id", row!.id).or(`status.eq.failed,and(status.eq.requested,requested_at.lt.${cutoff})`).select(COLS);
      if (claim.error || !claim.data?.length) return jsonResponse({ ok: true, status: "requested", currency: CUR, note: "Your account number is being set up." }, 202);
      row = claim.data[0];
    }
    const mine = row!;
    await db.from("audit_log").insert({ actor_user_id: userId, action: "VIRTUAL_ACCOUNT_REQUESTED", entity_type: "virtual_account", entity_id: mine.id, metadata: { provider: "paystack", currency: CUR } });

    try {
      // 1. Paystack customer — saved before anything asynchronous can happen, so every later event maps to exactly this user.
      const c = await createOrGetCustomer(cfg, { email, firstName: v.value.firstName, lastName: v.value.lastName, phone: v.value.phone, userId });
      await db.from("virtual_accounts").update({ provider_customer_code: c.customerCode, updated_at: new Date().toISOString() }).eq("id", mine.id);
      mine.provider_customer_code = c.customerCode;

      // 2. Validation (BVN + bank account). Skipped when this customer already passed it, or the merchant category doesn't require it.
      if (validationRequired && mine.validation_status !== "passed" && !c.account) {
        await validateCustomer(cfg, c.customerCode, { firstName: v.value.firstName, lastName: v.value.lastName, bvn: v.value.bvn!, accountNumber: v.value.accountNumber!, bankCode: v.value.bankCode! });
        await db.from("virtual_accounts").update({ validation_status: "pending", updated_at: new Date().toISOString() }).eq("id", mine.id);
        return jsonResponse({ ok: true, status: "requested", currency: CUR, note: "We're verifying your details with the bank. Your account number appears here once that succeeds." }, 202);
      }
      // 3. Account.
      const r = await ensureAccount(db, cfg, mine, dvaPreferredBank(cfg.secretKey));
      const { data: now } = await db.from("virtual_accounts").select(COLS).eq("id", mine.id).single();
      return jsonResponse({ ok: r !== "failed", ...view(now), ...(r === "pending" ? { note: "Your account number is being set up. This usually takes a few minutes." } : {}) }, r === "failed" ? 409 : r === "pending" ? 202 : 200);
    } catch (e) {
      if (e instanceof ProviderError && e.definitive) {
        await failAccount(db, mine, e.message, validationRequired ? "failed" : undefined);
        return jsonResponse({ ok: false, status: "failed", code: "provider_rejected", error: actionableFailure(e.message) }, 409);
      }
      console.error("virtual account request outcome unknown");   // no payloads, no identifiers
      return jsonResponse({ ok: true, status: "requested", currency: CUR, note: "We're confirming this with the provider. Check back in a few minutes." }, 202);   // stays 'requested'; the owner may retry after the stale window
    }
  } catch (e) { return errorResponse(e); }
});
