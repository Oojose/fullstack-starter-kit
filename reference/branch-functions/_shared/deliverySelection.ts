/**
 * Delivery-agent selection (spec §6-§7). Pure. Four modes decide HOW the agent for an order is chosen:
 *  tes_auto            TES ranks eligible agents and offers the job to #1, falling through on decline/expiry.
 *  seller_selects      the seller picks one eligible agent; ONLY that agent is offered the job.
 *  buyer_seller_agree  the seller proposes an agent; the offer goes out only after the BUYER agrees too (both agreements are recorded).
 *  tes_recommended     TES shows ranked suggestions; the seller accepts one, picks another, or lets TES assign automatically.
 *  seller_known        the seller (or Sourcer) picks a transporter THEY know from their own list. They vouch for them, so the area/vehicle/verification
 *                      checks are skipped. A transporter who is on the app still confirms the job; one who isn't (a generated account) is assigned straight away.
 * An agent can only be selected if they are ELIGIBLE (service area, vehicle, available, verified, has the delivery capability).
 */
export const SELECTION_MODES = ["tes_auto", "seller_selects", "buyer_seller_agree", "tes_recommended", "seller_known"] as const;
export type SelectionMode = (typeof SELECTION_MODES)[number];

export type SelectionPlan =
  | { action: "auto" }
  | { action: "offer_agent"; agentId: string }
  | { action: "await_buyer_agreement"; agentId: string }
  | { action: "assign_known"; agentId: string }
  | { action: "error"; message: string };

export function planSelection(i: { mode: SelectionMode; selectedAgentId?: string | null; eligibleIds: string[] }): SelectionPlan {
  if (!SELECTION_MODES.includes(i.mode)) return { action: "error", message: "Unknown delivery selection mode." };
  if (i.mode === "tes_auto") return { action: "auto" };
  if (i.mode === "seller_known") return i.selectedAgentId ? { action: "assign_known", agentId: i.selectedAgentId } : { action: "error", message: "Choose a transporter from your list." };
  if (!i.selectedAgentId) {
    // "TES recommends" with no pick means: allow automatic assignment. The other two modes require a named agent.
    return i.mode === "tes_recommended" ? { action: "auto" } : { action: "error", message: "Choose a transporter." };
  }
  if (!i.eligibleIds.includes(i.selectedAgentId)) return { action: "error", message: "That agent isn't eligible for this delivery (area, vehicle, availability or verification)." };
  return i.mode === "buyer_seller_agree" ? { action: "await_buyer_agreement", agentId: i.selectedAgentId } : { action: "offer_agent", agentId: i.selectedAgentId };
}

/** After the buyer answers a proposed agent. The job is offered only when BOTH sides agreed. */
export function afterBuyerDecision(i: { buyerAgrees: boolean; sellerAgreed: boolean }): "offer" | "back_to_seller" {
  return i.buyerAgrees && i.sellerAgreed ? "offer" : "back_to_seller";
}

/** Whether a seller may (re)choose the agent now: only before anyone has taken the job and while no offer is live. */
export function canReassign(i: { status: string; hasAgent: boolean; liveOfferExists: boolean }): { ok: boolean; reason?: string } {
  if (i.status !== "FUNDED") return { ok: false, reason: "The transporter can only be changed before the order is picked up." };
  if (i.hasAgent) return { ok: false, reason: "A transporter has already accepted this order." };
  if (i.liveOfferExists) return { ok: false, reason: "An agent is currently being offered this job — wait for their answer first." };
  return { ok: true };
}
