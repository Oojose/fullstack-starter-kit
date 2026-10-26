/**
 * Multi-party allocation (spec §9, §11, §30). Pure, integer minor units, conservation-checked.
 * Builds on allocateSettlement (seller / delivery agent / platform) and adds the DEAL agent's commission and the
 * sourcing contract. A person who is both deal agent and delivery agent gets two separate lines (spec §8).
 */
import { allocateSettlement, type FeePayer } from "./settlement.ts";

export type PayeeRole = "seller" | "delivery_agent" | "deal_agent" | "sourcer" | "platform";
export interface AllocationLine { role: PayeeRole; amountMinor: number; entryType: string }
export interface ContractAllocation { escrowMinor: number; lines: AllocationLine[] }

export interface ContractInput {
  dealValueMinor: number; deliveryFeeMinor: number; feePayer: FeePayer;
  platformBps: number; dealAgentBps?: number; hasDealAgent?: boolean; hasDeliveryAgent?: boolean;
}

/** Deal-agent commission is paid by the SELLER (carved from the seller's payout) — documented policy. */
export function allocateContract(i: ContractInput): ContractAllocation {
  const base = allocateSettlement({ dealValueMinor: i.dealValueMinor, deliveryFeeMinor: i.deliveryFeeMinor, feePayer: i.feePayer, commissionBps: i.platformBps });
  const dealAgentBps = i.hasDealAgent ? (i.dealAgentBps ?? 0) : 0;
  if (!Number.isSafeInteger(dealAgentBps) || dealAgentBps < 0 || dealAgentBps > 10_000) throw new Error("dealAgentBps must be 0..10000.");
  const dealAgentMinor = Math.round((i.dealValueMinor * dealAgentBps) / 10_000);
  if (dealAgentMinor > base.sellerMinor) throw new Error("Deal-agent commission would exceed the seller's payout — refusing to settle.");
  // With no delivery agent, the delivery fee stays with the platform (nobody to pay it to).
  const deliveryAgentMinor = i.hasDeliveryAgent === false ? 0 : base.agentMinor;
  const platformMinor = base.platformMinor + (base.agentMinor - deliveryAgentMinor);
  const lines: AllocationLine[] = [
    { role: "seller", amountMinor: base.sellerMinor - dealAgentMinor, entryType: "seller_payout" },
    ...(dealAgentMinor > 0 ? [{ role: "deal_agent" as const, amountMinor: dealAgentMinor, entryType: "deal_agent_commission" }] : []),
    ...(deliveryAgentMinor > 0 ? [{ role: "delivery_agent" as const, amountMinor: deliveryAgentMinor, entryType: "delivery_agent_fee" }] : []),
    { role: "platform", amountMinor: platformMinor, entryType: "platform_fee" },
  ];
  const sum = lines.reduce((a, l) => a + l.amountMinor, 0);
  if (sum !== base.escrowMinor) throw new Error("Contract allocation conservation check failed.");
  return { escrowMinor: base.escrowMinor, lines };
}

/**
 * Sourcing contract (spec §27-§31): the client's contract is with the SOURCER. The client pays
 * goods + sourcer fee + delivery + platform fee + charges. The sourcer receives goods cost + sourcer fee and is
 * responsible for paying the real market seller (TES does NOT pay the external seller and never says it did).
 */
export interface SourcingInput { goodsCostMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; platformFeeMinor: number; chargesMinor?: number }
export interface SourcingAllocation { clientTotalMinor: number; lines: AllocationLine[]; sourcerOwesExternalSellerMinor: number }
export function allocateSourcing(i: SourcingInput): SourcingAllocation {
  for (const [k, v] of Object.entries(i)) if (v != null && (!Number.isSafeInteger(v) || v < 0)) throw new Error(`${k} must be a non-negative integer in minor units.`);
  const charges = i.chargesMinor ?? 0;
  const clientTotalMinor = i.goodsCostMinor + i.sourcerFeeMinor + i.deliveryFeeMinor + i.platformFeeMinor + charges;
  const lines: AllocationLine[] = [
    { role: "sourcer", amountMinor: i.goodsCostMinor + i.sourcerFeeMinor, entryType: "sourcer_service_fee" },
    ...(i.deliveryFeeMinor > 0 ? [{ role: "delivery_agent" as const, amountMinor: i.deliveryFeeMinor, entryType: "delivery_agent_fee" }] : []),
    { role: "platform", amountMinor: i.platformFeeMinor + charges, entryType: "platform_fee" },
  ];
  if (lines.reduce((a, l) => a + l.amountMinor, 0) !== clientTotalMinor) throw new Error("Sourcing allocation conservation check failed.");
  return { clientTotalMinor, lines, sourcerOwesExternalSellerMinor: i.goodsCostMinor };
}
