import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { applySelection } from "../_shared/deliveryAssignment.ts";
import { canReassign, SELECTION_MODES, type SelectionMode } from "../_shared/deliverySelection.ts";

/** Seller (re)chooses the delivery agent for a FUNDED order that nobody has taken yet — e.g. after the proposed agent declined,
 *  the buyer didn't agree, or no one answered. Refused while an offer is live or once an agent has accepted. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const sellerId = await getCallerId(req);
    const { orderId, mode, selectedAgentId } = await req.json();
    if (!SELECTION_MODES.includes(mode)) throw new HttpError(400, "Unknown delivery selection mode.");
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== sellerId) throw new HttpError(403, "Only the seller can choose the transporter.");
    const { data: providerDeliveryPayment, error: providerDeliveryPaymentError } = await db.from("payments").select("id")
      .eq("order_id", orderId).eq("provider_name", "escrowpay").eq("payment_model", "escrowpay_marketplace")
      .contains("provider_metadata", { payee_role: "delivery_agent" }).maybeSingle();
    if (providerDeliveryPaymentError) throw new HttpError(500, "Could not verify whether a transporter fee has already been funded.");
    if (providerDeliveryPayment) throw new HttpError(409, "A separate EscrowPay transporter-fee transaction already exists. Reconcile it before changing the transporter.");
    const { data: live } = await db.from("delivery_matches").select("id").eq("order_id", orderId).eq("status", "offered").gt("expires_at", new Date().toISOString()).limit(1);
    const gate = canReassign({ status: order.status, hasAgent: Boolean(order.agent_id), liveOfferExists: (live ?? []).length > 0 });
    if (!gate.ok) throw new HttpError(409, gate.reason!);
    const r = await applySelection(db, order, sellerId, { mode: mode as SelectionMode, selectedAgentId });
    return jsonResponse({ ok: true, outcome: r.outcome });
  } catch (e) { return errorResponse(e); }
});
