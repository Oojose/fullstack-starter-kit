import { serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/**
 * Records a call that already happened on WhatsApp/Telegram (or, in future, TES's own voice
 * rail — see migration 0010's comment). This is a manual log, not an automatic capture: neither
 * provider gives third-party apps a webhook for voice calls, so "recorded in TES" here means
 * "a participant confirmed it happened," the same way a delivery app's support log works when
 * a call goes through a masked number it doesn't itself transcribe.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const loggedBy = await getCallerId(req);
    await enforceRateLimit(serviceClient(), loggedBy, "log_call", { limit: 60, windowMs: 3600000 }, "logging calls");   // abuse / cost control
    const { orderId, dealId, counterpartyId, channel, outcome, durationSeconds, note } = await req.json();
    if ((!orderId && !dealId) || !counterpartyId || !["whatsapp", "telegram", "tes_voice"].includes(channel)) {
      throw new HttpError(400, "Either orderId or dealId, plus counterpartyId and a valid channel, are required.");
    }
    if (!["completed", "missed", "no_answer", "failed"].includes(outcome)) throw new HttpError(400, "Invalid call outcome.");

    const db = serviceClient();
    // A call can be logged against an order (buyer/seller/agent on it) or, before an order
    // exists, against the deal itself (buyer/seller/agent on that deal) — matches calls'
    // nullable order_id/deal_id columns.
    let participants: (string | null)[] = [];
    let conversationFilter: { column: string; value: string };
    if (orderId) {
      const { data: order } = await db.from("orders").select("id, buyer_id, seller_id, agent_id").eq("id", orderId).single();
      if (!order) throw new HttpError(404, "Order not found.");
      participants = [order.buyer_id, order.seller_id, order.agent_id];
      conversationFilter = { column: "order_id", value: orderId };
    } else {
      const { data: deal } = await db.from("deals").select("id, buyer_id, seller_id, agent_id").eq("id", dealId).single();
      if (!deal) throw new HttpError(404, "Deal not found.");
      participants = [deal.buyer_id, deal.seller_id, deal.agent_id];
      conversationFilter = { column: "deal_id", value: dealId };
    }
    if (!participants.filter(Boolean).includes(loggedBy)) throw new HttpError(403, "You're not a participant on this deal/order.");

    const { data: conversation } = await db.from("conversations").select("id").eq(conversationFilter.column, conversationFilter.value).maybeSingle();

    const { data: call, error } = await db.from("calls").insert({
      conversation_id: conversation?.id ?? null, order_id: orderId ?? null, deal_id: dealId ?? null,
      initiated_by: loggedBy, counterparty_id: counterpartyId,
      channel, outcome, duration_seconds: durationSeconds ?? null, logged_by: loggedBy, note: note ?? null,
    }).select().single();
    if (error) throw new HttpError(500, "Could not log the call.");

    // Also drop a system message into the unified timeline (§16) so the call shows up
    // interleaved with everything else, not just in a separate calls list.
    if (conversation) {
      const mins = durationSeconds ? `${Math.round(durationSeconds / 60)}m` : "";
      await db.from("messages").insert({
        conversation_id: conversation.id, direction: "system", channel: "system",
        body: `Call via ${channel} — ${outcome}${mins ? ` · ${mins}` : ""}${note ? `: ${note}` : ""}`,
      });
    }
    await db.from("audit_log").insert({ actor_user_id: loggedBy, action: "CALL_LOGGED", entity_type: "order", entity_id: orderId, after_state: { channel, outcome } });

    return jsonResponse({ call });
  } catch (e) { return errorResponse(e); }
});
