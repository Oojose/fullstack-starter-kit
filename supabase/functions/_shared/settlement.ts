/**
 * Settlement allocation engine — pure, integer-only, no I/O.
 *
 * All amounts are MINOR units (kobo/cents) as safe integers. Floats never touch money: a float
 * "split" that sums to total-0.01 is exactly the bug class this module exists to rule out.
 *
 * CONSERVATION INVARIANT (fuzz-tested): seller + agent + platform(signed) === escrow, always.
 *   escrow   = dealValue + buyerShareOfFee            (what the buyer actually paid in)
 *   agent    = deliveryFee                            (agent is always paid in full)
 *   seller   = dealValue - commission - sellerShare   (fails loudly if negative)
 *   platform = commission + buyerShare + sellerShare - deliveryFee
 * `platform` is negative only when the platform absorbs a fee larger than its commission; that
 * negative is a real subsidy and is recorded as such rather than hidden by clamping at zero.
 * Rounding: every remainder lands on a named party (buyer share = floor(fee/2), seller gets the
 * odd unit) so there is never an unassigned "dust" unit.
 */
export type FeePayer = "seller_pays" | "buyer_pays" | "split" | "platform_absorbs";

export interface SettlementInput {
  dealValueMinor: number;
  deliveryFeeMinor: number;
  feePayer: FeePayer;
  /** Basis points (500 = 5%), snapshotted on the order at creation — never re-read at settle time. */
  commissionBps: number;
}
export interface SettlementResult {
  escrowMinor: number;
  sellerMinor: number;
  agentMinor: number;
  platformMinor: number;
  commissionMinor: number;
  buyerFeeShareMinor: number;
  sellerFeeShareMinor: number;
}

function assertMinor(n: number, name: string) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer in minor units.`);
}

export function toMinor(major: number): number { return Math.round(major * 100); }
export function toMajor(minor: number): number { return minor / 100; }

export function allocateSettlement(i: SettlementInput): SettlementResult {
  assertMinor(i.dealValueMinor, "dealValueMinor");
  assertMinor(i.deliveryFeeMinor, "deliveryFeeMinor");
  assertMinor(i.commissionBps, "commissionBps");
  if (i.commissionBps > 10_000) throw new Error("commissionBps cannot exceed 10000 (100%).");

  // Integer math: value*bps stays well inside 2^53 for any realistic order (checked below).
  const product = i.dealValueMinor * i.commissionBps;
  if (!Number.isSafeInteger(product)) throw new Error("Order value too large to allocate safely.");
  const commissionMinor = Math.round(product / 10_000);

  const fee = i.deliveryFeeMinor;
  const buyerFeeShareMinor = i.feePayer === "buyer_pays" ? fee : i.feePayer === "split" ? Math.floor(fee / 2) : 0;
  const sellerFeeShareMinor = i.feePayer === "seller_pays" ? fee : i.feePayer === "split" ? fee - buyerFeeShareMinor : 0;

  const escrowMinor = i.dealValueMinor + buyerFeeShareMinor;
  const sellerMinor = i.dealValueMinor - commissionMinor - sellerFeeShareMinor;
  if (sellerMinor < 0) throw new Error("Commission plus delivery fee exceed the deal value — refusing to settle a negative seller payout.");
  const agentMinor = fee;
  const platformMinor = commissionMinor + buyerFeeShareMinor + sellerFeeShareMinor - fee;

  if (sellerMinor + agentMinor + platformMinor !== escrowMinor) throw new Error("Settlement conservation check failed.");
  return { escrowMinor, sellerMinor, agentMinor, platformMinor, commissionMinor, buyerFeeShareMinor, sellerFeeShareMinor };
}

/**
 * Dispute resolution allocation. POLICY (documented, deliberately simple):
 *  1. The agent's delivery fee comes off the top, capped at escrow — the agent did their job
 *     regardless of what the buyer and seller disagree about.
 *  2. The remaining pool is split by `sellerBps` (10000 = full release, 0 = full refund to buyer).
 *  3. Platform commission applies only to the seller's portion (no commission on money returned).
 * Conservation: buyer + seller + agent + platform === escrow (fuzz-tested). Remainder unit goes to the buyer.
 */
export interface DisputeInput { escrowMinor: number; deliveryFeeMinor: number; sellerBps: number; commissionBps: number }
export interface DisputeResult { buyerMinor: number; sellerMinor: number; agentMinor: number; platformMinor: number }

export function allocateDisputeResolution(i: DisputeInput): DisputeResult {
  assertMinor(i.escrowMinor, "escrowMinor"); assertMinor(i.deliveryFeeMinor, "deliveryFeeMinor");
  assertMinor(i.sellerBps, "sellerBps"); assertMinor(i.commissionBps, "commissionBps");
  if (i.sellerBps > 10_000 || i.commissionBps > 10_000) throw new Error("Basis points cannot exceed 10000.");
  const agentMinor = Math.min(i.deliveryFeeMinor, i.escrowMinor);
  const pool = i.escrowMinor - agentMinor;
  const sellerGross = Math.floor((pool * i.sellerBps) / 10_000);
  const platformMinor = Math.round((sellerGross * i.commissionBps) / 10_000);
  const sellerMinor = sellerGross - platformMinor;
  const buyerMinor = pool - sellerGross;
  if (buyerMinor + sellerMinor + agentMinor + platformMinor !== i.escrowMinor) throw new Error("Dispute allocation conservation check failed.");
  return { buyerMinor, sellerMinor, agentMinor, platformMinor };
}
