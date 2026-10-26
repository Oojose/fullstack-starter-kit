import { describe, it, expect } from "vitest";
import { computeDispatchScore, rankCandidates, type CandidateStats, type DispatchWeights } from "../../supabase/functions/_shared/dispatch";

const weights: DispatchWeights = {
  availabilityWeight: 10, serviceAreaMatchWeight: 15, categoryMatchWeight: 10,
  acceptancePerformanceWeight: 20, completionPerformanceWeight: 25, reliabilityWeight: 15,
  ratingWeight: 10, activeWorkloadPenalty: 8, recentFailurePenalty: 20, offerTimeoutMinutes: 10,
};

const baseStats: CandidateStats = {
  isAvailable: true, serviceAreaMatches: true, categoryMatches: true,
  totalOffered: 20, totalAccepted: 18, totalDeclined: 1, totalExpired: 1,
  totalCompleted: 17, totalFailed: 1, rating: 4.8, activeWorkload: 0, lastFailureAt: null,
};

describe("computeDispatchScore", () => {
  it("an unavailable agent scores lower than an otherwise-identical available one", () => {
    const available = computeDispatchScore(baseStats, weights);
    const unavailable = computeDispatchScore({ ...baseStats, isAvailable: false }, weights);
    expect(unavailable).toBeLessThan(available);
  });

  it("not matching the service area or category lowers the score", () => {
    const matched = computeDispatchScore(baseStats, weights);
    const noAreaMatch = computeDispatchScore({ ...baseStats, serviceAreaMatches: false }, weights);
    const noCategoryMatch = computeDispatchScore({ ...baseStats, categoryMatches: false }, weights);
    expect(noAreaMatch).toBeLessThan(matched);
    expect(noCategoryMatch).toBeLessThan(matched);
  });

  it("higher acceptance and completion rates score higher", () => {
    const strong = computeDispatchScore(baseStats, weights);
    const weak = computeDispatchScore({ ...baseStats, totalAccepted: 5, totalCompleted: 4, totalFailed: 10 }, weights);
    expect(weak).toBeLessThan(strong);
  });

  it("a brand-new agent (zero history) scores at the neutral midpoint, not punished or rewarded", () => {
    const newAgent: CandidateStats = { ...baseStats, totalOffered: 0, totalAccepted: 0, totalDeclined: 0, totalExpired: 0, totalCompleted: 0, totalFailed: 0 };
    const veteranGood = computeDispatchScore(baseStats, weights);
    const veteranBad = computeDispatchScore({ ...baseStats, totalAccepted: 2, totalDeclined: 18, totalCompleted: 2, totalFailed: 15 }, weights);
    const newScore = computeDispatchScore(newAgent, weights);
    expect(newScore).toBeLessThan(veteranGood);
    expect(newScore).toBeGreaterThan(veteranBad);
  });

  it("higher active workload lowers the score, but the penalty is capped (not unbounded)", () => {
    const busy = computeDispatchScore({ ...baseStats, activeWorkload: 3 }, weights);
    const slammed = computeDispatchScore({ ...baseStats, activeWorkload: 50 }, weights);
    const idle = computeDispatchScore(baseStats, weights);
    expect(busy).toBeLessThan(idle);
    // 50 in-flight jobs shouldn't score any worse than 5 — the cap is doing its job.
    const cappedEquivalent = computeDispatchScore({ ...baseStats, activeWorkload: 5 }, weights);
    expect(slammed).toBeCloseTo(cappedEquivalent, 3);
  });

  it("a very recent failure penalizes more than one from days ago, and old failures don't penalize at all", () => {
    const recentFailure = computeDispatchScore({ ...baseStats, lastFailureAt: new Date().toISOString() }, weights);
    const oldFailure = computeDispatchScore({ ...baseStats, lastFailureAt: new Date(Date.now() - 1000 * 3600 * 200).toISOString() }, weights);
    const noFailure = computeDispatchScore(baseStats, weights);
    expect(recentFailure).toBeLessThan(oldFailure);
    expect(oldFailure).toBeCloseTo(noFailure, 3); // past the 72h decay window — no lingering penalty
  });
});

describe("rankCandidates", () => {
  it("sorts descending by score and assigns rank 1 to the best candidate", () => {
    const strong = { ...baseStats };
    const weak = { ...baseStats, isAvailable: false, totalAccepted: 2, totalDeclined: 15 };
    const ranked = rankCandidates([weak, strong], weights);
    expect(ranked[0]!.rank).toBe(1);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
  });
});

import { planSelection, afterBuyerDecision, canReassign } from "../../supabase/functions/_shared/deliverySelection";
describe("delivery agent selection modes", () => {
  const eligibleIds = ["a1", "a2"];
  it("auto ignores any pick and just dispatches", () => { expect(planSelection({ mode: "tes_auto", selectedAgentId: "zzz", eligibleIds })).toEqual({ action: "auto" }); });
  it("seller_selects offers ONLY the chosen eligible agent", () => { expect(planSelection({ mode: "seller_selects", selectedAgentId: "a2", eligibleIds })).toEqual({ action: "offer_agent", agentId: "a2" }); });
  it("an ineligible or missing pick is refused (never silently auto-assigned)", () => {
    expect(planSelection({ mode: "seller_selects", selectedAgentId: "nope", eligibleIds }).action).toBe("error");
    expect(planSelection({ mode: "seller_selects", eligibleIds }).action).toBe("error");
    expect(planSelection({ mode: "buyer_seller_agree", eligibleIds }).action).toBe("error");
  });
  it("buyer_seller_agree holds the offer until the buyer agrees", () => {
    expect(planSelection({ mode: "buyer_seller_agree", selectedAgentId: "a1", eligibleIds })).toEqual({ action: "await_buyer_agreement", agentId: "a1" });
    expect(afterBuyerDecision({ buyerAgrees: true, sellerAgreed: true })).toBe("offer");
    expect(afterBuyerDecision({ buyerAgrees: false, sellerAgreed: true })).toBe("back_to_seller");
    expect(afterBuyerDecision({ buyerAgrees: true, sellerAgreed: false })).toBe("back_to_seller");
  });
  it("tes_recommended: accept a suggestion, or with no pick allow automatic assignment", () => {
    expect(planSelection({ mode: "tes_recommended", selectedAgentId: "a1", eligibleIds })).toEqual({ action: "offer_agent", agentId: "a1" });
    expect(planSelection({ mode: "tes_recommended", eligibleIds })).toEqual({ action: "auto" });
  });
  it("reassignment only while funded, with no agent and no live offer", () => {
    expect(canReassign({ status: "FUNDED", hasAgent: false, liveOfferExists: false }).ok).toBe(true);
    expect(canReassign({ status: "FUNDED", hasAgent: true, liveOfferExists: false }).ok).toBe(false);
    expect(canReassign({ status: "FUNDED", hasAgent: false, liveOfferExists: true }).ok).toBe(false);
    expect(canReassign({ status: "IN_FULFILLMENT", hasAgent: false, liveOfferExists: false }).ok).toBe(false);
  });
});
