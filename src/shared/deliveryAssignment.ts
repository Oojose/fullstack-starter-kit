import { HttpError } from "./client.ts";
import { rankEligibleAgents, startDispatchCycle, offerToSpecificAgent } from "./dispatchEngine.ts";
import { planSelection, type SelectionMode } from "./deliverySelection.ts";

type Prepared = { pickupCity: string | null; ranked: { agentId: string }[]; plan: ReturnType<typeof planSelection> | null };

/** Work out what the seller's choice means WITHOUT changing anything — so callers can reject a bad choice before they touch the order. */
// deno-lint-ignore no-explicit-any
export async function prepareSelection(db: any, order: { delivery_mode: string }, sellerId: string, o: { mode: SelectionMode; selectedAgentId?: string | null }): Promise<Prepared> {
  const { data: sp } = await db.from("seller_profiles").select("pickup_city").eq("user_id", sellerId).single();
  if (!sp?.pickup_city) return { pickupCity: null, ranked: [], plan: null };
  const { ranked } = await rankEligibleAgents(db, { pickupCity: sp.pickup_city, vehicleMode: order.delivery_mode });
  const plan = planSelection({ mode: o.mode, selectedAgentId: o.selectedAgentId, eligibleIds: ranked.map((r) => r.agentId) });
  if (plan.action === "error") throw new HttpError(400, plan.message);
  return { pickupCity: sp.pickup_city, ranked, plan };
}

/** Carry out a prepared choice (auto / seller picks / both agree / TES recommends). */
// deno-lint-ignore no-explicit-any
export async function executeSelection(db: any, order: any, o: { mode: SelectionMode }, prep: Prepared): Promise<{ outcome: "auto" | "offered" | "awaiting_buyer" | "nobody"; candidates: number }> {
  const { plan, pickupCity, ranked } = prep;
  if (!plan || !pickupCity) return { outcome: "nobody", candidates: 0 };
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

/** Prepare + execute in one go (for callers that haven't changed any state first, like select-delivery-agent). */
// deno-lint-ignore no-explicit-any
export async function applySelection(db: any, order: any, sellerId: string, o: { mode: SelectionMode; selectedAgentId?: string | null }) {
  return executeSelection(db, order, o, await prepareSelection(db, order, sellerId, o));
}
