import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, call, resolveAccount } from "../_shared/paymentProvider.ts";

/**
 * Creates the seller's Paystack subaccount after a verified bank destination exists.
 * This does not initiate a transfer. Paystack's subaccount code is only a settlement
 * destination under TES's primary merchant integration.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const userId = await getCallerId(req);
    // Seller subaccounts are not onboarded until TES has an approved payment model
    // that matches its delivery/acceptance commitments. Standard split settlement is not escrow.
    if (Deno.env.get("TES_MARKETPLACE_DIRECT_SPLIT_APPROVED") !== "true") {
      throw new HttpError(409, "Seller payment onboarding is temporarily paused while TES confirms a provider-approved settlement arrangement.");
    }

    const cfg = providerConfig();
    if (!cfg) throw new HttpError(503, "Marketplace payments are not configured.");
    const db = serviceClient();

    const { data: seller, error: sellerErr } = await db.from("seller_profiles")
      .select("user_id,business_name,verification_status,paystack_subaccount_code,marketplace_onboarding_status")
      .eq("user_id", userId).maybeSingle();
    if (sellerErr || !seller) throw new HttpError(404, "Seller profile not found.");
    if (seller.verification_status !== "verified") throw new HttpError(403, "Complete seller verification before payment onboarding.");
    if (seller.paystack_subaccount_code) {
      return jsonResponse({ status: seller.marketplace_onboarding_status, subaccountReady: seller.marketplace_onboarding_status === "active" });
    }

    const { data: payout, error: payoutErr } = await db.from("payout_profiles")
      .select("account_holder_name,bank_code,account_identifier,currency,country,verification_status")
      .eq("user_id", userId).eq("is_default", true).maybeSingle();
    if (payoutErr || !payout || payout.verification_status !== "verified" || payout.country !== "NG" || payout.currency !== "NGN" || !payout.bank_code) {
      throw new HttpError(409, "Add and verify your Nigerian bank account before seller payment onboarding.");
    }

    // Re-check the bank's current account-name response immediately before creating the subaccount.
    const resolved = await resolveAccount(cfg, { accountNumber: payout.account_identifier, bankCode: payout.bank_code });
    if (resolved.accountName.trim().toLowerCase() !== payout.account_holder_name.trim().toLowerCase()) {
      await db.from("seller_profiles").update({ marketplace_onboarding_status: "rejected" }).eq("user_id", userId);
      throw new HttpError(409, "The bank account name no longer matches the verified seller record. Contact support.");
    }

    const { data: profile } = await db.from("profiles").select("display_name").eq("id", userId).single();
    const businessName = String(seller.business_name || profile?.display_name || "").trim();
    if (!businessName) throw new HttpError(409, "A seller business/display name is required.");

    await db.from("seller_profiles").update({ marketplace_onboarding_status: "provider_pending" }).eq("user_id", userId);
    const data = await call(cfg, "/subaccount", {
      method: "POST",
      body: JSON.stringify({
        business_name: businessName,
        settlement_bank: payout.bank_code,
        account_number: payout.account_identifier,
        percentage_charge: 0
      })
    });

    const code = String(data?.subaccount_code ?? "");
    if (!/^ACCT_[A-Za-z0-9]+$/.test(code)) throw new HttpError(502, "Paystack did not return a valid seller subaccount code.");
    const { error: saveErr } = await db.from("seller_profiles").update({
      paystack_subaccount_code: code,
      marketplace_onboarding_status: "provider_pending",
      paystack_subaccount_verified_at: null
    }).eq("user_id", userId);
    if (saveErr) throw new HttpError(500, "The Paystack subaccount was created but TES could not save its reference. Contact support before retrying.");
    return jsonResponse({ status: "provider_pending", subaccountReady: false, message: "Paystack subaccount created. Marketplace checkout remains disabled until Paystack verification is confirmed." });
  } catch (e) {
    return errorResponse(e);
  }
});
