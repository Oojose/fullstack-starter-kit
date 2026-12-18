/**
 * Inspection-period rules — pure and deterministic so the buyer's dispute right and the scheduler's
 * release right can never both (or neither) apply at the same instant.
 *
 * Delivered is NOT Settled. When the seller reports delivery, a window opens
 * (inspection_ends_at = delivered_at + inspection_hours, fixed by the contract at funding time).
 *  - Buyer may dispute at any instant strictly BEFORE the window ends.
 *  - Funds are released only (a) when the buyer explicitly agrees, or (b) at/after the window end.
 *  - Silence is never read as agreement before the window closes.
 * Boundary: at exactly inspection_ends_at the window is closed -> dispute rejected, release allowed.
 */
export const DEFAULT_INSPECTION_HOURS = 24;

export function computeInspectionEnd(deliveredAt: Date, inspectionHours: number): Date {
  if (!Number.isFinite(inspectionHours) || inspectionHours <= 0) throw new Error("inspectionHours must be positive.");
  return new Date(deliveredAt.getTime() + inspectionHours * 3_600_000);
}

export function isWindowOpen(endsAt: Date, now: Date): boolean { return now.getTime() < endsAt.getTime(); }

export function canDispute(endsAt: Date | null, now: Date): boolean { return endsAt != null && isWindowOpen(endsAt, now); }

export type ReleaseReason = "buyer_agreed" | "window_expired" | "receipt_confirmed";
export function releaseReason(opts: { endsAt: Date | null; now: Date; buyerAgreed: boolean }): ReleaseReason | null {
  if (opts.buyerAgreed) return "buyer_agreed";
  if (opts.endsAt && !isWindowOpen(opts.endsAt, opts.now)) return "window_expired";
  return null;
}

// =====================================================================================================
// Contract-level agreement + receipt rules (spec §3, §4, §5, §12).
//
//  * Inspection is OFF by default. It is ON only if BOTH buyer and seller explicitly agreed BEFORE the
//    order was funded. Silence is never agreement; the flag alone is never enough.
//  * "Delivered" (DELIVERED_PENDING_REVIEW) means: goods handed over, awaiting the BUYER's receipt
//    confirmation. Nobody else's word (seller, delivery agent) can stand in for it.
//  * Receipt confirmed + inspection OFF  -> release now.
//  * Receipt confirmed + inspection ON   -> funds stay reserved for exactly INSPECTION_HOURS from the
//    receipt confirmation; automatic release at/after the end unless a dispute was opened first.
//  * No receipt confirmation -> never released automatically. The order stays at risk until a human acts.
// =====================================================================================================
export const INSPECTION_HOURS = 24;
const PRE_FUNDING = ["SUBMITTED", "APPROVED"];

export interface InspectionAgreement { buyerAgreedAt: string | null; sellerAgreedAt: string | null }

/** Active only when both parties agreed. */
export function isInspectionActive(a: InspectionAgreement): boolean { return Boolean(a.buyerAgreedAt && a.sellerAgreedAt); }

/** One party agrees to the 24-hour inspection period. Only possible while the contract is still open. */
export function recordInspectionAgreement(current: InspectionAgreement, by: "buyer" | "seller", orderStatus: string, now: Date): InspectionAgreement {
  if (!PRE_FUNDING.includes(orderStatus)) throw new Error("The contract is locked once the order is funded — inspection terms can no longer change.");
  const key = by === "buyer" ? "buyerAgreedAt" : "sellerAgreedAt";
  if (current[key]) throw new Error("You have already agreed to the inspection period.");
  return { ...current, [key]: now.toISOString() };
}

/** Either party may take back their agreement while the contract is still open; that switches inspection off. */
export function withdrawInspectionAgreement(current: InspectionAgreement, by: "buyer" | "seller", orderStatus: string): InspectionAgreement {
  if (!PRE_FUNDING.includes(orderStatus)) throw new Error("The contract is locked once the order is funded — inspection terms can no longer change.");
  return { ...current, [by === "buyer" ? "buyerAgreedAt" : "sellerAgreedAt"]: null };
}

/** The contract wording the UI must show verbatim (spec §4). */
export function contractSettlementClause(active: boolean): { title: string; body: string } {
  return active
    ? { title: "24-Hour Inspection Period", body: "In live mode, the payment provider holds the order payment for 24 hours after valid receipt confirmation, unless a valid dispute is raised." }
    : { title: "Immediate Settlement", body: "In live mode, the payment provider releases the order payment after valid delivery and buyer receipt confirmation." };
}

export type ReceiptDecision = { action: "settle_now" } | { action: "start_inspection"; endsAt: Date };
export function decideOnReceipt(opts: { inspectionActive: boolean; receiptAt: Date }): ReceiptDecision {
  return opts.inspectionActive ? { action: "start_inspection", endsAt: computeInspectionEnd(opts.receiptAt, INSPECTION_HOURS) } : { action: "settle_now" };
}

export interface ReleaseFacts {
  status: string; receiptConfirmedAt: Date | null; inspectionActive: boolean; inspectionEndsAt: Date | null;
  buyerReleasedEarly: boolean; now: Date;
}

/** Buyer can raise a defect before confirming receipt, and during an open inspection window — never after release. */
export function canRaiseDispute(f: Pick<ReleaseFacts, "status" | "receiptConfirmedAt" | "inspectionActive" | "inspectionEndsAt" | "now">): boolean {
  if (f.status !== "DELIVERED_PENDING_REVIEW") return false;
  if (!f.receiptConfirmedAt) return true;
  return f.inspectionActive && f.inspectionEndsAt != null && isWindowOpen(f.inspectionEndsAt, f.now);
}

/** The single rule for "may funds be released right now, and why". */
export function evaluateRelease(f: ReleaseFacts): ReleaseReason | null {
  if (f.status !== "DELIVERED_PENDING_REVIEW") return null;
  if (!f.receiptConfirmedAt) return null; // silence / agent word / seller word is never enough
  if (!f.inspectionActive) return "receipt_confirmed";
  if (f.buyerReleasedEarly) return "buyer_agreed";
  if (f.inspectionEndsAt && !isWindowOpen(f.inspectionEndsAt, f.now)) return "window_expired";
  return null;
}
