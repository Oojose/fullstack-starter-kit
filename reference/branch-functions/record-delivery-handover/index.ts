import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";
import { assertTransition } from "../_shared/orderStateMachine.ts";
import { recordOrderTransition } from "../_shared/orderHelpers.ts";
import { handoverProblem, orderQuantity, type HandoverReport } from "../_shared/handover.ts";
import { evidenceFileProblem } from "../_shared/collaboration.ts";

async function sha256(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join(""); }

/** Delivery agent attests the handover using the buyer's code. This moves SHIPPED -> DELIVERED_PENDING_REVIEW ("delivered,
 *  awaiting the buyer's receipt confirmation"). It can NEVER settle anything and can never confirm receipt for the buyer. */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const agentId = await getCallerId(req);
    const { orderId, otp, quantityDelivered, condition = "unknown", note, recipientName, signature, evidence = [], location } = await req.json();
    const db = serviceClient();
    const { data: order } = await db.from("orders").select("*").eq("id", orderId).single();
    if (!order) throw new HttpError(404, "Order not found.");
    if (order.agent_id !== agentId) throw new HttpError(403, "Only the assigned transporter can record this handover.");
    assertTransition(order.status, "DELIVERED_PENDING_REVIEW");
    if (!otp || !order.handover_otp_hash || (order.handover_otp_expires_at && new Date(order.handover_otp_expires_at) < new Date())) throw new HttpError(409, "A valid handover code from the buyer is required.");
    if (await sha256(`${orderId}:${String(otp).trim()}`) !== order.handover_otp_hash) throw new HttpError(403, "That handover code is not correct.");
    const { data: items } = await db.from("order_items").select("quantity").eq("order_id", orderId);
    const ordered = orderQuantity({ quantity: (items ?? []).reduce((n: number, i: { quantity: number }) => n + Number(i.quantity), 0) || null, itemSummary: order.item_summary ?? "" });
    const report: HandoverReport = { otp: String(otp ?? "").trim(), condition, quantityDelivered: quantityDelivered ?? ordered, recipientName: String(recipientName ?? "").trim(), note: String(note ?? ""), signature: signature ?? null, evidence, location: location ?? null };
    for (const e of report.evidence) { if (e.mime) { const fp = evidenceFileProblem({ name: e.fileName ?? "", mime: e.mime, sizeBytes: e.sizeBytes ?? 0 }); if (fp) throw new HttpError(400, fp); } }
    const problem = handoverProblem(report, ordered); if (problem) throw new HttpError(400, problem);
    const { error } = await db.from("delivery_evidence").insert({ order_id: orderId, agent_id: agentId, recorded_by: agentId, kind: "agent_handover", otp_verified: true, quantity_delivered: report.quantityDelivered, condition, damaged_flag: condition === "damaged", note: report.note.trim() || null, recipient_name: report.recipientName, signature_data: report.signature, evidence: report.evidence, latitude: report.location?.lat ?? null, longitude: report.location?.lng ?? null, location_accuracy_m: report.location?.accuracyM ?? null });
    if (error) throw new HttpError(409, "The handover was already recorded.");
    await db.from("orders").update({ status: "DELIVERED_PENDING_REVIEW", delivered_at: new Date().toISOString(), handover_otp_hash: null }).eq("id", orderId);
    await recordOrderTransition({ orderId, actorUserId: agentId, eventType: "GOODS_DELIVERED", fromStatus: order.status, toStatus: "DELIVERED_PENDING_REVIEW",
      notify: [{ userId: order.buyer_id, title: "Confirm you received your goods", body: `${order.item_summary}: check the goods, then confirm receipt in TES. Nothing is paid out until you do.` }, { userId: order.seller_id, title: "Goods handed over", body: "Waiting for the buyer to confirm receipt." }] });
    return jsonResponse({ ok: true });
  } catch (e) { return errorResponse(e); }
});
