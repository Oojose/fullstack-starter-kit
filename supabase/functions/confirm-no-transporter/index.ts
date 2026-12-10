import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";

/** Seller confirms that no transporter is being used; buyer pickup/direct handover is arranged between the parties. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const sellerId = await getCallerId(req);
    const { orderId, agreementNote } = await req.json();
    if (typeof orderId !== "string") throw new HttpError(400, "orderId is required.");
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.seller_id !== sellerId) throw new HttpError(403, "Only the seller can confirm the delivery arrangement.");
    if (order.status !== "FUNDED" || order.agent_id || order.selected_delivery_agent_id) throw new HttpError(409, "The no-transporter option is only available before a transporter has been assigned.");
    if (typeof agreementNote !== "string" || agreementNote.trim().length < 5) throw new HttpError(400, "Record the agreed collection or handover arrangement.");
    const now = new Date().toISOString();
    const { error } = await db.from("orders").update({
      delivery_selection_mode: "none",
      transporter_mode: "none",
      transporter_payer: "not_applicable",
      transporter_agreed_at: now,
      transporter_agreement_note: agreementNote.trim().slice(0, 500),
      status: "IN_FULFILLMENT"
    }).eq("id", orderId).eq("status", "FUNDED");
    if (error) throw new HttpError(409, "The delivery arrangement could not be saved.");
    await recordOrderTransition({ orderId, actorUserId: sellerId, eventType: "TRANSPORT_NOT_REQUIRED", fromStatus: "FUNDED", toStatus: "IN_FULFILLMENT",
      notify: [{ userId: order.buyer_id, title: "Collection / direct handover agreed", body: "The seller recorded that no TES transporter will be used. Review the agreed handover details in your order." }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
