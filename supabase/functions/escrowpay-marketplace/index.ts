import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { requireServiceRole } from "../_shared/client.ts";
import { requireMfa } from "../_shared/mfaGuard.ts";
import { parseAdminRequirement } from "../_shared/mfa.ts";
import { createEscrowPayClient, EscrowPayError, unwrapData } from "../_shared/escrowpayClient.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";

const apiKey = () => Deno.env.get("ESCROWPAY_API_KEY") ?? Deno.env.get("ESCROWPAY_SECRET_KEY") ?? "";
const stableUuid = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32).split("");
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const raw = hex.join("");
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
};
const digest = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
};
const normalizeIdentityName = (value: unknown) => String(value ?? "")
  .normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim().split(/\\s+/).filter(Boolean).sort().join(" ");
const identityNameMatches = (profileName: unknown, verifiedName: unknown) => {
  const profile = normalizeIdentityName(profileName);
  const verified = normalizeIdentityName(verifiedName);
  return Boolean(profile && verified && profile === verified);
};
const minor = (value: unknown) => {
  const n = Number(value);
  const result = Math.round(n * 100);
  if (!Number.isSafeInteger(result) || result < 1) throw new HttpError(409, "Order amount is invalid.");
  return result;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const body = await req.json();
    const action = body?.action;
    const systemRelease = action === "system_release";
    const systemRefund = action === "system_refund";
    const adminRelease = action === "admin_release";
    if (systemRelease || systemRefund) requireServiceRole(req, "Automatic EscrowPay operation");
    const userId = systemRelease || systemRefund ? "system" : await getCallerId(req);
    const db = serviceClient();
    const key = apiKey();
    if (!key) throw new HttpError(503, "EscrowPay test credentials are not configured.");
    const ep = createEscrowPayClient(key);

    if (action === "get_setup_status") {
      const [{ data: participant }, { data: payout }] = await Promise.all([
        db.from("marketplace_provider_participants").select("verification_status,subject_type").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle(),
        db.from("marketplace_provider_payout_accounts").select("verification_status,payout_eligible,account_name_match,account_last4,bank_name").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").eq("is_default", true).maybeSingle(),
      ]);
      return jsonResponse({
        participantVerified: participant?.verification_status === "verified",
        participantStatus: participant?.verification_status ?? "not_started",
        subjectType: participant?.subject_type ?? null,
        payoutAccountVerified: payout?.verification_status === "verified" && payout?.payout_eligible === true && payout?.account_name_match === true,
        payoutStatus: payout?.verification_status ?? "not_started",
        accountLast4: payout?.account_last4 ?? null,
        bankName: payout?.bank_name ?? null,
      });
    }

    if (action === "list_banks") {
      await enforceRateLimit(db, userId, "escrowpay:list_banks:minute", { limit: 10, windowMs: 60_000 }, "checking the bank list");
      await enforceRateLimit(db, userId, "escrowpay:list_banks:daily", { limit: 100, windowMs: 86_400_000 }, "checking the bank list today");
      const response = unwrapData(await ep.request<Record<string, unknown>>("/banks"));
      const banks = Array.isArray(response.banks) ? response.banks : Array.isArray(response.items) ? response.items : [];
      return jsonResponse({ banks });
    }

    if (action === "onboard_participant") {
      await enforceRateLimit(db, userId, "escrowpay:onboard:10m", { limit: 1, windowMs: 600_000 }, "starting identity verification");
      await enforceRateLimit(db, userId, "escrowpay:onboard:daily", { limit: 3, windowMs: 86_400_000 }, "starting identity verification today");
      const { type, identifier, date_of_birth, company_type, consent } = body;
      if (!["nin", "bvn", "business_registration"].includes(type) || typeof identifier !== "string" || !identifier.trim() ||
          consent !== true || typeof body.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(body.idempotencyKey)) {
        throw new HttpError(400, "Valid identity details and explicit consent are required.");
      }
      const [{ data: authUserResult, error: authUserError }, { data: profile }] = await Promise.all([
        db.auth.admin.getUserById(userId),
        db.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
      ]);
      const authUser = authUserResult?.user;
      if (authUserError || !authUser?.email || !authUser.email_confirmed_at) {
        throw new HttpError(409, "Verify the email address on your TES account before identity onboarding.");
      }
      if (!profile?.display_name?.trim()) throw new HttpError(409, "Add your legal name to your TES profile before identity onboarding.");
      const consentReference = crypto.randomUUID();
      const acceptedAt = new Date().toISOString();
      const { error: consentError } = await db.from("marketplace_provider_consent_records").insert({
        consent_reference: consentReference, user_id: userId, provider_name: "escrowpay",
        consent_scope: "identity_verification", consent_version: "tes-escrowpay-identity-v1",
        identity_type: type, authenticated_email: authUser.email, accepted_at: acceptedAt,
      });
      if (consentError) throw new HttpError(500, "The identity-verification consent record could not be saved.");
      if (type !== "business_registration" && !/^\d{4}-\d{2}-\d{2}$/.test(String(date_of_birth ?? ""))) {
        throw new HttpError(400, "Date of birth must use YYYY-MM-DD.");
      }
      if (type === "business_registration" && !["rc", "bn", "it", "lp", "llp"].includes(company_type)) {
        throw new HttpError(400, "A valid CAC company type is required.");
      }
      const { data: existing } = await db.from("marketplace_provider_participants").select("party_id,verification_status")
        .eq("provider_name", "escrowpay").eq("provider_environment", "test").eq("user_id", userId).maybeSingle();
      if (existing?.verification_status === "verified") return jsonResponse({ verified: true, partyId: existing.party_id, reused: true });
      const requestBody = {
        type, identifier: identifier.trim(), email: authUser.email, external_reference: userId,
        consent: true, consent_reference: consentReference, country_code: "NG",
        ...(type === "business_registration" ? { company_type } : { date_of_birth }),
      };
      const response = await ep.request<Record<string, unknown>>("/parties/onboard", { method: "POST", body: requestBody, idempotencyKey: await stableUuid(`onboard:${userId}:${body.idempotencyKey}`) });
      const data = unwrapData(response);
      const party = (data.party && typeof data.party === "object" ? data.party : data) as Record<string, unknown>;
      let identity = (data.identity && typeof data.identity === "object" ? data.identity : {}) as Record<string, unknown>;
      const partyId = typeof party.id === "string" ? party.id : null;
      if (!partyId) throw new HttpError(502, "EscrowPay did not return a party identifier.");
      if (!identity.verification_details || typeof identity.verification_details !== "object") {
        const reread = unwrapData(await ep.request<Record<string, unknown>>(`/parties/${encodeURIComponent(partyId)}`));
        const rereadIdentity = (reread.identity && typeof reread.identity === "object" ? reread.identity : {}) as Record<string, unknown>;
        if (Object.keys(rereadIdentity).length) identity = rereadIdentity;
      }
      const identityStatus = String(identity.verification_status ?? party.verification_status ?? data.status ?? "").toLowerCase();
      const details = (identity.verification_details && typeof identity.verification_details === "object" ? identity.verification_details : {}) as Record<string, unknown>;
      const providerName = type === "business_registration"
        ? details.company_name
        : details.full_name ?? [details.first_name, details.middle_name, details.last_name].filter(Boolean).join(" ");
      const providerVerified = ["verified", "approved", "active"].includes(identityStatus);
      const verifiedNameMatch = providerVerified && identityNameMatches(profile.display_name, providerName);
      const verified = providerVerified && verifiedNameMatch;
      const { error } = await db.from("marketplace_provider_participants").upsert({
        user_id: userId, provider_name: "escrowpay", provider_environment: "test", party_id: partyId,
        subject_type: type === "business_registration" ? "business" : "individual",
        verification_status: verified ? "verified" : identityStatus === "rejected" || (providerVerified && !verifiedNameMatch) ? "rejected" : "pending",
        verified_name_match: verifiedNameMatch, verified_at: verified ? new Date().toISOString() : null,
        last_checked_at: new Date().toISOString(),
        safe_metadata: { masked_identifier: identity.masked_identifier ?? null, verification_reason: providerVerified && !verifiedNameMatch ? "profile_name_mismatch" : identity.verification_reason ?? null },
        updated_at: new Date().toISOString(),
      }, { onConflict: "provider_name,provider_environment,user_id" });
      if (error) throw new HttpError(500, "Could not save the provider verification outcome.");
      return jsonResponse({ verified, partyId, status: providerVerified && !verifiedNameMatch ? "name_mismatch" : identityStatus });
    }

    if (action === "register_payout_account") {
      await enforceRateLimit(db, userId, "escrowpay:payout-account:hour", { limit: 3, windowMs: 3_600_000 }, "registering payout accounts");
      await enforceRateLimit(db, userId, "escrowpay:payout-account:daily", { limit: 10, windowMs: 86_400_000 }, "registering payout accounts today");
      const { bank_code, account_number } = body;
      if (typeof bank_code !== "string" || !bank_code.trim() || typeof account_number !== "string" || !/^\d{10}$/.test(account_number)) {
        throw new HttpError(400, "Select a bank and enter a valid 10-digit account number.");
      }
      const { data: participant } = await db.from("marketplace_provider_participants").select("party_id,verification_status")
        .eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle();
      if (!participant || participant.verification_status !== "verified") throw new HttpError(409, "Complete EscrowPay participant verification first.");
      const accountFingerprint = (await digest(account_number)).slice(0, 24);
      const created = await ep.request<Record<string, unknown>>("/payout-accounts", {
        method: "POST", idempotencyKey: await stableUuid(`payout:${userId}:${bank_code}:${accountFingerprint}`),
        body: { owner_type: "party", owner_id: participant.party_id, bank_code: bank_code.trim(), account_number, is_default: true },
      });
      const account = unwrapData(created);
      const payoutId = typeof account.id === "string" ? account.id : typeof account.payout_account_id === "string" ? account.payout_account_id : null;
      if (!payoutId) throw new HttpError(502, "EscrowPay did not return a payout account identifier.");
      await ep.request(`/payout-accounts/${encodeURIComponent(payoutId)}/verify`, { method: "POST", idempotencyKey: await stableUuid(`payout-verify:${payoutId}`) });
      const checked = unwrapData(await ep.request<Record<string, unknown>>(`/payout-accounts/${encodeURIComponent(payoutId)}`));
      const eligible = checked.payout_eligible === true || checked.eligible === true;
      const status = String(checked.status ?? checked.verification_status ?? "").toLowerCase();
      const nameMatch = checked.account_name_match === true || checked.name_match === true;
      const verified = eligible && nameMatch && ["verified", "active", "eligible"].includes(status);
      const { error } = await db.from("marketplace_provider_payout_accounts").upsert({
        user_id: userId, provider_name: "escrowpay", provider_environment: "test", provider_party_id: participant.party_id,
        payout_account_id: payoutId, bank_code: bank_code.trim(),
        bank_name: typeof checked.bank_name === "string" ? checked.bank_name : null,
        account_last4: account_number.slice(-4), account_name_match: nameMatch,
        verification_status: verified ? "verified" : "pending", payout_eligible: eligible, is_default: true,
        safe_metadata: { status: checked.status ?? checked.verification_status ?? null, name_match_reported: checked.account_name_match ?? checked.name_match ?? null },
        updated_at: new Date().toISOString(),
      }, { onConflict: "provider_name,provider_environment,payout_account_id" });
      if (error) throw new HttpError(500, "Could not save the verified payout account.");
      return jsonResponse({ verified, payoutEligible: eligible, payoutAccountId: payoutId, accountLast4: account_number.slice(-4) });
    }

    if (action === "create_checkout") {
      await enforceRateLimit(db, userId, "escrowpay:checkout:hour", { limit: 5, windowMs: 3_600_000 }, "starting checkouts");
      await enforceRateLimit(db, userId, "escrowpay:checkout:daily", { limit: 20, windowMs: 86_400_000 }, "starting checkouts today");
      const orderId = body.orderId;
      if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
      const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,status,total,currency,fulfillment_type,terms_accepted_at,buyer_purchase_terms_accepted_at,platform_commission_pct,marketplace_resolution_status,delivery_fee,agent_id,deal_agent_id").eq("id", orderId).maybeSingle();
      if (!order) throw new HttpError(404, "Order not found.");
      if (order.buyer_id === order.seller_id) throw new HttpError(409, "A buyer cannot purchase their own order.");
      if (!["pickup", "seller_delivery"].includes(String(order.fulfillment_type ?? ""))) throw new HttpError(409, "EscrowPay checkout is available only for orders explicitly agreed as pickup or seller delivery.");
      if (order.buyer_id !== userId) throw new HttpError(403, "Only the buyer can start checkout.");
      if (!["SUBMITTED", "APPROVED"].includes(order.status) || (!order.terms_accepted_at && !order.buyer_purchase_terms_accepted_at)) throw new HttpError(409, "The order and its terms must be accepted before checkout.");
      if (order.currency !== "NGN") throw new HttpError(409, "Only NGN orders are supported.");
      if (Number(order.delivery_fee ?? 0) > 0 || order.agent_id || order.deal_agent_id) {
        throw new HttpError(409, "This order has a delivery fee or additional payee. The separate EscrowPay multi-beneficiary delivery transaction is not enabled yet; checkout is blocked rather than misdirecting those funds.");
      }
      if (order.marketplace_resolution_status === "open") throw new HttpError(409, "This order is under dispute.");
      const [{ data: buyer }, { data: seller }, { data: sellerPayout }, { data: payment }] = await Promise.all([
        db.from("marketplace_provider_participants").select("party_id,verification_status").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle(),
        db.from("marketplace_provider_participants").select("party_id,verification_status").eq("user_id", order.seller_id).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle(),
        db.from("marketplace_provider_payout_accounts").select("payout_account_id,payout_eligible,verification_status,account_name_match").eq("user_id", order.seller_id).eq("provider_name", "escrowpay").eq("provider_environment", "test").eq("is_default", true).maybeSingle(),
        db.from("payments").select("id,status,provider_name,payment_model,provider_transaction_id,provider_checkout_url,provider_last_status").eq("order_id", orderId).eq("payer_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (!buyer || buyer.verification_status !== "verified" || !seller || seller.verification_status !== "verified") throw new HttpError(409, "Both buyer and seller must complete EscrowPay verification.");
      if (!sellerPayout || sellerPayout.verification_status !== "verified" || !sellerPayout.payout_eligible || sellerPayout.account_name_match !== true) throw new HttpError(409, "Seller must have a verified, eligible payout account with a provider-confirmed account-name match.");
      if (payment?.provider_transaction_id && payment.provider_checkout_url) return jsonResponse({ checkoutUrl: payment.provider_checkout_url, transactionId: payment.provider_transaction_id, reused: true });
      const amountMinor = minor(order.total);
      const commissionBps = Math.round(Number(order.platform_commission_pct ?? 0) * 100);
      if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10000) throw new HttpError(409, "Marketplace commission is invalid.");
      const transaction = unwrapData(await ep.request<Record<string, unknown>>("/transactions", {
        method: "POST", idempotencyKey: await stableUuid(`order:${orderId}:create`),
        body: {
          type: "standard", amount_minor: amountMinor, currency: "NGN", funding_mode: "exact",
          payer: { party_type: "party", party_id: buyer.party_id },
          beneficiary: { party_type: "party", party_id: seller.party_id },
          payout_account_id: sellerPayout.payout_account_id,
          payout_preference: "manual",
          release_policy: "manual_only", refund_policy: "manual_only",
          marketplace_commission_bps: commissionBps,
          external_reference: orderId, description: `TES marketplace order ${orderId}`,
          metadata: { tes_order_id: orderId },
        },
      }));
      const transactionId = typeof transaction.id === "string" ? transaction.id : typeof transaction.transaction_id === "string" ? transaction.transaction_id : null;
      if (!transactionId) throw new HttpError(502, "EscrowPay did not return a transaction identifier.");
      const fresh = unwrapData(await ep.transaction(transactionId));
      const version = Number(fresh.version ?? transaction.version);
      if (!Number.isInteger(version)) throw new HttpError(502, "EscrowPay transaction version is unavailable; activation was not attempted.");
      await ep.request(`/transactions/${encodeURIComponent(transactionId)}/activate`, { method: "POST", idempotencyKey: await stableUuid(`order:${orderId}:activate`), body: { version } });
      const session = unwrapData(await ep.request<Record<string, unknown>>(`/transactions/${encodeURIComponent(transactionId)}/checkout-sessions`, {
        method: "POST", idempotencyKey: await stableUuid(`order:${orderId}:checkout`), body: { allowed_channels: ["bank_transfer"] },
      }));
      const checkoutUrl = typeof session.checkout_url === "string" ? session.checkout_url : null;
      if (!checkoutUrl) throw new HttpError(502, "EscrowPay created the checkout session but returned no recognized hosted checkout URL. Do not create another payment.");
      const patch = {
        provider: "escrowpay", provider_name: "escrowpay", provider_environment: "test",
        provider_transaction_id: transactionId, provider_checkout_reference: typeof session.id === "string" ? session.id : null,
        provider_checkout_url: checkoutUrl, provider_last_status: "awaiting_funding",
        payment_model: "escrowpay_marketplace", status: "processing",
      };
      if (payment?.id) {
        const { error } = await db.from("payments").update(patch).eq("id", payment.id);
        if (error) throw new HttpError(500, "Checkout was created but TES could not save the payment link. Contact support; do not start another checkout.");
      } else {
        const { error } = await db.from("payments").insert({
          order_id: orderId, payer_id: userId, payee_id: order.seller_id, rail: "bank_transfer",
          amount: Number(order.total), currency: "NGN",
          ...patch, provider_settlement_status: "pending", refund_status: "not_requested",
          provider_metadata: { order_reference: orderId },
        });
        if (error) throw new HttpError(500, "Checkout was created but TES could not save the payment link. Contact support; do not start another checkout.");
      }
      return jsonResponse({ checkoutUrl, transactionId, environment: "test" });
    }

    if (action === "reconcile") {
      await enforceRateLimit(db, userId, "escrowpay:reconcile:hour", { limit: 30, windowMs: 3_600_000 }, "checking payment reconciliation");
      await enforceRateLimit(db, userId, "escrowpay:reconcile:daily", { limit: 120, windowMs: 86_400_000 }, "checking payment reconciliation today");
      const transactionId = body.transactionId;
      if (typeof transactionId !== "string") throw new HttpError(400, "transactionId is required.");
      const { data: payment } = await db.from("payments").select("id,order_id,provider_transaction_id,provider_funded_amount,provider_released_amount,provider_refunded_amount").eq("provider_name", "escrowpay").eq("provider_transaction_id", transactionId).maybeSingle();
      if (!payment) throw new HttpError(404, "EscrowPay payment not found.");
      const { data: order } = await db.from("orders").select("buyer_id,seller_id,status").eq("id", payment.order_id).single();
      if (!order || (order.buyer_id !== userId && order.seller_id !== userId)) throw new HttpError(403, "Only order participants can view reconciliation.");
      const tx = unwrapData(await ep.transaction(transactionId));
      const status = String(tx.status ?? "").toLowerCase();
      const fundedMinor = Number(tx.funded_minor ?? 0);
      const { error } = await db.from("payments").update({
        provider_last_status: status, provider_funded_amount: Number.isFinite(fundedMinor) ? fundedMinor / 100 : null,
        provider_funded_at: status === "funded" ? new Date().toISOString() : null,
      }).eq("id", payment.id);
      if (error) throw new HttpError(500, "Could not save provider status.");
      if (status === "funded") {
        const { error: orderUpdateError } = await db.from("orders").update({ status: "FUNDED" }).eq("id", payment.order_id).in("status", ["SUBMITTED", "APPROVED"]);
        if (orderUpdateError) throw new HttpError(500, "Provider funding was confirmed but the order status could not be updated. Reconciliation is required.");
      }
      return jsonResponse({ status, fundedMinor, transactionId, providerUpdatedAt: tx.updated_at ?? null });
    }

    if (action === "release" || action === "refund" || action === "system_release" || action === "system_refund" || action === "admin_release") {
      const orderId = body.orderId;
      if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
      const { data: payment } = await db.from("payments").select("*")
        .eq("provider_name", "escrowpay").eq("provider_environment", "test")
        .eq("payment_model", "escrowpay_marketplace").eq("order_id", orderId).maybeSingle();
      if (!payment?.provider_transaction_id) throw new HttpError(404, "EscrowPay payment was not found.");
      const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
      if (!order) throw new HttpError(404, "Order was not found.");
      if (action === "release" || action === "system_release" || action === "admin_release") {
        if (Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true") {
          throw new HttpError(503, "Provider payout destination has not been verified in sandbox. No release was sent.", "release_destination_unverified");
        }
      }
      if (action === "refund" || action === "system_refund") {
        if (Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true") {
          throw new HttpError(503, "Provider refund-to-original-payer behaviour has not been verified in sandbox. No refund was sent.", "refund_behaviour_unverified");
        }
      }
      const tx = unwrapData(await ep.transaction(payment.provider_transaction_id));
      const txStatus = String(tx.status ?? "").toLowerCase();
      const underReview = ["under_review", "compliance_hold", "administrative_hold", "on_hold", "held"].includes(txStatus) ||
        tx.compliance_hold === true || tx.administrative_hold === true || tx.hold_active === true;
      if (underReview) throw new HttpError(409, "EscrowPay has placed this transaction under review. No funds operation was sent.", "compliance_hold");
      const releaseOperation = ["release", "system_release", "admin_release"].includes(action);
      const allowedStatuses = releaseOperation ? ["funded", "partially_released"] : ["funded", "partially_refunded"];
      if (!allowedStatuses.includes(txStatus)) throw new HttpError(409, "Provider status is not eligible for this funds operation. Reconcile the transaction before moving funds.", "funding_not_final");

      const fundedMinor = Number(tx.funded_minor ?? 0);
      const releasedMinor = Number(tx.released_minor ?? tx.released_amount_minor ?? 0);
      const refundedMinor = Number(tx.refunded_minor ?? tx.refunded_amount_minor ?? 0);
      const availableMinor = Number(tx.escrow_held_minor ?? tx.available_minor ?? (fundedMinor - releasedMinor - refundedMinor));
      if (![fundedMinor, releasedMinor, refundedMinor, availableMinor].every(Number.isSafeInteger) ||
          fundedMinor <= 0 || releasedMinor < 0 || refundedMinor < 0 || availableMinor <= 0 ||
          availableMinor > fundedMinor - releasedMinor - refundedMinor) {
        throw new HttpError(409, "EscrowPay did not return a consistent held-funds balance. No funds operation was sent.", "provider_balance_unverified");
      }

      if (action === "release" || action === "system_release" || action === "admin_release") {
        if (adminRelease) {
          const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", userId).maybeSingle();
          if (!admin?.is_platform_admin) throw new HttpError(403, "Only a platform administrator can execute a dispute release.");
          await requireMfa(req, db, userId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
          if (order.status !== "DISPUTED" || !["closed_no_refund","approved_for_provider_refund"].includes(order.marketplace_resolution_status)) {
            throw new HttpError(409, "Dispute release requires a recorded seller-favourable resolution.");
          }
        } else {
          if (!systemRelease && order.buyer_id !== userId) throw new HttpError(403, "Only the buyer can authorize an early or scheduled release.");
          if (order.status !== "DELIVERED_PENDING_REVIEW" || !order.receipt_confirmed_at || order.marketplace_resolution_status === "open") {
            throw new HttpError(409, "Release requires confirmed delivery, a valid inspection state and no open dispute.");
          }
        }
        const early = !systemRelease && !adminRelease && body.early === true;
        const inspectionEnd = order.inspection_ends_at ? new Date(order.inspection_ends_at).getTime() : 0;
        if (!early && !systemRelease && !adminRelease && inspectionEnd > Date.now()) throw new HttpError(409, "The inspection period has not ended.");
        const amountMinor = body.amountMinor === undefined ? availableMinor : Number(body.amountMinor);
        if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new HttpError(400, "Release amount must be a positive integer in minor units.");
        const operation = amountMinor === availableMinor ? "release" : "partial_release";
        const idempotencyKey = await stableUuid(`tes:${operation}:${orderId}:${amountMinor}`);
        const fingerprint = await digest(`${payment.provider_transaction_id}:${operation}:${amountMinor}:NGN`);
        const { data: prior } = await db.from("marketplace_provider_operations").select("id,status,response_summary")
          .eq("idempotency_key", idempotencyKey).maybeSingle();
        if (prior?.status === "succeeded") return jsonResponse({ ok: true, reused: true, operation: prior.response_summary });
        const priorSummary = prior?.response_summary && typeof prior.response_summary === "object" ? prior.response_summary as Record<string, unknown> : {};
        const baselineReleased = Number(priorSummary.baseline_released_minor ?? releasedMinor);
        if (prior && releasedMinor >= baselineReleased + amountMinor) {
          const summary = { ...priorSummary, reconciled_released_minor: releasedMinor, fully_released: releasedMinor >= fundedMinor - refundedMinor };
          await db.from("marketplace_provider_operations").update({ status: "succeeded", response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", prior.id);
          return jsonResponse({ ok: true, reused: true, operation: summary });
        }
        if (prior && ["processing", "under_review"].includes(prior.status)) throw new HttpError(409, "A previous release attempt is unresolved. Reconcile provider status before retrying.");
        if (amountMinor > availableMinor) throw new HttpError(400, "Release amount exceeds provider-confirmed held funds.");
        const { data: lockAcquired, error: lockError } = await db.rpc("claim_marketplace_provider_operation_lock", {
          p_order_id: orderId, p_lock_id: idempotencyKey, p_operation: operation,
        });
        if (lockError || lockAcquired !== true) throw new HttpError(409, "Another funds operation is already active for this order. Reconcile it before trying again.", "order_operation_locked");
        if (prior?.status === "unknown") {
          const { error: priorUpdateError } = await db.from("marketplace_provider_operations").update({ status: "processing", updated_at: new Date().toISOString() }).eq("id", prior.id);
          if (priorUpdateError) {
            await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
            throw new HttpError(500, "Could not resume the unresolved release operation.");
          }
        }
        if (!prior) {
          const { error: journalError } = await db.from("marketplace_provider_operations").insert({
            order_id: orderId, payment_id: payment.id, provider_name: "escrowpay", operation,
            idempotency_key: idempotencyKey, request_fingerprint: fingerprint, status: "processing",
            amount_minor: amountMinor, currency: "NGN", requested_by: systemRelease ? null : userId,
            response_summary: { baseline_released_minor: releasedMinor, baseline_refunded_minor: refundedMinor },
          });
          if (journalError) {
            await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
            throw new HttpError(409, "A concurrent release operation exists. Reconcile before retrying.");
          }
        }
        try {
          const result = unwrapData(await ep.request<Record<string, unknown>>(
            `/transactions/${encodeURIComponent(payment.provider_transaction_id)}/releases`,
            { method: "POST", idempotencyKey, body: { amount_minor: amountMinor, reason: early ? "Buyer confirmed receipt and authorized early release" : "Inspection period ended without a dispute" } },
          ));
          const confirmed = unwrapData(await ep.transaction(payment.provider_transaction_id));
          const nowReleased = Number(confirmed.released_minor ?? confirmed.released_amount_minor ?? 0);
          if (!Number.isSafeInteger(nowReleased) || nowReleased < releasedMinor + amountMinor) {
            await db.from("marketplace_provider_operations").update({ status: "unknown", response_summary: { provider_response_received: true, reconciliation_required: true }, updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
            throw new HttpError(503, "Release was accepted but provider reconciliation has not confirmed it. Do not retry manually.");
          }
          const totalReleased = nowReleased / 100;
          const allReleased = nowReleased >= fundedMinor - refundedMinor;
          await db.from("payments").update({
            provider_released_amount: totalReleased, provider_released_at: allReleased ? new Date().toISOString() : null,
            provider_last_status: String(confirmed.status ?? txStatus), provider_settlement_status: allReleased ? "settled" : "pending",
            status: allReleased ? "settled" : "processing", settled_at: allReleased ? new Date().toISOString() : null,
          }).eq("id", payment.id);
          if (allReleased) {
            const orderUpdate = db.from("orders").update({
              status: "SETTLED", settled_at: new Date().toISOString(),
              settlement_reason: adminRelease ? "dispute_resolved" : early ? "receipt_confirmed" : "window_expired",
              ...(adminRelease ? { marketplace_resolution_status: "closed_no_refund" } : {}),
            }).eq("id", orderId);
            if (adminRelease) await orderUpdate.eq("status", "DISPUTED");
            else await orderUpdate.eq("status", "DELIVERED_PENDING_REVIEW");
          }
          const summary = { provider_release_id: result.id ?? result.release_id ?? null, released_minor: nowReleased, fully_released: allReleased };
          await db.from("marketplace_provider_operations").update({ status: "succeeded", provider_operation_id: String(summary.provider_release_id ?? ""), response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
          return jsonResponse({ ok: true, ...summary });
        } catch (e) {
          await db.from("marketplace_provider_operations").update({ status: e instanceof EscrowPayError && e.status < 500 ? "failed" : "unknown", response_summary: { outcome: "reconciliation_required" }, updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
          throw e;
        } finally {
          await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
        }
      }

      if (!systemRefund) {
        const { data: admin } = await db.from("profiles").select("is_platform_admin").eq("id", userId).maybeSingle();
        if (!admin?.is_platform_admin) throw new HttpError(403, "Only an authorized platform administrator can execute an approved provider refund.");
        await requireMfa(req, db, userId, parseAdminRequirement(Deno.env.get("MFA_ADMIN_POLICY")));
      }
      if (order.marketplace_resolution_status !== "approved_for_provider_refund" || !["DISPUTED", "CANCELLED"].includes(order.status)) {
        throw new HttpError(409, "Refund requires an approved dispute or cancellation outcome.");
      }
      const { data: refundRequest } = await db.from("marketplace_refund_requests").select("id,reason,status")
        .eq("order_id", orderId).eq("payment_id", payment.id).eq("status", "approved_for_provider_refund")
        .order("requested_at", { ascending: false }).limit(1).maybeSingle();
      if (!refundRequest) throw new HttpError(409, "No approved refund request exists for this order.");
      const amountMinor = Number(body.amountMinor ?? availableMinor);
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new HttpError(400, "Refund amount must be a positive integer in minor units.");
      const idempotencyKey = await stableUuid(`tes:refund:${orderId}:${amountMinor}`);
      const fingerprint = await digest(`${payment.provider_transaction_id}:refund:${amountMinor}:escrow_held:NGN`);
      const { data: prior } = await db.from("marketplace_provider_operations").select("id,status,response_summary")
        .eq("idempotency_key", idempotencyKey).maybeSingle();
      if (prior?.status === "succeeded") return jsonResponse({ ok: true, reused: true, operation: prior.response_summary });
      const priorSummary = prior?.response_summary && typeof prior.response_summary === "object" ? prior.response_summary as Record<string, unknown> : {};
      if (releasedMinor !== 0) throw new HttpError(409, "Refunds are prohibited after any amount has been released.");
      const baselineRefunded = Number(priorSummary.baseline_refunded_minor ?? refundedMinor);
      if (prior && refundedMinor >= baselineRefunded + amountMinor) {
        const summary = { ...priorSummary, reconciled_refunded_minor: refundedMinor, fully_refunded: refundedMinor >= fundedMinor - releasedMinor };
        await db.from("marketplace_provider_operations").update({ status: "succeeded", response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", prior.id);
        return jsonResponse({ ok: true, reused: true, operation: summary });
      }
      if (prior && ["processing", "under_review"].includes(prior.status)) throw new HttpError(409, "A previous refund attempt is unresolved. Reconcile provider status before retrying.");
      if (amountMinor > availableMinor) throw new HttpError(400, "Refund amount exceeds provider-confirmed held funds.");
      const { data: lockAcquired, error: lockError } = await db.rpc("claim_marketplace_provider_operation_lock", {
        p_order_id: orderId, p_lock_id: idempotencyKey, p_operation: "refund",
      });
      if (lockError || lockAcquired !== true) throw new HttpError(409, "Another funds operation is already active for this order. Reconcile it before trying again.", "order_operation_locked");
      if (prior?.status === "unknown") {
        const { error: priorUpdateError } = await db.from("marketplace_provider_operations").update({ status: "processing", updated_at: new Date().toISOString() }).eq("id", prior.id);
        if (priorUpdateError) {
          await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
          throw new HttpError(500, "Could not resume the unresolved refund operation.");
        }
      }
      if (!prior) {
        const { error: journalError } = await db.from("marketplace_provider_operations").insert({
          order_id: orderId, payment_id: payment.id, provider_name: "escrowpay", operation: "refund",
          idempotency_key: idempotencyKey, request_fingerprint: fingerprint, status: "processing",
          amount_minor: amountMinor, currency: "NGN", requested_by: systemRefund ? null : userId,
          response_summary: { baseline_released_minor: releasedMinor, baseline_refunded_minor: refundedMinor },
        });
        if (journalError) {
          await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
          throw new HttpError(409, "A concurrent refund operation exists. Reconcile before retrying.");
        }
      }
      try {
        const result = unwrapData(await ep.request<Record<string, unknown>>(
          `/transactions/${encodeURIComponent(payment.provider_transaction_id)}/refunds`,
          { method: "POST", idempotencyKey, body: { amount_minor: amountMinor, source: "escrow_held", reason: String(refundRequest.reason ?? "TES approved refund") } },
        ));
        const confirmed = unwrapData(await ep.transaction(payment.provider_transaction_id));
        const nowRefunded = Number(confirmed.refunded_minor ?? confirmed.refunded_amount_minor ?? 0);
        if (!Number.isSafeInteger(nowRefunded) || nowRefunded < refundedMinor + amountMinor) {
          await db.from("marketplace_provider_operations").update({ status: "unknown", response_summary: { provider_response_received: true, reconciliation_required: true }, updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
          throw new HttpError(503, "Refund was accepted but provider reconciliation has not confirmed it. Do not retry manually.");
        }
        const allRefunded = nowRefunded >= fundedMinor - releasedMinor;

        await db.from("payments").update({
          provider_refunded_amount: nowRefunded / 100, provider_refunded_at: allRefunded ? new Date().toISOString() : null,
          provider_last_status: String(confirmed.status ?? txStatus), refund_status: allRefunded ? "succeeded" : "processing",
          provider_settlement_status: allRefunded && releasedMinor > 0 ? "settled" : "pending",
          status: allRefunded ? "refunded" : "processing",
        }).eq("id", payment.id);
        if (allRefunded) await db.from("orders").update({
          status: "REFUNDED", marketplace_resolution_status: "provider_refunded",
        }).eq("id", orderId);
        await db.from("marketplace_refund_requests").update({
          status: allRefunded ? "refunded" : "provider_pending", provider_reference: payment.provider_transaction_id,
          provider_refund_id: String(result.id ?? result.refund_id ?? ""), provider_response: { status: confirmed.status ?? null, refunded_minor: nowRefunded },
          completed_at: allRefunded ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
        }).eq("id", refundRequest.id);
        const summary = { provider_refund_id: result.id ?? result.refund_id ?? null, refunded_minor: nowRefunded, fully_refunded: allRefunded, destination: "original_payer" };
        await db.from("marketplace_provider_operations").update({ status: "succeeded", provider_operation_id: String(summary.provider_refund_id ?? ""), response_summary: summary, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
        return jsonResponse({ ok: true, ...summary });
      } catch (e) {
        await db.from("marketplace_provider_operations").update({ status: e instanceof EscrowPayError && e.status < 500 ? "failed" : "unknown", response_summary: { outcome: "reconciliation_required" }, updated_at: new Date().toISOString() }).eq("idempotency_key", idempotencyKey);
        throw e;
      } finally {
        await db.rpc("release_marketplace_provider_operation_lock", { p_order_id: orderId, p_lock_id: idempotencyKey });
      }
    }

    throw new HttpError(400, "Unknown action.");
  } catch (e) {
    if (e instanceof EscrowPayError) return errorResponse(new HttpError(e.status, e.message, e.code));
    return errorResponse(e);
  }
});
