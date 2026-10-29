/**
 * Sourcing settlement (pure, integer minor units). The client paid the QUOTED total into escrow; the Sourcer then bought
 * the goods for an ACTUAL price that can be lower. Rules:
 *  - The actual cost can never exceed the quoted goods cost (the client approved a ceiling, not a blank cheque).
 *  - The Sourcer is reimbursed the ACTUAL cost plus their fee; any saving goes back to the client — it is never kept.
 *  - Delivery fee goes to the delivery agent if there is one, otherwise to the Sourcer who delivered it themselves.
 *  - Conservation: sourcer + delivery agent + platform + client refund === escrow, always.
 */
export type SourcingPayee = "sourcer" | "delivery_agent" | "platform" | "client_refund";
export interface SourcingSettlementInput { quotedGoodsMinor: number; actualGoodsMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; platformFeeMinor: number; hasDeliveryAgent: boolean }
export interface SourcingSettlementLine { role: SourcingPayee; amountMinor: number; entryType: "sourcer_service_fee" | "delivery_agent_fee" | "platform_fee" | "refund" }
export interface SourcingSettlementResult { escrowMinor: number; savingMinor: number; lines: SourcingSettlementLine[] }

const nn = (n: number, name: string) => { if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer in minor units.`); };

export function allocateSourcingSettlement(i: SourcingSettlementInput): SourcingSettlementResult {
  nn(i.quotedGoodsMinor, "quotedGoodsMinor"); nn(i.actualGoodsMinor, "actualGoodsMinor"); nn(i.sourcerFeeMinor, "sourcerFeeMinor"); nn(i.deliveryFeeMinor, "deliveryFeeMinor"); nn(i.platformFeeMinor, "platformFeeMinor");
  if (i.actualGoodsMinor > i.quotedGoodsMinor) throw new Error("The recorded purchase cost is higher than the approved quote.");
  const escrowMinor = i.quotedGoodsMinor + i.sourcerFeeMinor + i.deliveryFeeMinor + i.platformFeeMinor;
  const savingMinor = i.quotedGoodsMinor - i.actualGoodsMinor;
  const sourcerMinor = i.actualGoodsMinor + i.sourcerFeeMinor + (i.hasDeliveryAgent ? 0 : i.deliveryFeeMinor);
  const lines: SourcingSettlementLine[] = [
    { role: "sourcer", amountMinor: sourcerMinor, entryType: "sourcer_service_fee" },
    ...(i.hasDeliveryAgent && i.deliveryFeeMinor > 0 ? [{ role: "delivery_agent" as const, amountMinor: i.deliveryFeeMinor, entryType: "delivery_agent_fee" as const }] : []),
    ...(i.platformFeeMinor > 0 ? [{ role: "platform" as const, amountMinor: i.platformFeeMinor, entryType: "platform_fee" as const }] : []),
    ...(savingMinor > 0 ? [{ role: "client_refund" as const, amountMinor: savingMinor, entryType: "refund" as const }] : []),
  ];
  if (lines.reduce((a, l) => a + l.amountMinor, 0) !== escrowMinor) throw new Error("Sourcing settlement conservation check failed.");
  return { escrowMinor, savingMinor, lines };
}

/** Procurement failed / delivery failed before the client received anything: the whole escrow returns to the client. */
export function allocateSourcingRefund(escrowMinor: number): SourcingSettlementLine[] {
  nn(escrowMinor, "escrowMinor");
  return escrowMinor > 0 ? [{ role: "client_refund", amountMinor: escrowMinor, entryType: "refund" }] : [];
}

/**
 * Admin resolution of a disputed sourcing request. POLICY: the admin chooses what percentage of the escrow the Sourcer receives
 * (0 = full refund to the client, 100 = Sourcer paid in full); the client gets the remainder. Whole minor units; the odd unit
 * goes to the client. Conservation holds: sourcer + client === escrow.
 */
export function allocateSourcingDispute(i: { escrowMinor: number; sourcerPercent: number }): { sourcerMinor: number; clientMinor: number } {
  nn(i.escrowMinor, "escrowMinor");
  if (!Number.isFinite(i.sourcerPercent) || i.sourcerPercent < 0 || i.sourcerPercent > 100) throw new Error("sourcerPercent must be between 0 and 100.");
  const sourcerMinor = Math.floor((i.escrowMinor * Math.round(i.sourcerPercent * 100)) / 10_000);
  return { sourcerMinor, clientMinor: i.escrowMinor - sourcerMinor };
}
