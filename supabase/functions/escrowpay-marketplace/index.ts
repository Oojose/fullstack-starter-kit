import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { createEscrowPayClient, EscrowPayError, unwrapData } from "../_shared/escrowpayClient.ts";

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
    const userId = await getCallerId(req);
    const body = await req.json();
    const action = body?.action;
    const db = serviceClient();
    const key = apiKey();
    if (!key) throw new HttpError(503, "EscrowPay test credentials are not configured.");
    const ep = createEscrowPayClient(key);

    if (action === "get_setup_status") {
      const [{ data: participant }, { data: payout }] = await Promise.all([
        db.from("marketplace_provider_participants").select("verification_status,subject_type").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle(),
        db.from("marketplace_provider_payout_accounts").select("verification_status,payout_eligible,account_last4,bank_name").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").eq("is_default", true).maybeSingle(),
      ]);
      return jsonResponse({
        participantVerified: participant?.verification_status === "verified",
        participantStatus: participant?.verification_status ?? "not_started",
        subjectType: participant?.subject_type ?? null,
        payoutAccountVerified: payout?.verification_status === "verified" && payout?.payout_eligible === true,
        payoutStatus: payout?.verification_status ?? "not_started",
        accountLast4: payout?.account_last4 ?? null,
        bankName: payout?.bank_name ?? null,
      });
    }

    if (action === "list_banks") {
      const response = unwrapData(await ep.request<Record<string, unknown>>("/banks"));
      const banks = Array.isArray(response.banks) ? response.banks : Array.isArray(response.items) ? response.items : [];
      return jsonResponse({ banks });
    }

    if (action === "onboard_participant") {
      const { type, identifier, date_of_birth, company_type, email, consent, consent_reference } = body;
      if (!["nin", "bvn", "business_registration"].includes(type) || typeof identifier !== "string" || !identifier.trim() ||
          typeof email !== "string" || !email.includes("@") || consent !== true || typeof consent_reference !== "string" || !consent_reference.trim() || typeof body.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(body.idempotencyKey)) {
        throw new HttpError(400, "Valid identity details, email, explicit consent and consent reference are required.");
      }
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
        type, identifier: identifier.trim(), email: email.trim(), external_reference: userId,
        consent: true, consent_reference: consent_reference.trim(), country_code: "NG",
        ...(type === "business_registration" ? { company_type } : { date_of_birth }),
      };
      const response = await ep.request<Record<string, unknown>>("/parties/onboard", { method: "POST", body: requestBody, idempotencyKey: await stableUuid(`onboard:${userId}:${body.idempotencyKey}`) });
      const data = unwrapData(response);
      const party = (data.party && typeof data.party === "object" ? data.party : data) as Record<string, unknown>;
      const identity = (data.identity && typeof data.identity === "object" ? data.identity : {}) as Record<string, unknown>;
      const partyId = typeof party.id === "string" ? party.id : null;
      const identityStatus = String(identity.verification_status ?? party.verification_status ?? data.status ?? "").toLowerCase();
      if (!partyId) throw new HttpError(502, "EscrowPay did not return a party identifier.");
      const verified = ["verified", "approved", "active"].includes(identityStatus);
      const { error } = await db.from("marketplace_provider_participants").upsert({
        user_id: userId, provider_name: "escrowpay", provider_environment: "test", party_id: partyId,
        subject_type: type === "business_registration" ? "business" : "individual",
        verification_status: verified ? "verified" : identityStatus === "rejected" ? "rejected" : "pending",
        verified_name_match: verified, verified_at: verified ? new Date().toISOString() : null,
        last_checked_at: new Date().toISOString(),
        safe_metadata: { masked_identifier: identity.masked_identifier ?? null, verification_reason: identity.verification_reason ?? null },
        updated_at: new Date().toISOString(),
      }, { onConflict: "provider_name,provider_environment,user_id" });
      if (error) throw new HttpError(500, "Could not save the provider verification outcome.");
      return jsonResponse({ verified, partyId, status: identityStatus });
    }

    if (action === "register_payout_account") {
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
      const verified = eligible && ["verified", "active", "eligible"].includes(status);
      const { error } = await db.from("marketplace_provider_payout_accounts").upsert({
        user_id: userId, provider_name: "escrowpay", provider_environment: "test", provider_party_id: participant.party_id,
        payout_account_id: payoutId, bank_code: bank_code.trim(),
        bank_name: typeof checked.bank_name === "string" ? checked.bank_name : null,
        account_last4: account_number.slice(-4), account_name_match: verified,
        verification_status: verified ? "verified" : "pending", payout_eligible: eligible, is_default: true,
        safe_metadata: { status: checked.status ?? checked.verification_status ?? null },
        updated_at: new Date().toISOString(),
      }, { onConflict: "provider_name,provider_environment,payout_account_id" });
      if (error) throw new HttpError(500, "Could not save the verified payout account.");
      return jsonResponse({ verified, payoutEligible: eligible, payoutAccountId: payoutId, accountLast4: account_number.slice(-4) });
    }

    if (action === "create_checkout") {
      const orderId = body.orderId;
      if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
      const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,status,total,currency,terms_accepted_at,buyer_purchase_terms_accepted_at,platform_commission_pct,marketplace_resolution_status").eq("id", orderId).maybeSingle();
      if (!order) throw new HttpError(404, "Order not found.");
      if (order.buyer_id !== userId) throw new HttpError(403, "Only the buyer can start checkout.");
      if (!["SUBMITTED", "APPROVED"].includes(order.status) || (!order.terms_accepted_at && !order.buyer_purchase_terms_accepted_at)) throw new HttpError(409, "The order and its terms must be accepted before checkout.");
      if (order.currency !== "NGN") throw new HttpError(409, "Only NGN orders are supported.");
      if (order.marketplace_resolution_status === "open") throw new HttpError(409, "This order is under dispute.");
      const [{ data: buyer }, { data: seller }, { data: sellerPayout }, { data: payment }] = await Promise.all([
        db.from("marketplace_provider_participants").select("party_id,verification_status").eq("user_id", userId).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle(),
        db.from("marketplace_provider_participants").select("party_id,verification_status").eq("user_id", order.seller_id).eq("provider_name", "escrowpay").eq("provider_environment", "test").maybeSingle(),
        db.from("marketplace_provider_payout_accounts").select("payout_account_id,payout_eligible,verification_status").eq("user_id", order.seller_id).eq("provider_name", "escrowpay").eq("provider_environment", "test").eq("is_default", true).maybeSingle(),
        db.from("payments").select("id,status,provider_transaction_id,provider_checkout_url,provider_last_status").eq("order_id", orderId).eq("payer_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (!buyer || buyer.verification_status !== "verified" || !seller || seller.verification_status !== "verified") throw new HttpError(409, "Both buyer and seller must complete EscrowPay verification.");
      if (!sellerPayout || sellerPayout.verification_status !== "verified" || !sellerPayout.payout_eligible) throw new HttpError(409, "Seller must have a verified, eligible payout account.");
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
      let update = db.from("payments").update(patch).eq("order_id", orderId).eq("payer_id", userId);
      if (payment?.id) update = update.eq("id", payment.id);
      const { error } = await update.select("id").maybeSingle();
      if (error) throw new HttpError(500, "Checkout was created but TES could not save the payment link. Contact support; do not start another checkout.");
      return jsonResponse({ checkoutUrl, transactionId, environment: "test" });
    }

    if (action === "reconcile") {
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
      if (status === "funded") await db.from("orders").update({ status: "FUNDED" }).eq("id", payment.order_id).in("status", ["SUBMITTED", "ACCEPTED"]);
      return jsonResponse({ status, fundedMinor, transactionId, providerUpdatedAt: tx.updated_at ?? null });
    }

    if (action === "release" || action === "refund") {
      throw new HttpError(409, "Release and refund execution remain locked until sandbox reconciliation, seller payout routing and the provider's manual payout semantics are validated. No funds operation was sent.");
    }

    throw new HttpError(400, "Unknown action.");
  } catch (e) {
    if (e instanceof EscrowPayError) return errorResponse(new HttpError(e.status, e.message, e.code));
    return errorResponse(e);
  }
});
