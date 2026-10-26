/**
 * Distance/ETA and delivery-fee calculation — the authoritative, server-side version. A
 * near-identical copy lives in src/lib/delivery/calc.ts for instant client-side previews
 * (e.g. showing an estimated fee while a seller sets up delivery options, before hitting the
 * server) — same duplication pattern as orderStateMachine.ts/order-state-machine.ts, and for
 * the same reason: this file runs in Deno and can't be imported into the Vite bundle, so the
 * two are kept in sync by hand. If they ever disagree, THIS file wins, because only this one
 * actually gets written to the database.
 */

export type VehicleMode = "bicycle" | "bike" | "car" | "van" | "truck";
export type FeePayer = "seller_pays" | "buyer_pays" | "split" | "platform_absorbs";

const EARTH_RADIUS_KM = 6371;

/** Haversine great-circle distance. Straight-line, not road distance — a real routing API
 *  (Google/Mapbox Directions) would give actual drive distance; flagged in docs/JOURNEYS.md
 *  as a deliberately out-of-scope integration for this pass. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Average speed assumptions per mode, for the straight-line distance above. Deliberately
 *  conservative (accounts for real road routes being longer/slower than straight-line). */
const AVG_SPEED_KMH: Record<VehicleMode, number> = { bicycle: 15, bike: 35, car: 30, van: 28, truck: 25 };

export const SAME_CITY_THRESHOLD_KM = 25;
export const PRECISE_ETA_THRESHOLD_KM = 80;

export interface DeliveryEstimate {
  distanceKm: number;
  bucket: "same_city" | "cross_city_precise" | "cross_city_long";
  estimatedMinutes: number | null; // null once past PRECISE_ETA_THRESHOLD_KM — see docs/JOURNEYS.md Stage 5
  rangeHoursMin: number | null;
  rangeHoursMax: number | null;
}

/** §Stage 5: tight minute estimate inside a city, an hours figure just outside it, and past a
 *  threshold, an honest range instead of false precision — the agent negotiates the real
 *  window with buyer/seller at that point (recorded in the order's conversation). */
export function estimateDelivery(distanceKm: number, mode: VehicleMode): DeliveryEstimate {
  const speed = AVG_SPEED_KMH[mode];
  const hours = distanceKm / speed;

  if (distanceKm <= SAME_CITY_THRESHOLD_KM) {
    return { distanceKm, bucket: "same_city", estimatedMinutes: Math.round(hours * 60), rangeHoursMin: null, rangeHoursMax: null };
  }
  if (distanceKm <= PRECISE_ETA_THRESHOLD_KM) {
    return { distanceKm, bucket: "cross_city_precise", estimatedMinutes: Math.round(hours * 60), rangeHoursMin: null, rangeHoursMax: null };
  }
  // Long-haul: give a ±20% range rather than a fake-precise number, and expect negotiation.
  return { distanceKm, bucket: "cross_city_long", estimatedMinutes: null, rangeHoursMin: Math.round(hours * 0.8), rangeHoursMax: Math.round(hours * 1.2) };
}

export interface FeeRule { baseFee: number; perKmRate: number; crossCityMultiplier: number }

/**
 * Documented fallback ONLY — not the authoritative rates. The authoritative values live in the
 * `fee_rules` table (admin-configurable, versioned; see migration 0016 and
 * loadActiveFeeRule/adminFeeRulesRepository) so pricing can change without a code deploy. This
 * constant exists for: (a) demo mode, which has no database to read from, (b) seeding the
 * table's first row, (c) an emergency fallback if the table is ever empty — the same pattern
 * as dispatch.ts's weight fallback.
 */
export const DEFAULT_FEE_RULES: Record<VehicleMode, FeeRule> = {
  bicycle: { baseFee: 300, perKmRate: 40, crossCityMultiplier: 1.3 },
  bike: { baseFee: 500, perKmRate: 60, crossCityMultiplier: 1.3 },
  car: { baseFee: 1000, perKmRate: 120, crossCityMultiplier: 1.3 },
  van: { baseFee: 2500, perKmRate: 200, crossCityMultiplier: 1.3 },
  truck: { baseFee: 5000, perKmRate: 350, crossCityMultiplier: 1.3 },
};

export interface FeeBreakdown {
  deliveryFee: number;
  buyerPays: number;
  sellerDeducted: number;
  platformCommission: number;
  agentPayout: number;
}

/** Pure — takes the rule as a parameter rather than looking it up, so it stays trivially
 *  testable and has no database dependency. Split between buyer/seller is a per-order choice
 *  (fee_payer); platform commission is a separate cut of the ORDER VALUE, not the fee. */
export function computeDeliveryFee(opts: {
  distanceKm: number; rule: FeeRule; payer: FeePayer; orderValue: number; commissionPct: number;
}): FeeBreakdown {
  const crossCity = opts.distanceKm > SAME_CITY_THRESHOLD_KM;
  const raw = opts.rule.baseFee + opts.rule.perKmRate * opts.distanceKm;
  const deliveryFee = Math.round(crossCity ? raw * opts.rule.crossCityMultiplier : raw);

  const buyerPays = opts.payer === "buyer_pays" ? deliveryFee : opts.payer === "split" ? Math.round(deliveryFee / 2) : 0;
  const sellerDeducted = opts.payer === "seller_pays" ? deliveryFee : opts.payer === "split" ? deliveryFee - buyerPays : 0;
  const platformCommission = Math.round(opts.orderValue * (opts.commissionPct / 100));
  // Platform absorbing the fee means it comes out of commission revenue, not out of thin air.
  const agentPayout = opts.payer === "platform_absorbs" ? Math.max(0, deliveryFee - platformCommission) : deliveryFee;

  return { deliveryFee, buyerPays, sellerDeducted, platformCommission, agentPayout };
}
