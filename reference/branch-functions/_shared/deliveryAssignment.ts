import { HttpError } from "./client.ts";
import { rankEligibleAgents, startDispatchCycle, offerToSpecificAgent } from "./dispatchEngine.ts";
import { planSelection, type SelectionMode } from "./deliverySelection.ts";

type Prepared = { pickupCity: string | null; ranked: { agentId: string }[]; plan: ReturnType<typeof planSelection> | null };
type Outcome = "auto" | "offered" | "awaiting_buyer" | "assigned" | "nobody";

/** Work out what the seller's choice means WITHOUT changing anything — so callers can reject a bad choice before they touch the order. */
// deno-lint-ignore no-explicit-any
export async function prepareSelection(db: any, order: { delivery_mode: string }, sellerId: string, o: { mode: SelectionMode; selectedAgentId?: string | null }): Promise<Prepared> {
  const { data: sp } = await db.from("seller_profiles").select("pickup_city").eq("user_id", sellerId).maybeSingle();
  if (o.mode === "seller_known") {
    // The seller (or Sourcer) vouches for someone on THEIR list: no area/vehicle/verification screening, but it must really be on their list.
    const plan = planSelection({ mode: o.mode, selectedAgentId: o.selectedAgentId, eligibleIds: [] });
    if (plan.action === "error") throw new HttpError(400, plan.message);
    const { data: k } = await db.from("known_transporters").select("agent_id").eq("owner_id", sellerId).eq("agent_id", o.selectedAgentId).maybeSingle();
    if (!k) throw new HttpError(403, "Add this transporter to your list first.");
    return { pickupCity: sp?.pickup_city ?? "", ranked: [], plan };
  }
  if (!sp?.pickup_city) return { pickupCity: null, ranked: [], plan: null };
  const { ranked } = await rankEligibleAgents(db, { pickupCity: sp.pickup_city, vehicleMode: order.delivery_mode });
  const plan = planSelection({ mode: o.mode, selectedAgentId: o.selectedAgentId, eligibleIds: ranked.map((r) => r.agentId) });
  if (plan.action === "error") throw new HttpError(400, plan.message);
  return { pickupCity: sp.pickup_city, ranked, plan };
}

/** Carry out a prepared choice (auto / seller picks / both agree / TES recommends). */
// deno-lint-ignore no-explicit-any
export async function executeSelection(db: any, order: any, o: { mode: SelectionMode }, prep: Prepared): Promise<{ outcome: Outcome; candidates: number }> {
  const { plan, pickupCity, ranked } = prep;
  if (!plan || (pickupCity === null)) return { outcome: "nobody", candidates: 0 };
  if (plan.action === "assign_known") return await assignKnown(db, order, plan.agentId, pickupCity);
  const base = { orderId: order.id, itemSummary: order.item_summary, pickupCity, deliveryCity: order.delivery_city ?? null };
  if (plan.action === "auto") {
    await db.from("orders").update({ delivery_selection_mode: o.mode === "tes_recommended" ? "tes_recommended" : "tes_auto", selected_delivery_agent_id: null, delivery_agent_agreed_by_seller: false, delivery_agent_agreed_by_buyer: false }).eq("id", order.id);
    const n = await startDispatchCycle(db, { ...base, vehicleMode: order.delivery_mode });
    return { outcome: n > 0 ? "auto" : "nobody", candidates: n };
  }
  if (plan.action === "error") return { outcome: "nobody", candidates: 0 };
  await db.from("orders").update({ delivery_selection_mode: o.mode, selected_delivery_agent_id: plan.agentId, delivery_agent_agreed_by_seller: true, delivery_agent_agreed_by_buyer: o.mode !== "buyer_seller_agree" }).eq("id", order.id);
  if (plan.action === "await_buyer_agreement") {
    await db.from("notifications").insert({ user_id: order.buyer_id, event_type: "order_status_change", title: "Agree on a transporter", body: `${order.item_summary}: the seller proposed a transporter. Open the order to agree or decline — the job is only offered once you both agree.`, related_order_id: order.id });
    return { outcome: "awaiting_buyer", candidates: ranked.length };
  }
  await offerToSpecificAgent(db, { ...base, agentId: plan.agentId });
  return { outcome: "offered", candidates: ranked.length };
}

/**
 * A transporter the seller knows. On the app: offered the job and confirms it as usual. Not on the app (a generated account): assigned straight away, because there is
 * nobody to press "accept"; the buyer, seller and transporter are all notified, and the buyer's receipt confirmation still gates every payment.
 */
// deno-lint-ignore no-explicit-any
async function assignKnown(db: any, order: any, agentId: string, pickupCity: string): Promise<{ outcome: Outcome; candidates: number }> {
  const { data: ap } = await db.from("agent_profiles").select("managed, claimed_at, display_name").eq("user_id", agentId).maybeSingle();
  if (!ap) throw new HttpError(404, "That transporter wasn't found.");
  const base = { orderId: order.id, itemSummary: order.item_summary, pickupCity, deliveryCity: order.delivery_city ?? null };
  const common = { delivery_selection_mode: "seller_known", selected_delivery_agent_id: agentId, delivery_agent_agreed_by_seller: true, delivery_agent_agreed_by_buyer: true };
  if (!(ap.managed && !ap.claimed_at)) {
    await db.from("orders").update(common).eq("id", order.id);
    await offerToSpecificAgent(db, { ...base, agentId });
    return { outcome: "offered", candidates: 1 };
  }
  const now = new Date().toISOString();
  const { data: moved } = await db.from("orders").update({ ...common, status: "IN_FULFILLMENT", agent_id: agentId, accepted_at: now }).eq("id", order.id).eq("status", "FUNDED").is("agent_id", null).select("id");
  if (!moved || moved.length === 0) throw new HttpError(409, "This order was just taken or changed. Refresh and try again.");
  await db.from("delivery_matches").delete().eq("order_id", order.id).in("status", ["queued", "offered"]);
  await db.from("agent_checkins").insert({ order_id: order.id, agent_id: agentId, status: "assigned" });
  await db.from("order_events").insert({ order_id: order.id, actor_user_id: order.seller_id, event_type: "AGENT_ASSIGNED", from_status: "FUNDED", to_status: "IN_FULFILLMENT", metadata: { via: "seller_known", off_app: true } });
  await db.from("audit_log").insert({ actor_user_id: order.seller_id, action: "DELIVERY_ASSIGNED_KNOWN_TRANSPORTER", entity_type: "order", entity_id: order.id, after_state: { agentId } });
  await db.from("notifications").insert([
    { user_id: order.buyer_id, event_type: "order_status_change", title: "Transporter chosen", body: `${order.item_summary}: ${ap.display_name} will deliver. They aren't on TES yet, so you'll confirm receipt yourself, and you can add their bank details on the order so they're paid automatically.`, related_order_id: order.id },
    { user_id: order.seller_id, event_type: "order_status_change", title: "Transporter assigned", body: `${order.item_summary}: ${ap.display_name} is assigned. Hand the goods over, mark the order shipped, then mark it delivered when they reach the buyer.`, related_order_id: order.id },
  ]);
  return { outcome: "assigned", candidates: 1 };
}

/** Prepare + execute in one go (for callers that haven't changed any state first, like select-delivery-agent). */
// deno-lint-ignore no-explicit-any
export async function applySelection(db: any, order: any, sellerId: string, o: { mode: SelectionMode; selectedAgentId?: string | null }) {
  return executeSelection(db, order, o, await prepareSelection(db, order, sellerId, o));
}
