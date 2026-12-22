import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { offerToSpecificAgent } from "../_shared/dispatchEngine.ts";
import { afterBuyerDecision } from "../_shared/deliverySelection.ts";

/** Buyer answers the seller's proposed delivery agent (mode: buyer_seller_agree). Both agreements are recorded; the job is offered only when both agreed. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const buyerId = await getCallerId(req);
    const { orderId, agree } = await req.json();
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order || order.buyer_id !== buyerId) throw new HttpError(403, "Only the buyer can answer this.");
    const { data: providerDeliveryPayment, error: providerDeliveryPaymentError } = await db.from("payments").select("id")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace")
      .contains("provider_metadata", { payee_role: "delivery_agent" }).maybeSingle();
    if (providerDeliveryPaymentError) throw new HttpError(500, "Could not verify whether a transporter fee has already been funded.");
    if (providerDeliveryPayment) throw new HttpError(409, "A separate EscrowPay transporter-fee transaction already exists. Reconcile it before changing the transporter.");
    if (order.status !== "FUNDED" || order.delivery_selection_mode !== "buyer_seller_agree" || !order.selected_delivery_agent_id) throw new HttpError(409, "There's no transporter waiting for your agreement.");
    if (order.delivery_agent_agreed_by_buyer) throw new HttpError(409, "You've already agreed to this transporter.");
    const decision = afterBuyerDecision({ buyerAgrees: Boolean(agree), sellerAgreed: Boolean(order.delivery_agent_agreed_by_seller) });
    if (decision === "back_to_seller") {
      await db.from("orders").update({ selected_delivery_agent_id: null, delivery_agent_agreed_by_seller: false, delivery_agent_agreed_by_buyer: false }).eq("id", orderId);
      await db.from("notifications").insert({ user_id: order.seller_id, event_type: "order_status_change", title: "Buyer declined the transporter", body: `${order.item_summary}: choose another agent, or let TES assign one.`, related_order_id: orderId });
      return jsonResponse({ ok: true, outcome: "declined" });
    }
    await db.from("orders").update({ delivery_agent_agreed_by_buyer: true }).eq("id", orderId);
    const { data: sp } = await db.from("seller_profiles").select("pickup_city").eq("user_id", order.seller_id).single();
    await offerToSpecificAgent(db, { orderId, agentId: order.selected_delivery_agent_id, itemSummary: order.item_summary, pickupCity: sp?.pickup_city ?? "", deliveryCity: order.delivery_city ?? null });
    await db.from("notifications").insert({ user_id: order.seller_id, event_type: "order_status_change", title: "Buyer agreed", body: `${order.item_summary}: the transporter has been offered the job.`, related_order_id: orderId });
    return jsonResponse({ ok: true, outcome: "offered" });
  } catch (e) { return errorResponse(e); }
});
