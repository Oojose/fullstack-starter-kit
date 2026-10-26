/**
 * Delivery-fee share rules — pure, integer minor units.
 *
 * settlement.ts assumes escrow = dealValue + buyerShareOfFee. The deposit only covers dealValue, so when
 * the buyer owes a share of the delivery fee (buyer_pays / split) it must be paid IN before the goods
 * leave the seller. `pay-delivery-fee-share` records that payment; shipping and settlement both check it.
 * The seller's share needs no payment step — it is withheld from the seller's payout at settlement.
 */
export type FeePayer = "seller_pays" | "buyer_pays" | "split" | "platform_absorbs";

export function feeShares(feeMinor: number, payer: FeePayer): { buyerMinor: number; sellerMinor: number; platformMinor: number } {
  if (!Number.isSafeInteger(feeMinor) || feeMinor < 0) throw new Error("feeMinor must be a non-negative integer in minor units.");
  const buyerMinor = payer === "buyer_pays" ? feeMinor : payer === "split" ? Math.floor(feeMinor / 2) : 0;
  const sellerMinor = payer === "seller_pays" ? feeMinor : payer === "split" ? feeMinor - buyerMinor : 0;
  return { buyerMinor, sellerMinor, platformMinor: payer === "platform_absorbs" ? feeMinor : 0 };
}

export type FeeShareStatus = "not_required" | "unpaid" | "paid";
export function feeShareStatus(opts: { feeMinor: number; payer: FeePayer; paidAt: string | null }): { dueMinor: number; status: FeeShareStatus } {
  const { buyerMinor } = feeShares(opts.feeMinor, opts.payer);
  if (buyerMinor === 0) return { dueMinor: 0, status: "not_required" };
  return { dueMinor: buyerMinor, status: opts.paidAt ? "paid" : "unpaid" };
}

/** Throws a user-safe message when the buyer's share is still outstanding. */
export function assertFeeShareSettled(opts: { feeMinor: number; payer: FeePayer; paidAt: string | null }, action: "ship" | "settle"): void {
  const s = feeShareStatus(opts);
  if (s.status === "unpaid") {
    throw new Error(action === "ship"
      ? "The buyer still owes their share of the delivery fee. The goods can ship once it is paid."
      : "The buyer's share of the delivery fee has not been paid, so this order can't be settled.");
  }
}
