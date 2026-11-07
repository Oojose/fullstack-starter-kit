/**
 * Canonical order state machine (§17, §7). This is the SOURCE OF TRUTH — it runs inside
 * Edge Functions with the service role, never trusted from the browser. A parallel copy in
 * src/lib/order-state-machine.ts exists ONLY for optimistic client-side UI decisions (e.g.
 * "show the confirm button"); if the two ever disagree, this file wins because only this one
 * actually gates the database write.
 */
export type OrderStatus =
  | "DRAFT" | "SUBMITTED" | "APPROVED" | "FUNDED" | "IN_FULFILLMENT" | "SHIPPED" | "AT_RISK"
  | "DELIVERED_PENDING_REVIEW" | "DISPUTED" | "SETTLED" | "CLOSED"
  | "REJECTED" | "CANCELLED" | "REFUNDED" | "RESOLVED";

export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  DRAFT: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["APPROVED", "REJECTED", "CANCELLED"], // never straight to IN_FULFILLMENT: money must be escrowed first (deposit -> confirm-deposit)
  APPROVED: ["FUNDED", "CANCELLED"],
  FUNDED: ["IN_FULFILLMENT", "DISPUTED"],
  IN_FULFILLMENT: ["SHIPPED", "AT_RISK", "CANCELLED"],
  SHIPPED: ["DELIVERED_PENDING_REVIEW", "AT_RISK"],
  AT_RISK: ["SHIPPED", "DELIVERED_PENDING_REVIEW", "CANCELLED"],
  // DELIVERED_PENDING_REVIEW *is* the inspection window. SETTLED is reachable from here only via the
  // settlement path (buyer agreement or window expiry — see inspection.ts); never from "delivered" alone.
  DELIVERED_PENDING_REVIEW: ["SETTLED", "DISPUTED"],
  DISPUTED: ["SETTLED", "REFUNDED", "RESOLVED"],
  SETTLED: ["CLOSED"],
  CLOSED: [],
  REJECTED: [],
  CANCELLED: [],
  REFUNDED: [],
  RESOLVED: ["SETTLED", "REFUNDED"],
};

export function assertTransition(from: OrderStatus, to: OrderStatus) {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
    throw new Error(`Cannot move an order from ${from} to ${to}.`);
  }
}

/** Statuses from which funds may be released. Delivered-but-uninspected orders qualify only through
 *  inspection.ts#releaseReason; a DISPUTED order releases only through explicit resolution. */
export const SETTLEABLE_FROM: OrderStatus[] = ["DELIVERED_PENDING_REVIEW", "DISPUTED", "RESOLVED"];
