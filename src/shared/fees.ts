/**
 * Service charge and receipts — pure, integer minor units, no I/O. Used by the web app AND the Edge Functions (keep the two copies identical).
 *
 * THE MODEL (what the Terms say, and what the screens show):
 *   - During the 0% pilot, TES charges no service commission. Any later rate must be published through the authenticated Admin + AAL2 workflow.
 *   - It is taken from the SELLER's payout at the moment funds are released — never from the deposit. A cancelled, refunded or fully-refunded order is never charged.
 *   - A seller's first completed deal carries no service charge. The database decides this when the order is created and records it on the order (`feeWaiver`).
 *   - Buyers pay the deal value plus their share of delivery (if any), and no TES fee.
 *   - Every party gets an itemised receipt that adds up to exactly what they paid or received.
 */
import { allocateSettlement, type DisputeResult, type FeePayer } from "./settlement.ts";
import type { ContractAllocation, PayeeRole } from "./allocation.ts";

/** The rate used only if no active rate can be read. The live rate is platform_commission_configs (admin-tunable). */
export const DEFAULT_SERVICE_CHARGE_PCT = 0;

export type FeeWaiver = "first_deal";
export type ReceiptRole = "buyer" | "seller" | "delivery_agent" | "deal_agent" | "client" | "sourcer";
/** The person who paid into escrow: a buyer on an order, a client on a sourcing request. */
export const isPayer = (role: ReceiptRole): boolean => role === "buyer" || role === "client";
/** credit: money in for this person · debit: money out · info: shown for transparency, not part of the total. */
export type ReceiptLineKind = "credit" | "debit" | "info";
export interface ReceiptLine { key: string; label: string; amountMinor: number; kind: ReceiptLineKind; note?: string }
export interface ReceiptDraft { role: ReceiptRole; userId: string; lines: ReceiptLine[]; totalMinor: number; totalLabel: string }

/** The heading of a receipt's bottom line: what the payer paid (net of anything returned to them), or what reached everyone else's TES balance. */
export const receiptTotalLabel = (role: ReceiptRole, lines: ReceiptLine[] = []): string =>
  isPayer(role) ? (lines.some((l) => l.kind === "credit") ? "Net cost to you" : "Total paid") : "Paid to your TES balance";

/** Basis points → "5%" / "2.5%". */
export function formatPct(bps: number): string { return `${Number((bps / 100).toFixed(2))}%`; }

/** The one-line explanation of the charge, used on order screens and in the Terms. */
export function serviceChargeSummary(opts: { commissionPct: number; firstDealFree: boolean }): string {
  const pct = `${Number(opts.commissionPct.toFixed(2))}%`;
  return opts.firstDealFree
    ? `Your first deal is free: no TES service charge. After that it is ${pct} of the deal value, taken from the seller's payout only when the deal completes.`
    : `TES service charge: ${pct} of the deal value, taken from the seller's payout only when the deal completes. Nothing is charged if the order is cancelled or refunded.`;
}

/** "₦1,234.50" — locale-aware, minor units in, never floats on the way in. */
export function formatMinor(minor: number, currency: string): string {
  try { return new Intl.NumberFormat("en-NG", { style: "currency", currency }).format(minor / 100); }
  catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
}

/** How a receipt line's amount is written everywhere (screen and email): "+₦5,000.00", "−₦500.00", or "Free" for a service charge of nothing — never a bare zero. */
export function receiptLineAmount(l: ReceiptLine, currency: string, minus = "−"): string {
  if (l.key === "service_charge" && l.amountMinor === 0) return "Free";
  return `${l.kind === "credit" ? "+" : l.kind === "debit" ? minus : ""}${formatMinor(l.amountMinor, currency)}`;
}

export interface ReceiptInput {
  dealValueMinor: number; deliveryFeeMinor: number; feePayer: FeePayer; commissionBps: number; dealAgentBps?: number;
  feeWaiver: FeeWaiver | null;
  allocation: ContractAllocation;
  parties: { buyerId: string; sellerId: string; deliveryAgentId?: string | null; dealAgentId?: string | null };
}

const amountFor = (a: ContractAllocation, role: PayeeRole) => a.lines.filter((l) => l.role === role).reduce((s, l) => s + l.amountMinor, 0);

/**
 * One receipt per party for a settled order. `allocation` is the exact result the settlement posted to the ledger, so a receipt can never show money the ledger did not move.
 * Invariant (tested): for buyer, total = sum of debits; for the others, total = sum of credits − sum of debits.
 */
export function buildReceipts(i: ReceiptInput): ReceiptDraft[] {
  const base = allocateSettlement({ dealValueMinor: i.dealValueMinor, deliveryFeeMinor: i.deliveryFeeMinor, feePayer: i.feePayer, commissionBps: i.commissionBps });
  const out: ReceiptDraft[] = [];

  const buyerLines: ReceiptLine[] = [{ key: "deal_value", label: "Deal value", amountMinor: i.dealValueMinor, kind: "debit" }];
  if (base.buyerFeeShareMinor > 0) buyerLines.push({ key: "delivery_share", label: "Delivery fee (your share)", amountMinor: base.buyerFeeShareMinor, kind: "debit" });
  buyerLines.push({ key: "service_charge", label: "TES service charge", amountMinor: 0, kind: "info", note: "Not charged to buyers. It is paid by the seller from the payout." });
  out.push({ role: "buyer", userId: i.parties.buyerId, lines: buyerLines, totalMinor: i.dealValueMinor + base.buyerFeeShareMinor, totalLabel: receiptTotalLabel("buyer") });

  const dealAgentMinor = amountFor(i.allocation, "deal_agent");
  const sellerLines: ReceiptLine[] = [{ key: "deal_value", label: "Deal value", amountMinor: i.dealValueMinor, kind: "credit" }];
  if (i.feeWaiver === "first_deal") sellerLines.push({ key: "service_charge", label: "TES service charge", amountMinor: 0, kind: "debit", note: "Free: this was your first deal." });
  else sellerLines.push({ key: "service_charge", label: `TES service charge (${formatPct(i.commissionBps)})`, amountMinor: base.commissionMinor, kind: "debit" });
  if (base.sellerFeeShareMinor > 0) sellerLines.push({ key: "delivery_share", label: "Delivery fee (your share)", amountMinor: base.sellerFeeShareMinor, kind: "debit" });
  if (dealAgentMinor > 0) sellerLines.push({ key: "deal_agent", label: "Deal agent commission", amountMinor: dealAgentMinor, kind: "debit" });
  out.push({ role: "seller", userId: i.parties.sellerId, lines: sellerLines, totalMinor: amountFor(i.allocation, "seller"), totalLabel: receiptTotalLabel("seller") });

  const deliveryMinor = amountFor(i.allocation, "delivery_agent");
  if (i.parties.deliveryAgentId && deliveryMinor > 0) {
    out.push({ role: "delivery_agent", userId: i.parties.deliveryAgentId, lines: [{ key: "delivery_fee", label: "Delivery fee", amountMinor: deliveryMinor, kind: "credit" }], totalMinor: deliveryMinor, totalLabel: receiptTotalLabel("delivery_agent") });
  }
  if (i.parties.dealAgentId && dealAgentMinor > 0) {
    out.push({ role: "deal_agent", userId: i.parties.dealAgentId, lines: [{ key: "deal_agent", label: "Deal agent commission", amountMinor: dealAgentMinor, kind: "credit" }], totalMinor: dealAgentMinor, totalLabel: receiptTotalLabel("deal_agent") });
  }
  return out;
}

/** Does the receipt add up? Used by tests and as a last check before a receipt is stored. A payer's total is what they paid minus anything returned; everyone else's is what they received minus charges. */
export function receiptAddsUp(r: Pick<ReceiptDraft, "role" | "lines" | "totalMinor">): boolean {
  const credits = r.lines.filter((l) => l.kind === "credit").reduce((s, l) => s + l.amountMinor, 0);
  const debits = r.lines.filter((l) => l.kind === "debit").reduce((s, l) => s + l.amountMinor, 0);
  return isPayer(r.role) ? debits - credits === r.totalMinor : credits - debits === r.totalMinor;
}

const draft = (role: ReceiptRole, userId: string, lines: ReceiptLine[]): ReceiptDraft => {
  const credits = lines.filter((l) => l.kind === "credit").reduce((s, l) => s + l.amountMinor, 0);
  const debits = lines.filter((l) => l.kind === "debit").reduce((s, l) => s + l.amountMinor, 0);
  return { role, userId, lines, totalMinor: isPayer(role) ? debits - credits : credits - debits, totalLabel: receiptTotalLabel(role, lines) };
};
const paidIntoEscrow = (escrowMinor: number): ReceiptLine => ({ key: "escrow", label: "Paid into escrow", amountMinor: escrowMinor, kind: "debit" });

/**
 * Receipts when a dispute is decided. `allocation` is exactly what the settlement posted. The buyer's receipt shows what they put in escrow and what came back;
 * the seller's shows their share and the service charge taken from it; the transporter's shows the delivery fee.
 */
export function buildDisputeReceipts(i: { escrowMinor: number; allocation: DisputeResult; commissionBps: number; parties: { buyerId: string; sellerId: string; deliveryAgentId?: string | null } }): ReceiptDraft[] {
  const a = i.allocation; const out: ReceiptDraft[] = [];
  const buyer: ReceiptLine[] = [paidIntoEscrow(i.escrowMinor)];
  if (a.buyerMinor > 0) buyer.push({ key: "refund", label: "Returned to you after the decision", amountMinor: a.buyerMinor, kind: "credit" });
  out.push(draft("buyer", i.parties.buyerId, buyer));
  const sellerGross = a.sellerMinor + a.platformMinor;
  if (sellerGross > 0) {
    const seller: ReceiptLine[] = [{ key: "decision_share", label: "Your share of the escrow after the decision", amountMinor: sellerGross, kind: "credit" }];
    if (a.platformMinor > 0) seller.push({ key: "service_charge", label: `TES service charge (${formatPct(i.commissionBps)})`, amountMinor: a.platformMinor, kind: "debit" });
    out.push(draft("seller", i.parties.sellerId, seller));
  }
  if (i.parties.deliveryAgentId && a.agentMinor > 0) out.push(draft("delivery_agent", i.parties.deliveryAgentId, [{ key: "delivery_fee", label: "Delivery fee", amountMinor: a.agentMinor, kind: "credit" }]));
  return out;
}

/** Receipts for a completed sourcing request: the client's itemised cost, the Sourcer's reimbursement and fee, and the transporter's delivery fee. */
export function buildSourcingReceipts(i: { actualGoodsMinor: number; savingMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; platformFeeMinor: number; hasDeliveryAgent: boolean; parties: { clientId: string; sourcerId: string; deliveryAgentId?: string | null } }): ReceiptDraft[] {
  const out: ReceiptDraft[] = [];
  const client: ReceiptLine[] = [{ key: "goods", label: "Goods (actual cost)", amountMinor: i.actualGoodsMinor, kind: "debit" }, { key: "sourcer_fee", label: "Sourcer's fee", amountMinor: i.sourcerFeeMinor, kind: "debit" }];
  if (i.deliveryFeeMinor > 0) client.push({ key: "delivery_fee", label: "Delivery", amountMinor: i.deliveryFeeMinor, kind: "debit" });
  if (i.platformFeeMinor > 0) client.push({ key: "service_charge", label: "TES service fee", amountMinor: i.platformFeeMinor, kind: "debit" });
  if (i.savingMinor > 0) client.push({ key: "saving", label: "Saved against the approved quote", amountMinor: i.savingMinor, kind: "info", note: "Already returned to your TES balance." });
  out.push(draft("client", i.parties.clientId, client));
  const sourcer: ReceiptLine[] = [{ key: "goods", label: "Goods cost reimbursed", amountMinor: i.actualGoodsMinor, kind: "credit" }, { key: "sourcer_fee", label: "Your fee", amountMinor: i.sourcerFeeMinor, kind: "credit" }];
  if (!i.hasDeliveryAgent && i.deliveryFeeMinor > 0) sourcer.push({ key: "delivery_fee", label: "Delivery (you delivered it)", amountMinor: i.deliveryFeeMinor, kind: "credit" });
  out.push(draft("sourcer", i.parties.sourcerId, sourcer));
  if (i.hasDeliveryAgent && i.deliveryFeeMinor > 0 && i.parties.deliveryAgentId) out.push(draft("delivery_agent", i.parties.deliveryAgentId, [{ key: "delivery_fee", label: "Delivery fee", amountMinor: i.deliveryFeeMinor, kind: "credit" }]));
  return out;
}

/** Receipts when a sourcing request ends with money returned: a dispute decision (some or none to the Sourcer) or a full refund (sourcerMinor = 0). */
export function buildSourcingRefundReceipts(i: {
  escrowMinor: number; sourcerMinor: number; clientMinor: number; deliveryAgentMinor?: number;
  parties: { clientId: string; sourcerId?: string | null; deliveryAgentId?: string | null };
}): ReceiptDraft[] {
  for (const [name, value] of Object.entries({ escrowMinor: i.escrowMinor, sourcerMinor: i.sourcerMinor, clientMinor: i.clientMinor, deliveryAgentMinor: i.deliveryAgentMinor ?? 0 })) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(name + " must be a non-negative integer in minor units.");
  }
  if (i.sourcerMinor + i.clientMinor + (i.deliveryAgentMinor ?? 0) !== i.escrowMinor) {
    throw new Error("Sourcing refund receipts do not conserve the escrow amount.");
  }
  const client: ReceiptLine[] = [paidIntoEscrow(i.escrowMinor)];
  if (i.clientMinor > 0) client.push({ key: "refund", label: "Returned to you", amountMinor: i.clientMinor, kind: "credit" });
  const out = [draft("client", i.parties.clientId, client)];
  if (i.sourcerMinor > 0 && i.parties.sourcerId) out.push(draft("sourcer", i.parties.sourcerId, [{ key: "decision_share", label: "Your share of the escrow after the decision", amountMinor: i.sourcerMinor, kind: "credit" }]));
  if ((i.deliveryAgentMinor ?? 0) > 0 && i.parties.deliveryAgentId) out.push(draft("delivery_agent", i.parties.deliveryAgentId, [{ key: "delivery_fee", label: "Completed delivery fee", amountMinor: i.deliveryAgentMinor!, kind: "credit" }]));
  return out;
}
