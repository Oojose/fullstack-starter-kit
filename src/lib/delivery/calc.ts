/**
 * Client-side mirror of supabase/functions/_shared/delivery.ts, for instant previews (e.g.
 * showing an estimated fee while a seller sets delivery options, before the server round-trip).
 * The server copy is authoritative — this one is never used to decide what gets charged, only
 * to show a number while typing. Keep the two in sync by hand; if they drift, the server wins.
 */

export type VehicleMode = "bicycle" | "bike" | "car" | "van" | "truck";
export type FeePayer = "seller_pays" | "buyer_pays" | "split" | "platform_absorbs";

const EARTH_RADIUS_KM = 6371;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const AVG_SPEED_KMH: Record<VehicleMode, number> = { bicycle: 15, bike: 35, car: 30, van: 28, truck: 25 };
export const SAME_CITY_THRESHOLD_KM = 25;
export const PRECISE_ETA_THRESHOLD_KM = 80;

export interface DeliveryEstimate {
  distanceKm: number;
  bucket: "same_city" | "cross_city_precise" | "cross_city_long";
  estimatedMinutes: number | null;
  rangeHoursMin: number | null;
  rangeHoursMax: number | null;
}

export function estimateDelivery(distanceKm: number, mode: VehicleMode): DeliveryEstimate {
  const speed = AVG_SPEED_KMH[mode];
  const hours = distanceKm / speed;
  if (distanceKm <= SAME_CITY_THRESHOLD_KM) {
    return { distanceKm, bucket: "same_city", estimatedMinutes: Math.round(hours * 60), rangeHoursMin: null, rangeHoursMax: null };
  }
  if (distanceKm <= PRECISE_ETA_THRESHOLD_KM) {
    return { distanceKm, bucket: "cross_city_precise", estimatedMinutes: Math.round(hours * 60), rangeHoursMin: null, rangeHoursMax: null };
  }
  return { distanceKm, bucket: "cross_city_long", estimatedMinutes: null, rangeHoursMin: Math.round(hours * 0.8), rangeHoursMax: Math.round(hours * 1.2) };
}

export interface FeeRule { baseFee: number; perKmRate: number; crossCityMultiplier: number }

/** Fallback defaults only — production previews should fetch the real active rule via
 *  adminFeeRulesRepository/feeRulesRepository where possible; this is what demo mode uses
 *  (no database to read from) and what renders before a real rule has loaded. */
export const DEFAULT_FEE_RULES: Record<VehicleMode, FeeRule> = {
  bicycle: { baseFee: 300, perKmRate: 40, crossCityMultiplier: 1.3 },
  bike: { baseFee: 500, perKmRate: 60, crossCityMultiplier: 1.3 },
  car: { baseFee: 1000, perKmRate: 120, crossCityMultiplier: 1.3 },
  van: { baseFee: 2500, perKmRate: 200, crossCityMultiplier: 1.3 },
  truck: { baseFee: 5000, perKmRate: 350, crossCityMultiplier: 1.3 },
};

export interface FeeBreakdown {
  deliveryFee: number; buyerPays: number; sellerDeducted: number; platformCommission: number; agentPayout: number;
}

export function computeDeliveryFee(opts: { distanceKm: number; rule: FeeRule; payer: FeePayer; orderValue: number; commissionPct: number }): FeeBreakdown {
  const crossCity = opts.distanceKm > SAME_CITY_THRESHOLD_KM;
  const raw = opts.rule.baseFee + opts.rule.perKmRate * opts.distanceKm;
  const deliveryFee = Math.round(crossCity ? raw * opts.rule.crossCityMultiplier : raw);
  const buyerPays = opts.payer === "buyer_pays" ? deliveryFee : opts.payer === "split" ? Math.round(deliveryFee / 2) : 0;
  const sellerDeducted = opts.payer === "seller_pays" ? deliveryFee : opts.payer === "split" ? deliveryFee - buyerPays : 0;
  const platformCommission = Math.round(opts.orderValue * (opts.commissionPct / 100));
  const agentPayout = opts.payer === "platform_absorbs" ? Math.max(0, deliveryFee - platformCommission) : deliveryFee;
  return { deliveryFee, buyerPays, sellerDeducted, platformCommission, agentPayout };
}
