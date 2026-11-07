import { DEFAULT_SERVICE_CHARGE_PCT } from "./fees.ts";
import { DEFAULT_FEE_RULES, type FeeRule, type VehicleMode } from "./delivery.ts";

/**
 * Reads admin-configured rates (fee_rules, platform_commission_configs — migration 0016)
 * instead of the hardcoded defaults delivery.ts used to embed directly. Falls back to those
 * defaults only if a table is somehow empty for the requested mode — same emergency-fallback
 * philosophy as dispatchEngine.ts's loadActiveWeights.
 */

// deno-lint-ignore no-explicit-any
export async function loadActiveFeeRule(db: any, vehicleType: VehicleMode): Promise<FeeRule> {
  const { data } = await db.from("fee_rules").select("*").eq("vehicle_type", vehicleType).eq("is_active", true).single();
  if (!data) return DEFAULT_FEE_RULES[vehicleType];
  return { baseFee: Number(data.base_fee), perKmRate: Number(data.per_km_rate), crossCityMultiplier: Number(data.cross_city_multiplier) };
}

/** What gets SNAPSHOTTED onto a new order (orders.platform_commission_pct) at creation time —
 *  the platform-wide rate can change later without retroactively altering orders already in
 *  flight, which is the correct behavior for a rate baked into a live contract. */
// deno-lint-ignore no-explicit-any
export async function loadActiveCommissionPct(db: any): Promise<number> {
  const { data } = await db.from("platform_commission_configs").select("commission_pct").eq("is_active", true).single();
  return data ? Number(data.commission_pct) : DEFAULT_SERVICE_CHARGE_PCT;
}
