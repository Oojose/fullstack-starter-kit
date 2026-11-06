import { authedClient, serviceClient, getCallerId, jsonResponse, errorResponse, HttpError } from "../_shared/client.ts";
import { idempotent } from "../_shared/idempotency.ts";
import { enforceRateLimit } from "../_shared/rateLimit.ts";
import { CORS_HEADERS } from "../_shared/cors.ts";

/** The buyer a deal is proposed to: by id (what the exact-match search returns) or, for older clients, by email. Must hold the buyer role. */
// deno-lint-ignore no-explicit-any
async function findBuyer(db: any, ref: { buyerId?: string; buyerEmail?: string }): Promise<{ id: string; display_name: string } | null> {
  if (ref.buyerId) {
    const { data: held } = await db.from("profile_roles").select("user_id").eq("user_id", ref.buyerId).eq("role", "buyer").maybeSingle();
    if (!held) return null;
    const { data } = await db.from("profiles").select("id, display_name").eq("id", ref.buyerId).maybeSingle();
    return data;
  }
  if (!ref.buyerEmail) return null;
  const { data } = await db.from("profiles").select("id, display_name").eq("email", ref.buyerEmail).eq("role", "buyer").maybeSingle();
  return data;
}

/**
 * Supports any of the three roles
 * proposing a deal. The caller's own role
 * determines what they need to supply:
 *   - seller proposes  -> needs buyerId (found by exact phone/username; buyerEmail still works) (counterpart = buyer, who must accept-deal)
 *   - buyer proposes   -> needs sellerId   (counterpart = seller, who must accept-deal)
 *   - agent proposes   -> needs buyerId (or buyerEmail) + sellerId (BOTH must accept-deal — the agent is
 *                          introducing two people who may not have talked yet)
 * No order is created here — that happens in accept-deal, once every required acceptance is in.
 * There's still no public buyer directory (see docs/JOURNEYS.md): any flow that needs to find
 * a buyer does it by exact phone number, username or email, never by browsing.
 */
Deno.serve(idempotent("create-deal", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  try {
    const callerId = await getCallerId(req);
    await enforceRateLimit(serviceClient(), callerId, "create_deal", { limit: 30, windowMs: 3600000 }, "proposing deals");   // abuse / cost control
    const { buyerEmail, buyerId: buyerIdInput, sellerId, itemSummary, estimatedValue, currency = "NGN", commissionPct } = await req.json();
    if (!itemSummary || !(estimatedValue > 0)) throw new HttpError(400, "itemSummary and estimatedValue are required.");

    const userClient = authedClient(req);
    const { data: caller } = await userClient.from("profiles").select("id, role, display_name").eq("id", callerId).single();
    if (!caller) throw new HttpError(401, "Profile not found.");

    const db = serviceClient();
    let buyerId: string, buyerName: string, resolvedSellerId: string, sellerName: string;
    let seedBuyerAccepted = false, seedSellerAccepted = false;
    const effectiveCommission = commissionPct ?? (caller.role === "agent" ? 2.5 : 0);

    if (caller.role === "agent") {
      if (!(buyerIdInput || buyerEmail) || !sellerId) throw new HttpError(400, "A deal broker proposing a deal needs both the buyer and the seller.");
      const buyer = await findBuyer(db, { buyerId: buyerIdInput, buyerEmail });
      if (!buyer) throw new HttpError(404, "No buyer found with those details.");
      const { data: seller } = await db.from("seller_profiles").select("user_id, business_name").eq("user_id", sellerId).single();
      if (!seller) throw new HttpError(404, "Seller not found.");
      buyerId = buyer.id; buyerName = buyer.display_name; resolvedSellerId = seller.user_id; sellerName = seller.business_name;
    } else if (caller.role === "seller") {
      if (!(buyerIdInput || buyerEmail)) throw new HttpError(400, "A seller proposing a deal needs to say who the buyer is.");
      const buyer = await findBuyer(db, { buyerId: buyerIdInput, buyerEmail });
      if (!buyer) throw new HttpError(404, "No buyer found with those details.");
      if (buyer.id === caller.id) throw new HttpError(400, "You can't propose a deal to yourself.");
      buyerId = buyer.id; buyerName = buyer.display_name; resolvedSellerId = caller.id; sellerName = caller.display_name;
      seedSellerAccepted = true; // the seller proposing it is implicitly agreeing to their own terms
    } else if (caller.role === "buyer") {
      if (!sellerId) throw new HttpError(400, "A buyer proposing a deal needs a sellerId.");
      const { data: seller } = await db.from("seller_profiles").select("user_id, business_name").eq("user_id", sellerId).single();
      if (!seller) throw new HttpError(404, "Seller not found.");
      if (seller.user_id === caller.id) throw new HttpError(400, "You can't propose a deal to yourself.");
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
}));
