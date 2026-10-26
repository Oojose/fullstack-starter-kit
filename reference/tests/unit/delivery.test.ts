import { describe, it, expect } from "vitest";
import { haversineKm, estimateDelivery, computeDeliveryFee, DEFAULT_FEE_RULES, SAME_CITY_THRESHOLD_KM, PRECISE_ETA_THRESHOLD_KM } from "../../supabase/functions/_shared/delivery";

/** Tests the actual server-side module (not a reimplementation) — same pattern as
 *  orderStateMachine.test.ts, so a pass here is a real guarantee about what gets charged. */
describe("haversineKm", () => {
  it("returns ~0 for the same point", () => {
    expect(haversineKm(6.5244, 3.3792, 6.5244, 3.3792)).toBeCloseTo(0, 3);
  });
  it("Lagos to Abuja is roughly 480-530km in a straight line", () => {
    const km = haversineKm(6.5244, 3.3792, 9.0765, 7.3986); // Lagos -> Abuja
    expect(km).toBeGreaterThan(480);
    expect(km).toBeLessThan(540);
  });
});

describe("estimateDelivery", () => {
  it("buckets short distances as same_city with a minutes estimate", () => {
    const est = estimateDelivery(5, "bike");
    expect(est.bucket).toBe("same_city");
    expect(est.estimatedMinutes).not.toBeNull();
    expect(est.rangeHoursMin).toBeNull();
  });

  it("buckets distances just past the same-city threshold as cross_city_precise", () => {
    const est = estimateDelivery(SAME_CITY_THRESHOLD_KM + 1, "car");
    expect(est.bucket).toBe("cross_city_precise");
    expect(est.estimatedMinutes).not.toBeNull();
  });

  it("gives an honest range, not false precision, past the long-haul threshold", () => {
    const est = estimateDelivery(PRECISE_ETA_THRESHOLD_KM + 50, "van");
    expect(est.bucket).toBe("cross_city_long");
    expect(est.estimatedMinutes).toBeNull();
    expect(est.rangeHoursMin).not.toBeNull();
    expect(est.rangeHoursMax).toBeGreaterThan(est.rangeHoursMin!);
  });

  it("a faster mode gives a shorter estimate over the same distance", () => {
    const bike = estimateDelivery(10, "bike");
    const bicycle = estimateDelivery(10, "bicycle");
    expect(bike.estimatedMinutes!).toBeLessThan(bicycle.estimatedMinutes!);
  });
});

describe("computeDeliveryFee", () => {
  const base = { distanceKm: 10, rule: DEFAULT_FEE_RULES.bike, orderValue: 100000, commissionPct: 5 };

  it("seller_pays: buyer pays nothing extra, fee comes off the seller", () => {
    const fee = computeDeliveryFee({ ...base, payer: "seller_pays" });
    expect(fee.buyerPays).toBe(0);
    expect(fee.sellerDeducted).toBe(fee.deliveryFee);
  });

  it("buyer_pays: seller loses nothing, buyer covers the full fee", () => {
    const fee = computeDeliveryFee({ ...base, payer: "buyer_pays" });
    expect(fee.sellerDeducted).toBe(0);
    expect(fee.buyerPays).toBe(fee.deliveryFee);
  });

  it("split: buyer and seller shares add back up to the full fee", () => {
    const fee = computeDeliveryFee({ ...base, payer: "split" });
    expect(fee.buyerPays + fee.sellerDeducted).toBe(fee.deliveryFee);
  });

  it("platform_absorbs: neither buyer nor seller is charged the delivery fee", () => {
    const fee = computeDeliveryFee({ ...base, payer: "platform_absorbs" });
    expect(fee.buyerPays).toBe(0);
    expect(fee.sellerDeducted).toBe(0);
  });

  it("platform commission is a cut of order value, independent of the delivery fee itself", () => {
    const fee = computeDeliveryFee({ ...base, payer: "seller_pays" });
    expect(fee.platformCommission).toBe(Math.round(base.orderValue * 0.05));
  });

  it("a longer distance costs more for the same mode", () => {
    const near = computeDeliveryFee({ ...base, distanceKm: 5, payer: "seller_pays" });
    const far = computeDeliveryFee({ ...base, distanceKm: 100, payer: "seller_pays" });
    expect(far.deliveryFee).toBeGreaterThan(near.deliveryFee);
  });

  it("a heavier vehicle mode costs more over the same distance", () => {
    const bike = computeDeliveryFee({ ...base, rule: DEFAULT_FEE_RULES.bike, payer: "seller_pays" });
    const truck = computeDeliveryFee({ ...base, rule: DEFAULT_FEE_RULES.truck, payer: "seller_pays" });
    expect(truck.deliveryFee).toBeGreaterThan(bike.deliveryFee);
  });

  it("a custom admin-set rule is honored exactly — this is what makes pricing configurable", () => {
    const customRule = { baseFee: 10_000, perKmRate: 1, crossCityMultiplier: 1 };
    const fee = computeDeliveryFee({ distanceKm: 1, rule: customRule, payer: "seller_pays", orderValue: 0, commissionPct: 0 });
    expect(fee.deliveryFee).toBe(10_001);
  });
});
