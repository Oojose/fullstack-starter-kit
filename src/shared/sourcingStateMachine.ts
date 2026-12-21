/** Sourcing state machine (spec §33). The server decides transitions; the browser only asks. Pure. */
export const SOURCING_STATES = [
  "DRAFT", "SUBMITTED", "MATCHING", "SOURCER_OFFERED", "SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY",
  "CLIENT_APPROVAL_REQUIRED", "PAYMENT_PENDING", "FUNDED", "PROCUREMENT_IN_PROGRESS", "PURCHASED", "DELIVERY_PENDING", "IN_TRANSIT",
  "DELIVERED_PENDING_RECEIPT", "RECEIPT_CONFIRMED", "INSPECTION_PERIOD_ACTIVE", "SETTLEMENT_READY", "SETTLED", "CLOSED",
  "REJECTED", "CANCELLED", "EXPIRED", "DISPUTED", "PROCUREMENT_FAILED", "DELIVERY_FAILED", "REFUNDED", "RESOLVED",
] as const;
export type SourcingStatus = (typeof SOURCING_STATES)[number];

export const SOURCING_TRANSITIONS: Record<SourcingStatus, SourcingStatus[]> = {
  DRAFT: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["MATCHING", "CANCELLED"],
  MATCHING: ["SOURCER_OFFERED", "EXPIRED", "REJECTED", "CANCELLED"],
  SOURCER_OFFERED: ["SOURCER_ACCEPTED", "MATCHING", "EXPIRED", "CANCELLED"],
  SOURCER_ACCEPTED: ["VERIFYING", "NEGOTIATING", "QUOTE_READY", "MATCHING", "CANCELLED"],
  VERIFYING: ["NEGOTIATING", "QUOTE_READY", "PROCUREMENT_FAILED", "CANCELLED"],
  NEGOTIATING: ["VERIFYING", "QUOTE_READY", "PROCUREMENT_FAILED", "CANCELLED"],
  QUOTE_READY: ["CLIENT_APPROVAL_REQUIRED", "NEGOTIATING", "CANCELLED"],
  CLIENT_APPROVAL_REQUIRED: ["PAYMENT_PENDING", "NEGOTIATING", "CANCELLED"],
  PAYMENT_PENDING: ["FUNDED", "NEGOTIATING", "CANCELLED"],
  FUNDED: ["PROCUREMENT_IN_PROGRESS", "REFUNDED"],
  PROCUREMENT_IN_PROGRESS: ["PURCHASED", "PROCUREMENT_FAILED", "NEGOTIATING"],
  PURCHASED: ["DELIVERY_PENDING"],
  DELIVERY_PENDING: ["IN_TRANSIT", "DELIVERY_FAILED"],
  IN_TRANSIT: ["DELIVERED_PENDING_RECEIPT", "DELIVERY_FAILED"],
  DELIVERED_PENDING_RECEIPT: ["RECEIPT_CONFIRMED", "DISPUTED"],
  RECEIPT_CONFIRMED: ["INSPECTION_PERIOD_ACTIVE", "SETTLEMENT_READY"],
  INSPECTION_PERIOD_ACTIVE: ["SETTLEMENT_READY", "DISPUTED"],
  SETTLEMENT_READY: ["SETTLED", "DISPUTED"],
  SETTLED: ["CLOSED"],
  DISPUTED: ["RESOLVED", "REFUNDED", "SETTLED"],
  PROCUREMENT_FAILED: ["REFUNDED"],
  DELIVERY_FAILED: ["DELIVERY_PENDING", "REFUNDED"],
  RESOLVED: ["SETTLED", "REFUNDED", "CLOSED"],
  REFUNDED: ["CLOSED"],
  CLOSED: [], REJECTED: [], CANCELLED: [], EXPIRED: [],
};

/** A reason is mandatory when entering these (spec §33: every transition records reason). */
export const REASON_REQUIRED: SourcingStatus[] = ["REJECTED", "CANCELLED", "EXPIRED", "DISPUTED", "PROCUREMENT_FAILED", "DELIVERY_FAILED", "REFUNDED", "RESOLVED", "MATCHING"];
export const SOURCING_TERMINAL: SourcingStatus[] = ["CLOSED", "REJECTED", "CANCELLED", "EXPIRED"];
/** Only these states are on the happy path of money; before FUNDED nothing has left the client's reserve. */
export const PRE_FUNDING: SourcingStatus[] = ["DRAFT", "SUBMITTED", "MATCHING", "SOURCER_OFFERED", "SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING", "QUOTE_READY", "CLIENT_APPROVAL_REQUIRED", "PAYMENT_PENDING"];

export interface SourcingTransitionEvent {
  from: SourcingStatus; to: SourcingStatus; actorId: string | null; at: string; reason: string | null; metadata: Record<string, unknown>;
}
export function canTransition(from: SourcingStatus, to: SourcingStatus) { return SOURCING_TRANSITIONS[from]?.includes(to) ?? false; }

export function buildSourcingTransition(o: { from: SourcingStatus; to: SourcingStatus; actorId: string | null; reason?: string | null; metadata?: Record<string, unknown>; now?: Date }): SourcingTransitionEvent {
  if (!canTransition(o.from, o.to)) throw new Error(`Cannot move a sourcing request from ${o.from} to ${o.to}.`);
  if (REASON_REQUIRED.includes(o.to) && !(o.reason && o.reason.trim())) throw new Error(`A reason is required to move a request to ${o.to}.`);
  return { from: o.from, to: o.to, actorId: o.actorId, at: (o.now ?? new Date()).toISOString(), reason: o.reason?.trim() || null, metadata: o.metadata ?? {} };
}

/** Plain-language label for the UI so raw enum names never reach the user. */
export const SOURCING_LABEL: Record<SourcingStatus, string> = {
  DRAFT: "Draft", SUBMITTED: "Submitted", MATCHING: "Finding a Sourcer", SOURCER_OFFERED: "Offered to a Sourcer", SOURCER_ACCEPTED: "Sourcer accepted",
  VERIFYING: "Verifying the goods", NEGOTIATING: "Negotiating", QUOTE_READY: "Quote ready", CLIENT_APPROVAL_REQUIRED: "Waiting for your approval", PAYMENT_PENDING: "Payment pending",
  FUNDED: "Funded", PROCUREMENT_IN_PROGRESS: "Buying the goods", PURCHASED: "Goods purchased", DELIVERY_PENDING: "Arranging delivery", IN_TRANSIT: "On the way",
  DELIVERED_PENDING_RECEIPT: "Delivered — confirm receipt", RECEIPT_CONFIRMED: "Receipt confirmed", INSPECTION_PERIOD_ACTIVE: "Inspection period", SETTLEMENT_READY: "Ready to settle",
  SETTLED: "Settled", CLOSED: "Closed", REJECTED: "No Sourcer available", CANCELLED: "Cancelled", EXPIRED: "Expired", DISPUTED: "In dispute",
  PROCUREMENT_FAILED: "Could not buy the goods", DELIVERY_FAILED: "Delivery failed", REFUNDED: "Refunded", RESOLVED: "Dispute resolved",
};
