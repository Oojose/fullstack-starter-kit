/**
 * Ranked dispatch scoring — spec §23's exact formula shape, with configurable weights (never
 * hardcoded percentages in application logic; weights come from dispatch_weight_configs).
 * Pure function: given a candidate's stats + the active weight config, returns a score.
 * Candidates are then sorted descending and offered SEQUENTIALLY (see confirm-deposit and
 * expire-and-advance-delivery-offer) — not blasted to everyone at once, which is what makes
 * this "ranked" rather than "first-match-wins."
 */

export interface DispatchWeights {
  availabilityWeight: number; serviceAreaMatchWeight: number; categoryMatchWeight: number;
  acceptancePerformanceWeight: number; completionPerformanceWeight: number; reliabilityWeight: number;
  ratingWeight: number; activeWorkloadPenalty: number; recentFailurePenalty: number; offerTimeoutMinutes: number;
}

export interface CandidateStats {
  isAvailable: boolean; serviceAreaMatches: boolean; categoryMatches: boolean;
  totalOffered: number; totalAccepted: number; totalDeclined: number; totalExpired: number;
  totalCompleted: number; totalFailed: number; rating: number; // 0-5
  activeWorkload: number; // current in-flight jobs
  lastFailureAt: string | null;
}

/** Wilson-ish simple ratio with a neutral prior so a brand-new agent (0 offers) isn't scored
 *  as either perfect or terrible — scored at the midpoint until they have a track record. */
function rateOrNeutral(numerator: number, denominator: number): number {
  return denominator === 0 ? 0.5 : numerator / denominator;
}

export function computeDispatchScore(stats: CandidateStats, weights: DispatchWeights, now: Date = new Date()): number {
  const acceptanceRate = rateOrNeutral(stats.totalAccepted, stats.totalOffered);
  const completionRate = rateOrNeutral(stats.totalCompleted, stats.totalCompleted + stats.totalFailed);
  // Reliability folds in BOTH decline rate and expiry rate — an agent who lets offers time out
  // is penalized the same as one who actively declines, since both cost dispatch time.
  const reliability = 1 - rateOrNeutral(stats.totalDeclined + stats.totalExpired, stats.totalOffered);

  const recentFailureHours = stats.lastFailureAt ? (now.getTime() - new Date(stats.lastFailureAt).getTime()) / 3_600_000 : Infinity;
  // Penalty decays linearly over 72 hours, then drops to zero — a failure from a month ago
  // shouldn't permanently suppress someone's dispatch priority (§23: "not permanently punitive").
  const recentFailureFactor = recentFailureHours < 72 ? 1 - recentFailureHours / 72 : 0;

  let score = 0;
  score += (stats.isAvailable ? 1 : 0) * weights.availabilityWeight;
  score += (stats.serviceAreaMatches ? 1 : 0) * weights.serviceAreaMatchWeight;
  score += (stats.categoryMatches ? 1 : 0) * weights.categoryMatchWeight;
  score += acceptanceRate * weights.acceptancePerformanceWeight;
  score += completionRate * weights.completionPerformanceWeight;
  score += reliability * weights.reliabilityWeight;
  score += (stats.rating / 5) * weights.ratingWeight;
  score -= Math.min(stats.activeWorkload, 5) * weights.activeWorkloadPenalty; // capped so one very busy agent isn't scored as infinitely bad
  score -= recentFailureFactor * weights.recentFailurePenalty;

  return Math.round(score * 1000) / 1000;
}

export function rankCandidates<T extends CandidateStats>(candidates: T[], weights: DispatchWeights, now?: Date): (T & { score: number; rank: number })[] {
  return candidates
    .map((c) => ({ ...c, score: computeDispatchScore(c, weights, now) }))
    .sort((a, b) => b.score - a.score)
    .map((c, i) => ({ ...c, rank: i + 1 }));
}
