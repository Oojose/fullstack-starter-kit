import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { feeShareStatus } from "../_shared/feeShare.ts";
import { toMinor, type FeePayer } from "../_shared/settlement.ts";

/** Buyer pays their share of the delivery fee into escrow (buyer_pays / split). Idempotent: paying twice does nothing. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const buyerId = await getCallerId(req);
    const { orderId, rail } = await req.json();
    if (!["bank_transfer", "card", "mobile_money"].includes(rail)) throw new HttpError(400, "Choose a payment method.");
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.buyer_id !== buyerId) throw new HttpError(403, "Only the buyer pays the buyer's share.");
    if (!["FUNDED", "IN_FULFILLMENT", "SHIPPED", "AT_RISK"].includes(order.status)) throw new HttpError(409, `This order is ${order.status}; the delivery fee share can't be paid now.`);
    const s = feeShareStatus({ feeMinor: toMinor(Number(order.delivery_fee ?? 0)), payer: (order.fee_payer ?? "seller_pays") as FeePayer, paidAt: order.fee_share_paid_at });
    if (s.status === "not_required") throw new HttpError(409, "You don't owe any part of the delivery fee on this order.");
    if (s.status === "paid") return jsonResponse({ ok: true, alreadyPaid: true });
    const { error } = await db.rpc("record_order_funding", { p_order: orderId, p_amount: s.dueMinor, p_currency: order.currency, p_rail: rail, p_key: `feeshare:${orderId}` });
    if (error) throw new HttpError(409, "Payment could not be recorded.");
    await db.from("payments").insert({ order_id: orderId, payer_id: buyerId, payee_id: order.seller_id, rail, amount: s.dueMinor / 100, currency: order.currency, status: "processing" });
    await db.from("orders").update({ fee_share_paid_at: new Date().toISOString() }).eq("id", orderId);
    await db.from("audit_log").insert({ actor_user_id: buyerId, action: "DELIVERY_FEE_SHARE_PAID", entity_type: "order", entity_id: orderId, after_state: { amount_minor: s.dueMinor } });
    await db.from("notifications").insert({ user_id: order.seller_id, event_type: "payment_settled", title: "Delivery fee share paid", body: `${order.item_summary}: the buyer paid their share — the goods can ship.`, related_order_id: orderId });
    return jsonResponse({ ok: true, paidMinor: s.dueMinor });
  } catch (e) { return errorResponse(e); }
});
