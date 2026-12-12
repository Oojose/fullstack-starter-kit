import { getCallerId, serviceClient, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { holderMatchesUser } from "../_shared/withdrawal.ts";
import { providerConfig, listBanks, resolveAccount, createRecipient } from "../_shared/paymentProvider.ts";

/**
 * Verify and save a customer's own Nigerian payout account.
 * Paystack's /bank/resolve endpoint is free. This verifies the bank destination/name match only;
 * it is not BVN/NIN, AML or regulatory KYC. No transfer is initiated here.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const userId = await getCallerId(req);
    const body = await req.json().catch(() => ({}));
    const bankCode = String(body?.bankCode ?? "").trim();
    const accountNumber = String(body?.accountNumber ?? "").replace(/\s/g, "");
    if (!/^[A-Za-z0-9]{2,12}$/.test(bankCode)) throw new HttpError(400, "Choose a valid Nigerian bank.");
    if (!/^\d{10}$/.test(accountNumber)) throw new HttpError(400, "Enter a valid 10-digit Nigerian account number.");

    const cfg = providerConfig();
    if (!cfg) throw new HttpError(503, "Free bank-name lookup is not configured yet. TES needs the Paystack secret key in Supabase.");
    const db = serviceClient();
    await enforceRateLimit(db, userId, "payout_account_resolve", { limit: 8, windowMs: 15 * 60_000 }, "checking bank account details");

    const [{ data: profile }, banks] = await Promise.all([
      db.from("profiles").select("display_name,country").eq("id", userId).single(),
      listBanks(cfg),
    ]);
    if ((profile?.country ?? "NG") !== "NG") throw new HttpError(400, "Nigerian bank accounts are available only for Nigerian profiles.");
    const bank = banks.find((b) => b.code === bankCode);
    if (!bank) throw new HttpError(400, "Choose a bank from the current Nigerian bank list.");

    const resolved = await resolveAccount(cfg, { accountNumber, bankCode });
    if (!resolved.accountName || !holderMatchesUser(resolved.accountName, profile?.display_name ?? "")) {
      throw new HttpError(409, "The bank-confirmed account name does not match your TES profile. Check the account details or update your profile before continuing.");
    }

    // Recipient creation stores a reusable Paystack destination; it does not move money or initiate a transfer.
    const { recipientCode } = await createRecipient(cfg, { name: resolved.accountName, accountNumber, bankCode });
    const { data: existing } = await db.from("payout_profiles").select("id,verification_status,details_changed_at").eq("user_id", userId).eq("bank_code", bankCode).eq("account_identifier", accountNumber).maybeSingle();
    let payoutId: string;
    if (existing) {
      // First update the destination details. The database guard deliberately resets verification
      // when any beneficiary detail changes; only a separate trusted service-role update may re-verify it.
      const { error: detailsError } = await db.from("payout_profiles").update({
        account_holder_name: resolved.accountName,
        bank_name: bank.name,
        recipient_code: recipientCode,
      }).eq("id", existing.id).eq("user_id", userId);
      if (detailsError) throw new HttpError(500, "The bank account details could not be saved. Please try again.");
      const { error: verifyError } = await db.from("payout_profiles").update({
        verification_status: "verified",
        verified_at: new Date().toISOString(),
      }).eq("id", existing.id).eq("user_id", userId);
      if (verifyError) throw new HttpError(500, "The bank account was saved but verification could not be completed. Contact TES support.");
      payoutId = existing.id;
    } else {
      const { data: inserted, error } = await db.from("payout_profiles").insert({
        user_id: userId,
        account_holder_name: resolved.accountName,
        bank_name: bank.name,
        account_identifier: accountNumber,
        bank_code: bankCode,
        recipient_code: recipientCode,
        currency: "NGN",
        country: "NG",
        is_default: false,
      }).select("id").single();
      if (error || !inserted) throw new HttpError(500, "The verified bank account could not be saved. Please try again.");
      // The payout guard intentionally forces every new row to unverified; service-role confirmation is the only trusted promotion.
      const { error: verifyError } = await db.from("payout_profiles").update({
        verification_status: "verified",
        verified_at: new Date().toISOString(),
      }).eq("id", inserted.id).eq("user_id", userId);
      if (verifyError) throw new HttpError(500, "The bank account was saved but verification could not be completed. Contact TES support.");
      payoutId = inserted.id;
    }

    await db.from("audit_log").insert({
      actor_user_id: userId,
      action: "PAYOUT_ACCOUNT_VERIFIED_BY_BANK_RESOLUTION",
      entity_type: "payout_profile",
      entity_id: payoutId,
      metadata: { provider: "paystack", bank_code: bankCode, account_last4: accountNumber.slice(-4), verification_scope: "bank_account_name_match_only" },
    });
    return jsonResponse({ ok: true, id: payoutId, bankName: bank.name, accountHolderName: resolved.accountName });
  } catch (e) { return errorResponse(e); }
});
