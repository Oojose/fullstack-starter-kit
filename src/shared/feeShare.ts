/**
 * Delivery-fee share rules — pure, integer minor units.
 *
 * Every non-zero buyer or seller share is funded through a separate EscrowPay delivery transaction
 * before shipment. Split fees create one transaction per payer; the transporter is the beneficiary.
 * Platform-absorbed delivery is fail-closed until a platform-funded transaction is configured.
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
  const shares = feeShares(opts.feeMinor, opts.payer);
  const dueMinor = shares.buyerMinor + shares.sellerMinor + shares.platformMinor;
  if (dueMinor === 0) return { dueMinor: 0, status: "not_required" };
  return { dueMinor, status: opts.paidAt ? "paid" : "unpaid" };
}

/** Throws a user-safe message until every required delivery-fee share is provider-funded. */
export function assertFeeShareSettled(opts: { feeMinor: number; payer: FeePayer; paidAt: string | null }, action: "ship" | "settle"): void {
  const s = feeShareStatus(opts);
  if (s.status === "unpaid") {
    throw new Error(action === "ship"
      ? "The delivery-fee shares are not fully funded. The goods can ship once every required share is confirmed."
      : "The delivery-fee shares are not fully funded, so this order can't be settled.");
  }
}
