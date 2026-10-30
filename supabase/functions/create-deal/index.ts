import { authedClient, serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/**
 * Supports any of the three roles
 * proposing a deal. The caller's own role
 * determines what they need to supply:
 *   - seller proposes  -> needs buyerEmail (counterpart = buyer, who must accept-deal)
 *   - buyer proposes   -> needs sellerId   (counterpart = seller, who must accept-deal)
 *   - agent proposes   -> needs buyerEmail + sellerId (BOTH must accept-deal — the agent is
 *                          introducing two people who may not have talked yet)
 * No order is created here — that happens in accept-deal, once every required acceptance is in.
 * There's still no public buyer directory (see docs/JOURNEYS.md): any flow that needs to find
 * a buyer does it by exact email, never by browsing.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), callerId, "create_deal", { limit: 30, windowMs: 3600000 }, "proposing deals");   // abuse / cost control
    const { buyerEmail, sellerId, itemSummary, estimatedValue, currency = "NGN", commissionPct } = await req.json();
    if (!itemSummary || !(estimatedValue > 0)) throw new HttpError(400, "itemSummary and estimatedValue are required.");

    const userClient = authedClient(req);
    const { data: caller } = await userClient.from("profiles").select("id, role, display_name").eq("id", callerId).single();
    if (!caller) throw new HttpError(401, "Profile not found.");

    const db = serviceClient();
    let buyerId: string, buyerName: string, resolvedSellerId: string, sellerName: string;
    let seedBuyerAccepted = false, seedSellerAccepted = false;
    const effectiveCommission = commissionPct ?? (caller.role === "agent" ? 2.5 : 0);

    if (caller.role === "agent") {
      if (!buyerEmail || !sellerId) throw new HttpError(400, "A deal broker proposing a deal needs both buyerEmail and sellerId.");
      const { data: buyer } = await db.from("profiles").select("id, display_name").eq("email", buyerEmail).eq("role", "buyer").maybeSingle();
      if (!buyer) throw new HttpError(404, "No buyer account found with that email.");
      const { data: seller } = await db.from("seller_profiles").select("user_id, business_name").eq("user_id", sellerId).single();
      if (!seller) throw new HttpError(404, "Seller not found.");
      buyerId = buyer.id; buyerName = buyer.display_name; resolvedSellerId = seller.user_id; sellerName = seller.business_name;
    } else if (caller.role === "seller") {
      if (!buyerEmail) throw new HttpError(400, "A seller proposing a deal needs the buyer's email.");
      const { data: buyer } = await db.from("profiles").select("id, display_name").eq("email", buyerEmail).eq("role", "buyer").maybeSingle();
      if (!buyer) throw new HttpError(404, "No buyer account found with that email.");
      buyerId = buyer.id; buyerName = buyer.display_name; resolvedSellerId = caller.id; sellerName = caller.display_name;
      seedSellerAccepted = true; // the seller proposing it is implicitly agreeing to their own terms
    } else if (caller.role === "buyer") {
      if (!sellerId) throw new HttpError(400, "A buyer proposing a deal needs a sellerId.");
      const { data: seller } = await db.from("seller_profiles").select("user_id, business_name").eq("user_id", sellerId).single();
      if (!seller) throw new HttpError(404, "Seller not found.");
      buyerId = caller.id; buyerName = caller.display_name; resolvedSellerId = seller.user_id; sellerName = seller.business_name;
      seedBuyerAccepted = true;
    } else {
      throw new HttpError(403, "Unrecognized role.");
    }

    const now = new Date().toISOString();
    const { data: deal, error } = await db.from("deals").insert({
      agent_id: caller.role === "agent" ? caller.id : null, buyer_id: buyerId, seller_id: resolvedSellerId,
      status: "prospecting", item_summary: itemSummary, estimated_value: estimatedValue, currency, commission_pct: effectiveCommission,
      initiated_by: caller.id, initiator_role: caller.role,
      buyer_accepted_at: seedBuyerAccepted ? now : null, seller_accepted_at: seedSellerAccepted ? now : null,
    }).select().single();
    if (error) throw new HttpError(500, "Could not create the deal.");

    await db.from("deal_events").insert({ deal_id: deal.id, actor_user_id: caller.id, event_type: "DEAL_PROPOSED" });
    await db.from("audit_log").insert({ actor_user_id: caller.id, action: "DEAL_PROPOSED", entity_type: "deal", entity_id: deal.id, after_state: { status: "prospecting" } });

    // Conversation exists from proposal time; messaging works immediately.
    const { data: conversation } = await db.from("conversations").insert({
      buyer_id: buyerId, seller_id: resolvedSellerId, agent_id: caller.role === "agent" ? caller.id : null, deal_id: deal.id,
      subject: `${buyerName} × ${sellerName}: ${itemSummary}`,
    }).select().single();
    const participants = [{ conversation_id: conversation.id, user_id: buyerId, participant_role: "buyer" }, { conversation_id: conversation.id, user_id: resolvedSellerId, participant_role: "seller" }];
    if (caller.role === "agent") participants.push({ conversation_id: conversation.id, user_id: caller.id, participant_role: "agent" });
    await db.from("conversation_participants").insert(participants);
    await db.from("messages").insert({ conversation_id: conversation.id, direction: "system", channel: "system", body: `Deal proposed by ${caller.display_name} (${caller.role}): ${itemSummary} — ${estimatedValue} ${currency}.` });

    // Notify whoever still needs to accept.
    const pendingNotifications = [];
    if (!seedBuyerAccepted) pendingNotifications.push({ user_id: buyerId, event_type: "new_lead", title: "New deal proposal", body: `${itemSummary} — ${estimatedValue} ${currency}. Review and accept in TES.`, related_deal_id: deal.id });
    if (!seedSellerAccepted) pendingNotifications.push({ user_id: resolvedSellerId, event_type: "new_lead", title: "New deal proposal", body: `${itemSummary} — ${estimatedValue} ${currency}. Review and accept in TES.`, related_deal_id: deal.id });
    if (pendingNotifications.length) await db.from("notifications").insert(pendingNotifications);

    return jsonResponse({ deal: { ...deal, buyer_name: buyerName, seller_name: sellerName } });
  } catch (e) { return errorResponse(e); }
});
