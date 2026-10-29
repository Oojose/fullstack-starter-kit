import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { assertTransition } from "../_shared/orderStateMachine.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";

/** The mediator of an open case puts the disputed order's funds on hold. Opening a case never freezes an order by itself (so a bad-faith
 *  complaint cannot lock a seller's sale); this is the deliberate step a mediator takes once the case has merit. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    const { disputeId, reason } = await req.json();
    if (!reason || String(reason).trim().length < 5) throw new HttpError(400, "Say why the funds should be held.");
    const db = serviceClient();
    const { data: d } = await db.from("disputes").select("*").eq("id", disputeId).single();
    if (!d) throw new HttpError(404, "Case not found.");
    if (d.mediator_id !== callerId) throw new HttpError(403, "Only the mediator on this case can hold funds.");
    if (d.subject_type !== "order") throw new HttpError(409, "Only order disputes hold funds this way.");
    const { data: order } = await db.from("orders").select("*").eq("id", d.subject_id).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.status === "DISPUTED") return jsonResponse({ ok: true, alreadyHeld: true });
    try { assertTransition(order.status, "DISPUTED"); } catch { throw new HttpError(409, `The order is ${order.status} and can't be put on hold.`); }
    await db.from("orders").update({ status: "DISPUTED" }).eq("id", order.id);
    await db.from("scheduled_jobs").update({ status: "done" }).eq("idempotency_key", `inspection_release:${order.id}`);
    await db.from("dispute_events").insert({ dispute_id: disputeId, actor_id: callerId, kind: "hold_applied", detail: { reason } });
    await recordOrderTransition({ orderId: order.id, actorUserId: callerId, eventType: "DISPUTE_HOLD_APPLIED", fromStatus: order.status, toStatus: "DISPUTED",
      notify: [{ userId: order.buyer_id, title: "Funds on hold", body: "A mediator has put the funds for this order on hold while the case is reviewed." }, { userId: order.seller_id, title: "Funds on hold", body: "A mediator has put the funds for this order on hold while the case is reviewed." }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
