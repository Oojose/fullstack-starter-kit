import type { DispatchWeights } from "@/lib/dispatch";
/** Same numbers as migration 0015's column defaults. */
export const DEFAULT_WEIGHTS: DispatchWeights = {
  availabilityWeight: 10, serviceAreaMatchWeight: 15, categoryMatchWeight: 10, acceptancePerformanceWeight: 20,
  completionPerformanceWeight: 25, reliabilityWeight: 15, ratingWeight: 10, activeWorkloadPenalty: 8, recentFailurePenalty: 20, offerTimeoutMinutes: 10,
};
