import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { providerConfig, call } from "../_shared/paymentProvider.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";

/**
 * Initializes Paystack checkout for an accepted order using one verified seller subaccount.
 * The seller share routes to the subaccount; TES's configured percentage is retained by
 * the main account. No TES wallet, escrow, delivery hold, or manual payout is involved.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const buyerId = await getCallerId(req);
    const db = serviceClient();
    await enforceRateLimit(db, buyerId, "initialize_marketplace_payment", { limit: 8, windowMs: 3600000 }, "starting marketplace checkouts");
    const cfg = providerConfig();
    if (!cfg) throw new HttpError(503, "Marketplace checkout is not configured.");

    const { orderId } = await req.json();
    if (typeof orderId !== "string") throw new HttpError(400, "A valid orderId is required.");
    const { data: order } = await db.from("orders").select("id,buyer_id,seller_id,status,terms_accepted_at,total,currency,platform_commission_pct,item_summary").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.buyer_id !== buyerId) throw new HttpError(403, "Only the buyer can pay for this order.");
    if (order.status !== "SUBMITTED" || !order.terms_accepted_at) throw new HttpError(409, "The seller must accept the order and its terms before checkout.");
    if (order.currency !== "NGN") throw new HttpError(409, "This marketplace checkout currently supports NGN only.");

    const { data: seller } = await db.from("seller_profiles")
      .select("paystack_subaccount_code,marketplace_onboarding_status,paystack_subaccount_verified_at")
      .eq("user_id", order.seller_id).single();
    if (!seller?.paystack_subaccount_code || seller.marketplace_onboarding_status !== "active" || !seller.paystack_subaccount_verified_at) {
      throw new HttpError(409, "This seller has not completed Paystack marketplace onboarding.");
    }

    const amountMinor = Math.round(Number(order.total) * 100);
    const commissionPct = Number(order.platform_commission_pct);
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 100 || !Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct >= 100) {
      throw new HttpError(409, "The order amount or marketplace commission is invalid.");
    }
    const commissionMinor = Math.round(amountMinor * commissionPct / 100);
    const sellerShareMinor = amountMinor - commissionMinor;
    if (sellerShareMinor <= 0) throw new HttpError(409, "The seller's settlement share must be greater than zero.");

    const { data: existing } = await db.from("payments").select("id,status,paystack_reference").eq("order_id", orderId).eq("payer_id", buyerId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (existing?.status === "settled") throw new HttpError(409, "This order is already paid.");
    if (existing?.paystack_reference) throw new HttpError(409, "A checkout already exists for this order. Complete or contact support before creating another.");

    const { data: authUser, error: authErr } = await db.auth.admin.getUserById(buyerId);
    if (authErr || !authUser.user?.email) throw new HttpError(409, "A confirmed email address is required for checkout.");

    const reference = `tes_${crypto.randomUUID().replaceAll("-", "")}`;
    const callbackUrl = Deno.env.get("PAYSTACK_CALLBACK_URL");
    const providerData = await call(cfg, "/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: authUser.user.email,
        amount: amountMinor,
        currency: "NGN",
        reference,
        callback_url: callbackUrl,
        subaccount: seller.paystack_subaccount_code,
        transaction_charge: commissionMinor,
        bearer: "account",
        metadata: { order_id: order.id, payment_model: "tes_marketplace_split", buyer_id: buyerId, seller_id: order.seller_id }
      })
    });

    const paymentPatch = {
      payment_model: "paystack_marketplace_split",
      paystack_subaccount_code: seller.paystack_subaccount_code,
      platform_commission_minor: commissionMinor,
      seller_share_minor: sellerShareMinor,
      paystack_reference: reference,
      provider: "paystack",
      provider_reference: reference,
      status: "processing"
    };
    let update = db.from("payments").update(paymentPatch).eq("order_id", orderId).eq("payer_id", buyerId);
    if (existing?.id) update = update.eq("id", existing.id);
    const { error: saveErr } = await update;
    if (saveErr) throw new HttpError(500, "Checkout was initialized but its reference could not be recorded. Contact support before retrying.");
    return jsonResponse({ authorizationUrl: providerData.authorization_url, reference });
  } catch (e) {
    return errorResponse(e);
  }
});
