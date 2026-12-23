import { allocateContract } from "@/lib/contract";
import { allocateSourcing } from "@/lib/sourcing";
import { toMinor } from "@/lib/settlement";
import { isInspectionActive } from "@/lib/contract";
import { DEFAULT_SERVICE_CHARGE_PCT } from "@/shared/fees";
import type { Order } from "@/types/domain";

/**
 * Spec §44: every transaction shows WHERE THE MONEY GOES and WHERE IT IS in the settlement process. Both come from the same pure
 * allocation code that actually settles, so the screen can never promise a split the server won't make.
 */
export type Stage = "awaiting_funding" | "in_escrow" | "awaiting_receipt" | "inspection_period" | "settlement_ready" | "settled" | "disputed" | "refunded" | "closed_unfunded";
export interface BreakdownLine { key: string; label: string; amountMinor: number; note?: string }
export interface Breakdown { totalMinor: number; lines: BreakdownLine[]; refundableMinor: number | null }

export const STAGE_LABEL: Record<Stage, string> = {
  awaiting_funding: "Awaiting deposit", in_escrow: "Held in escrow", awaiting_receipt: "Delivered — awaiting buyer's confirmation", inspection_period: "Inspection period",
  settlement_ready: "Settlement ready", settled: "Settled", disputed: "Disputed", refunded: "Refunded", closed_unfunded: "Closed",
};
export const STAGE_ORDER: Stage[] = ["awaiting_funding", "in_escrow", "awaiting_receipt", "inspection_period", "settlement_ready", "settled"];

export function orderStage(o: Pick<Order, "status" | "receiptConfirmedAt" | "inspectionBuyerAgreedAt" | "inspectionSellerAgreedAt">): Stage {
  switch (o.status) {
    case "SETTLED": case "CLOSED": case "RESOLVED": return "settled";
    case "DISPUTED": return "disputed";
    case "REFUNDED": return "refunded";
    case "REJECTED": case "CANCELLED": return "closed_unfunded";
    case "DELIVERED_PENDING_REVIEW": return !o.receiptConfirmedAt ? "awaiting_receipt" : isInspectionActive({ buyerAgreedAt: o.inspectionBuyerAgreedAt ?? null, sellerAgreedAt: o.inspectionSellerAgreedAt ?? null }) ? "inspection_period" : "settlement_ready";
    case "FUNDED": case "IN_FULFILLMENT": case "SHIPPED": case "AT_RISK": return "in_escrow";
    default: return "awaiting_funding";
  }
}

/** The split an order will settle into. Null until the contract is set (the delivery fee isn't known before the seller confirms the deposit). */
export function orderBreakdown(o: Order): Breakdown | null {
  if (o.deliveryFee == null) return null;
  const a = allocateContract({
    dealValueMinor: toMinor(o.total), deliveryFeeMinor: toMinor(o.deliveryFee), feePayer: o.feePayer ?? "seller_pays", platformBps: Math.round((o.platformCommissionPct ?? DEFAULT_SERVICE_CHARGE_PCT) * 100),
    dealAgentBps: Math.round((o.dealCommissionPct ?? 0) * 100), hasDealAgent: Boolean(o.dealAgentId), hasDeliveryAgent: Boolean(o.agentId),
  });
  const LABEL: Record<string, string> = { seller: "Seller", delivery_agent: "Delivery agent", deal_agent: "Deal agent", platform: "TES fee" };
  const lines: BreakdownLine[] = a.lines.filter((l) => l.amountMinor > 0 || l.role === "seller").map((l) => ({ key: l.role, label: LABEL[l.role] ?? l.role, amountMinor: l.amountMinor }));
  if (!o.agentId && o.deliveryFee > 0 && !lines.some((l) => l.key === "delivery_agent")) lines.splice(1, 0, { key: "delivery_agent", label: "Delivery agent", amountMinor: 0, note: "Assigned when an agent accepts" });
  // A free first deal has no platform line (it is zero), so say so instead of leaving the charge unexplained.
  if (o.feeWaiver === "first_deal" && !lines.some((l) => l.key === "platform")) lines.push({ key: "platform", label: "TES service charge", amountMinor: 0, note: "Free: this was the seller's first deal" });
  return { totalMinor: a.escrowMinor, lines, refundableMinor: null };
}

const SRC_DONE = new Set(["SETTLED", "CLOSED"]);
export function sourcingStage(status: string): Stage {
  if (SRC_DONE.has(status)) return "settled";
  if (status === "DISPUTED") return "disputed";
  if (status === "REFUNDED" || status === "PROCUREMENT_FAILED") return "refunded";
  if (["REJECTED", "CANCELLED", "EXPIRED"].includes(status)) return "closed_unfunded";
  if (status === "DELIVERED_PENDING_RECEIPT") return "awaiting_receipt";
  if (status === "RECEIPT_CONFIRMED" || status === "SETTLEMENT_READY") return "settlement_ready";
  if (["FUNDED", "PROCUREMENT_IN_PROGRESS", "PURCHASED", "DELIVERY_PENDING", "IN_TRANSIT"].includes(status)) return "in_escrow";
  return "awaiting_funding";
}

export interface SourcingBreakdownInput { quotedGoodsMinor: number; quotedSourcerFeeMinor: number; quotedDeliveryFeeMinor: number; quotedPlatformFeeMinor: number; actualGoodsMinor: number | null; hasDeliveryAgent?: boolean }
/** What the client approved, and (once the Sourcer has bought) how much of it is refundable because the goods cost less. */
export function sourcingBreakdown(r: SourcingBreakdownInput): Breakdown | null {
  if (r.quotedGoodsMinor + r.quotedSourcerFeeMinor + r.quotedDeliveryFeeMinor <= 0) return null;
  const a = allocateSourcing({ goodsCostMinor: r.quotedGoodsMinor, sourcerFeeMinor: r.quotedSourcerFeeMinor, deliveryFeeMinor: r.quotedDeliveryFeeMinor, platformFeeMinor: r.quotedPlatformFeeMinor });
  const lines: BreakdownLine[] = [
    { key: "goods", label: "Goods (paid to the market seller by the Sourcer)", amountMinor: r.actualGoodsMinor ?? r.quotedGoodsMinor, note: r.actualGoodsMinor != null ? "Actual purchase cost" : "Approved ceiling" },
    { key: "sourcer", label: "Sourcer fee", amountMinor: r.quotedSourcerFeeMinor },
    { key: "delivery", label: r.hasDeliveryAgent ? "Delivery (assigned transporter)" : "Delivery (Sourcer)", amountMinor: r.quotedDeliveryFeeMinor },
    ...(r.quotedPlatformFeeMinor > 0 ? [{ key: "platform", label: "TES fee", amountMinor: r.quotedPlatformFeeMinor }] : []),
  ];
  return { totalMinor: a.clientTotalMinor, lines, refundableMinor: r.actualGoodsMinor != null ? r.quotedGoodsMinor - r.actualGoodsMinor : 0 };
}
