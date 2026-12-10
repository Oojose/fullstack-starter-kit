import { authedClient, serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { loadActiveCommissionPct } from "../_shared/pricingEngine.ts";
import { cleanFreeText, resolveCategoryId } from "../_shared/catalog.ts";

/** §7.1 steps 7–8: buyer builds an order; TES creates the internal record first. */
Deno.serve(idempotent("create-order", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const buyerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), buyerId, "create_order", { limit: 30, windowMs: 3600000 }, "creating orders");   // abuse / cost control
    const body = await req.json();
    const { sellerId, quantity, unitPrice, currency = "NGN", deliveryDeadline, rail, acceptedMarketplaceTerms } = body;
    const itemSummary = cleanFreeText(body.itemSummary, 200);          // free text: any product or service, trimmed and length-capped
    const category = resolveCategoryId(body.category);                  // a catalogue id, or "other" — never free text

    if (acceptedMarketplaceTerms !== true) throw new HttpError(400, "Buyer marketplace terms must be accepted before an order is submitted.");
    if (!sellerId || !itemSummary || !(quantity > 0) || !(unitPrice > 0)) {
      throw new HttpError(400, "sellerId, itemSummary, quantity and unitPrice are all required.");
    }
    if (!["bank_transfer", "card", "mobile_money", "escrow_ton"].includes(rail)) {
      throw new HttpError(400, "Unrecognized payment rail.");
    }

    // Confirm caller is actually a buyer, and the seller exists — never trust the client's framing.
    const userClient = authedClient(req);
    const { data: profile } = await userClient.from("profiles").select("role").eq("id", buyerId).single();
    if (profile?.role !== "buyer") throw new HttpError(403, "Only a buyer can place an order. Switch to your buyer role from the account menu.");

    const db = serviceClient();
    const { data: seller } = await db.from("seller_profiles").select("user_id, business_name").eq("user_id", sellerId).single();
    if (!seller) throw new HttpError(404, "Seller not found.");
    // `orders` has no buyer_name/seller_name columns (they live on the order_summaries view), so fetch both names here so the response is complete.
    const { data: buyerProfile } = await db.from("profiles").select("display_name").eq("id", buyerId).single();

    if (rail === "escrow_ton") {
      // TON is optional and, per §32, never simulated — reject cleanly if it isn't actually wired up.
      throw new HttpError(409, "Crypto escrow isn't connected on this deployment yet. Choose a fiat rail.");
    }

    const total = Number(quantity) * Number(unitPrice);
    const commissionPct = await loadActiveCommissionPct(db);
    const { data: order, error } = await db.from("orders").insert({
      buyer_id: buyerId, seller_id: sellerId, status: "SUBMITTED", currency,
      subtotal: total, total, delivery_deadline: deliveryDeadline || null, item_summary: itemSummary, category,
      platform_commission_pct: commissionPct,
      buyer_purchase_terms_version: "TES-MARKETPLACE-2026-12-v1",
      buyer_purchase_terms_accepted_at: new Date().toISOString(),
    }).select().single();
    if (error) throw new HttpError(500, "Could not create the order.");

    await db.from("order_items").insert({ order_id: order.id, description: itemSummary, quantity, unit_price: unitPrice, currency });
    await db.from("payments").insert({ order_id: order.id, payer_id: buyerId, payee_id: sellerId, rail, amount: total, currency, status: "pending" });

    await recordOrderTransition({
      orderId: order.id, actorUserId: buyerId, eventType: "ORDER_CREATED", fromStatus: null, toStatus: "SUBMITTED",
      notify: [{ userId: sellerId, title: "New order request", body: `${itemSummary} from a buyer — review in TES.` }],
    });

    return jsonResponse({ order: { ...order, buyer_name: buyerProfile?.display_name ?? "", seller_name: seller.business_name } });
  } catch (e) { return errorResponse(e); }
}));
