/**
 * Who is holding an order up, and what should this person do next? One definition used by Home, the Orders list
 * filters and the order rows, so "needs you" means the same thing everywhere. Pure — covered by nextStep.test.ts.
 *
 * Lifecycle (supabase/functions): SUBMITTED (seller has not accepted yet: terms_accepted_at is null) -> seller accepts -> SUBMITTED (buyer pays)
 * -> APPROVED (buyer paid; seller confirms the payment arrived) -> FUNDED -> IN_FULFILLMENT -> SHIPPED -> DELIVERED_PENDING_REVIEW (buyer confirms or disputes) -> SETTLED.
 */
export type Viewer = "buyer" | "seller" | "agent";
export interface OrderLike { status: string; termsAcceptedAt?: string | null; riskState?: string | null }
export interface NextStep { needsYou: boolean; tone: "action" | "waiting" | "risk" | "done"; label: string }

export const TERMINAL_STATUSES = ["SETTLED", "CLOSED", "REJECTED", "CANCELLED", "REFUNDED", "RESOLVED"] as const;
const TERMINAL = new Set<string>(TERMINAL_STATUSES);
export const isOpen = (o: OrderLike) => !TERMINAL.has(o.status) && o.status !== "DRAFT";

const act = (label: string): NextStep => ({ needsYou: true, tone: "action", label });
const wait = (label: string): NextStep => ({ needsYou: false, tone: "waiting", label });

export function nextStep(o: OrderLike, who: Viewer): NextStep {
  if (TERMINAL.has(o.status)) return { needsYou: false, tone: "done", label: o.status === "SETTLED" || o.status === "CLOSED" || o.status === "RESOLVED" ? "Completed" : o.status === "REFUNDED" ? "Refunded" : "Closed" };
  if (o.status === "DRAFT") return wait("Not sent yet");
  if (o.status === "DISPUTED") return { needsYou: true, tone: "risk", label: "In dispute — check the case" };
  if (o.status === "AT_RISK" || o.riskState === "at_risk") return { needsYou: true, tone: "risk", label: who === "buyer" ? "Delivery may be late — review" : "Running late — review" };

  switch (who) {
    case "seller":
      switch (o.status) {
        case "SUBMITTED": return o.termsAcceptedAt ? wait("Waiting for the buyer to pay") : act("Accept or decline this request");
        case "APPROVED": return act("Confirm the payment arrived");
        case "FUNDED": return act("Prepare the order");
        case "IN_FULFILLMENT": return act("Hand over and mark shipped");
        case "SHIPPED": return wait("On its way to the buyer");
        case "DELIVERED_PENDING_REVIEW": return wait("Waiting for the buyer to confirm");
      }
      break;
    case "buyer":
      switch (o.status) {
        case "SUBMITTED": return o.termsAcceptedAt ? act("Pay to start the order") : wait("Waiting for the seller to accept");
        case "APPROVED": return wait("Waiting for the seller to confirm your payment");
        case "FUNDED": case "IN_FULFILLMENT": return wait("Seller is preparing your order");
        case "SHIPPED": return wait("On its way to you");
        case "DELIVERED_PENDING_REVIEW": return act("Confirm you received it, or raise a problem");
      }
      break;
    case "agent":
      switch (o.status) {
        case "FUNDED": case "IN_FULFILLMENT": return wait("Waiting for the seller to hand over");
        case "SHIPPED": return act("Deliver, then record the handover");
        case "DELIVERED_PENDING_REVIEW": return wait("Waiting for the buyer to confirm");
      }
      break;
  }
  return wait("In progress");
}

export const needsMyAction = (o: OrderLike, who: Viewer) => isOpen(o) && nextStep(o, who).needsYou;
