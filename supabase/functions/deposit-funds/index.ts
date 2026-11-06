import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { haversineKm } from "../_shared/delivery.ts";

/**
 * docs/JOURNEYS.md Stage 3 (buyer half): buyer commits funds and says where it should go.
 * Moves SUBMITTED -> APPROVED. This does NOT release anything to the seller — payment status
 * becomes 'processing' (escrowed), matching confirm-delivery's existing 'settled' semantics
 * for the actual release later in the flow.
 */
Deno.serve(idempotent("deposit-funds", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const buyerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), buyerId, "deposit_funds", { limit: 20, windowMs: 3600000 }, "depositing funds");   // abuse / cost control
    const { orderId, deliveryCity, deliveryLatitude, deliveryLongitude, rail, deliveryRequirements } = await req.json();
    if (deliveryRequirements != null && String(deliveryRequirements).length > 500) throw new HttpError(400, "Keep delivery requirements under 500 characters.");
    if (!orderId || !deliveryCity || !["bank_transfer", "card", "mobile_money"].includes(rail)) {
      throw new HttpError(400, "orderId, deliveryCity and a fiat rail are required.");
    }

    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.buyer_id !== buyerId) throw new HttpError(403, "You don't have permission to deposit on this order.");
    if (order.status !== "SUBMITTED") throw new HttpError(409, `This order is ${order.status}, not awaiting deposit.`);
    if (!order.terms_accepted_at) throw new HttpError(409, "The seller hasn't accepted this order yet — deposit once they do.");

    let distanceKm: number | null = null;
    if (deliveryLatitude != null && deliveryLongitude != null) {
      const { data: seller } = await db.from("seller_profiles").select("pickup_latitude, pickup_longitude").eq("user_id", order.seller_id).single();
      if (seller?.pickup_latitude != null && seller?.pickup_longitude != null) {
        distanceKm = Math.round(haversineKm(seller.pickup_latitude, seller.pickup_longitude, deliveryLatitude, deliveryLongitude) * 10) / 10;
      }
    }

    await db.from("orders").update({
      status: "APPROVED", delivery_city: deliveryCity,
      delivery_latitude: deliveryLatitude ?? null, delivery_longitude: deliveryLongitude ?? null,
      distance_km: distanceKm, delivery_requirements: deliveryRequirements?.toString().trim() || null,
    }).eq("id", orderId);

    await db.from("payments").insert({ order_id: orderId, payer_id: buyerId, payee_id: order.seller_id, rail, amount: order.total, currency: order.currency, status: "processing" });

    const { error: ledgerErr } = await db.rpc("record_order_funding", { p_order: orderId, p_amount: Math.round(Number(order.total) * 100), p_currency: order.currency, p_rail: rail, p_key: `deposit:${orderId}` });
    if (ledgerErr) throw new HttpError(500, "The deposit could not be recorded in the ledger.");
    await db.from("order_events").insert({ order_id: orderId, actor_user_id: buyerId, event_type: "DEPOSIT_MADE", from_status: "SUBMITTED", to_status: "APPROVED" });
    await db.from("audit_log").insert({ actor_user_id: buyerId, action: "DEPOSIT_MADE", entity_type: "order", entity_id: orderId, after_state: { status: "APPROVED" } });
    await db.from("notifications").insert({ user_id: order.seller_id, event_type: "payment_settled", title: "Buyer has deposited funds", body: `${order.item_summary}: confirm the deposit to activate the order.`, related_order_id: orderId });

    return jsonResponse({ ok: true, distanceKm });
  } catch (e) { return errorResponse(e); }
}));
