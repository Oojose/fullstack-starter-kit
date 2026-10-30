import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { estimateDelivery, computeDeliveryFee, type VehicleMode, type FeePayer } from "../_shared/delivery.ts";
import { prepareSelection, executeSelection } from "../_shared/deliveryAssignment.ts";
import { SELECTION_MODES, type SelectionMode } from "../_shared/deliverySelection.ts";
import { loadActiveFeeRule } from "../_shared/pricingEngine.ts";

const VALID_MODES: VehicleMode[] = ["bicycle", "bike", "car", "van", "truck"];
const VALID_PAYERS: FeePayer[] = ["seller_pays", "buyer_pays", "split", "platform_absorbs"];

/**
 * docs/JOURNEYS.md Stage 3 (seller half) + Stage 4 trigger. Seller confirms the deposit,
 * picks the delivery mode and fee split, says when they're ready — this is "the contract is
 * now set" moment: APPROVED -> FUNDED. Immediately triggers agent matching (Stage 4): offers
 * the job to every available, verified agent whose service_city matches the seller's pickup
 * city and whose vehicle_type matches the chosen delivery mode. First to accept wins
 * (accept-delivery) — see docs/JOURNEYS.md for why this is v1 dispatch, not optimized dispatch.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sellerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), sellerId, "confirm_deposit", { limit: 20, windowMs: 3600000 }, "confirming deposits");   // abuse / cost control
    const { orderId, deliveryMode, feePayer, readyAt, selectionMode = "tes_auto", selectedAgentId, deliveryRequirements, specialHandling } = await req.json();
    if (!SELECTION_MODES.includes(selectionMode)) throw new HttpError(400, "Unknown delivery selection mode.");
    if (!orderId || !VALID_MODES.includes(deliveryMode) || !VALID_PAYERS.includes(feePayer)) {
      throw new HttpError(400, "orderId, a valid deliveryMode and a valid feePayer are required.");
    }

    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== sellerId) throw new HttpError(403, "You don't have permission to confirm this order.");
    if (order.status !== "APPROVED") throw new HttpError(409, `This order is ${order.status} — no deposit awaiting confirmation.`);

    // Validate the delivery-agent choice FIRST: a bad pick must be rejected while the order is still APPROVED, never after it is funded.
    const prep = await prepareSelection(db, { delivery_mode: deliveryMode }, sellerId, { mode: selectionMode as SelectionMode, selectedAgentId });
    const { data: sellerProfile } = await db.from("seller_profiles").select("pickup_city, pickup_latitude, pickup_longitude").eq("user_id", sellerId).single();

    let estimatedMinutes: number | null = null;
    if (order.distance_km != null) {
      const est = estimateDelivery(Number(order.distance_km), deliveryMode as VehicleMode);
      // Prefer the real routed duration over the speed-assumption model when we have one AND
      // we're in a bucket where a precise number is honest to show (not the long-haul range).
      estimatedMinutes = order.distance_source === "routed" && order.route_duration_minutes != null && est.bucket !== "cross_city_long"
        ? order.route_duration_minutes : est.estimatedMinutes;
    }
    const rule = await loadActiveFeeRule(db, deliveryMode as VehicleMode);
    const fee = computeDeliveryFee({
      distanceKm: Number(order.distance_km ?? 0), rule,
      payer: feePayer as FeePayer, orderValue: Number(order.total), commissionPct: Number(order.platform_commission_pct),
    });

    await db.from("orders").update({
      status: "FUNDED", delivery_mode: deliveryMode, fee_payer: feePayer, ready_at: readyAt ?? null,
      delivery_fee: fee.deliveryFee, platform_commission_amount: fee.platformCommission, estimated_minutes: estimatedMinutes,
    }).eq("id", orderId);

    await db.from("order_events").insert({ order_id: orderId, actor_user_id: sellerId, event_type: "DEPOSIT_CONFIRMED", from_status: "APPROVED", to_status: "FUNDED" });
    await db.from("audit_log").insert({ actor_user_id: sellerId, action: "DEPOSIT_CONFIRMED", entity_type: "order", entity_id: orderId, after_state: { status: "FUNDED", delivery_fee: fee.deliveryFee } });
    await db.from("notifications").insert({ user_id: order.buyer_id, event_type: "order_status_change", title: "Contract set", body: `${order.item_summary}: deposit confirmed, looking for a transporter now.`, related_order_id: orderId });

    // ---- Stage 4: carry out the seller's delivery-agent choice (auto / seller picks / both agree / TES recommends) ----
    await db.from("orders").update({ delivery_requirements: deliveryRequirements ?? null, special_handling_instructions: specialHandling ?? null }).eq("id", orderId);
    const result = await executeSelection(db, { ...order, delivery_mode: deliveryMode }, { mode: selectionMode as SelectionMode }, prep);
    const offeredCount = result.outcome === "nobody" ? 0 : result.candidates;
    if (result.outcome === "nobody") await db.from("audit_log").insert({ actor_user_id: sellerId, action: "NO_AGENTS_AVAILABLE", entity_type: "order", entity_id: orderId });

    return jsonResponse({ ok: true, deliveryFee: fee.deliveryFee, platformCommission: fee.platformCommission, agentsOffered: offeredCount, outcome: result.outcome });
  } catch (e) { return errorResponse(e); }
});
