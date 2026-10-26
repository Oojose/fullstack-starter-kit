import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { loadActiveCommissionPct } from "../_shared/pricingEngine.ts";

/**
 * Buyer or seller accepts a proposed deal's terms. Once BOTH sides have accepted (the
 * initiator was pre-stamped in create-deal, so this just checks both columns), the linked
 * order is created at SUBMITTED and the deal moves to 'order_placed'. This is the concrete
 * "buyer accepts the deal" step from docs/JOURNEYS.md Stage 2.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const { dealId } = await req.json();
    if (!dealId) throw new HttpError(400, "dealId is required.");

    const db = serviceClient();
    const { data: deal } = await db.from("deals").select("*").eq("id", dealId).single();
    if (!deal) throw new HttpError(404, "Deal not found.");

    const isBuyer = deal.buyer_id === callerId;
    const isSeller = deal.seller_id === callerId;
    if (!isBuyer && !isSeller) throw new HttpError(403, "You're not a party to this deal.");
    if (deal.status !== "prospecting") throw new HttpError(409, `This deal is already ${deal.status} — nothing to accept.`);

    const alreadyAccepted = isBuyer ? deal.buyer_accepted_at : deal.seller_accepted_at;
    if (alreadyAccepted) throw new HttpError(409, "You've already accepted this deal.");

    const now = new Date().toISOString();
    const patch = isBuyer ? { buyer_accepted_at: now } : { seller_accepted_at: now };
    await db.from("deals").update(patch).eq("id", dealId);

    const bothAccepted = isBuyer ? Boolean(deal.seller_accepted_at) : Boolean(deal.buyer_accepted_at);
    await db.from("deal_events").insert({ deal_id: dealId, actor_user_id: callerId, event_type: "DEAL_TERMS_ACCEPTED", metadata: { by: isBuyer ? "buyer" : "seller" } });

    if (!bothAccepted) {
      const otherId = isBuyer ? deal.seller_id : deal.buyer_id;
      await db.from("notifications").insert({ user_id: otherId, event_type: "deal_update", title: "Deal terms accepted", body: "The other party accepted — your acceptance is still needed.", related_deal_id: dealId });
      return jsonResponse({ deal: { ...deal, ...patch }, orderCreated: false });
    }

    // Both sides have agreed — create the order at SUBMITTED. Delivery location/fee options
    // are set later (deposit-funds / seller's delivery setup), not required to reach agreement.
    const commissionPct = await loadActiveCommissionPct(db);
    const { data: order, error: orderError } = await db.from("orders").insert({
      buyer_id: deal.buyer_id, seller_id: deal.seller_id,
      // The deal's agent is the BROKER (earns commission) — NOT the delivery agent. Writing them
      // into agent_id used to make accept-delivery later overwrite (erase) the broker.
      deal_agent_id: deal.agent_id, agent_id: null,
      terms_accepted_at: now, // both sides just agreed at deal level, so the order is born with accepted terms
      status: "SUBMITTED",
      currency: deal.currency, subtotal: deal.estimated_value, total: deal.estimated_value, item_summary: deal.item_summary,
      platform_commission_pct: commissionPct,
    }).select().single();
    if (orderError) throw new HttpError(500, "Could not create the order from this deal.");

    await db.from("order_items").insert({ order_id: order.id, description: deal.item_summary, quantity: 1, unit_price: deal.estimated_value, currency: deal.currency });
    await db.from("deals").update({ status: "order_placed", order_id: order.id }).eq("id", dealId);
    await db.from("deal_events").insert({ deal_id: dealId, actor_user_id: callerId, event_type: "ORDER_CREATED_FROM_DEAL", metadata: { order_id: order.id } });
    await db.from("audit_log").insert({ actor_user_id: callerId, action: "DEAL_TERMS_FULLY_ACCEPTED", entity_type: "deal", entity_id: dealId, after_state: { order_id: order.id } });

    await db.from("notifications").insert([
      { user_id: deal.buyer_id, event_type: "order_status_change", title: "Deal agreed — order created", body: `${deal.item_summary}: deposit now to lock it in.`, related_order_id: order.id, related_deal_id: dealId },
      { user_id: deal.seller_id, event_type: "order_status_change", title: "Deal agreed — order created", body: `${deal.item_summary}: waiting on the buyer's deposit.`, related_order_id: order.id, related_deal_id: dealId },
    ]);

    return jsonResponse({ deal: { ...deal, status: "order_placed", order_id: order.id }, order, orderCreated: true });
  } catch (e) { return errorResponse(e); }
});
