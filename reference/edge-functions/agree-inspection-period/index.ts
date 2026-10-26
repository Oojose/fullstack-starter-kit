import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { recordInspectionAgreement, withdrawInspectionAgreement, isInspectionActive } from "../_shared/inspection.ts";

/** Buyer or seller agrees to (or withdraws from) the 24-hour inspection period before funding. Both must agree. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const { orderId, agree = true } = await req.json();
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    const party = order.buyer_id === callerId ? "buyer" : order.seller_id === callerId ? "seller" : null;
    if (!party) throw new HttpError(403, "Only the buyer or the seller can agree to inspection terms.");
    const cur = { buyerAgreedAt: order.inspection_buyer_agreed_at, sellerAgreedAt: order.inspection_seller_agreed_at };
    let next;
    try { next = agree ? recordInspectionAgreement(cur, party, order.status, new Date()) : withdrawInspectionAgreement(cur, party, order.status); }
    catch (e) { throw new HttpError(409, (e as Error).message); }
    await db.from("orders").update({ inspection_buyer_agreed_at: next.buyerAgreedAt, inspection_seller_agreed_at: next.sellerAgreedAt }).eq("id", orderId);
    await db.from("contract_participant_agreements").insert({ order_id: orderId, user_id: callerId, party, term: "inspection_period", agreed: Boolean(agree), contract_version: order.contract_version });
    const active = isInspectionActive(next);
    await db.from("audit_log").insert({ actor_user_id: callerId, action: agree ? (party === "buyer" ? "CONTRACT_ACCEPTED_BY_BUYER" : "CONTRACT_ACCEPTED_BY_SELLER") : "INSPECTION_AGREEMENT_WITHDRAWN", entity_type: "order", entity_id: orderId, after_state: { inspection_active: active } });
    if (active) await db.from("audit_log").insert({ actor_user_id: callerId, action: "INSPECTION_PERIOD_ENABLED", entity_type: "order", entity_id: orderId });
    const otherId = party === "buyer" ? order.seller_id : order.buyer_id;
    await db.from("notifications").insert({ user_id: otherId, event_type: "contract_update", title: agree ? "Inspection period proposed" : "Inspection agreement withdrawn", body: agree ? (active ? "Both of you agreed: funds will be held 24 hours after receipt confirmation." : `${order.item_summary}: the ${party} proposes a 24-hour inspection period — your agreement is needed.`) : `${order.item_summary}: the ${party} withdrew from the 24-hour inspection period.`, related_order_id: orderId });
    return jsonResponse({ ok: true, inspectionActive: active });
  } catch (e) { return errorResponse(e); }
});
