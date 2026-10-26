/** Jury tally rules, mirroring jury_close_panel(): no decision without quorum, a clear leader (no tie) and the threshold among non-abstaining votes. */
export interface Tally { counts: Record<string, number>; abstain: number }
export interface JuryPolicy { quorum: number; thresholdBps: number }
export type JuryResult = { kind: "decided"; optionId: string } | { kind: "inconclusive"; reason: "no_quorum" | "tie" | "below_threshold" | "no_votes" };

export function juryResult(t: Tally, p: JuryPolicy): JuryResult {
  const nonAbstain = Object.values(t.counts).reduce((a, b) => a + b, 0);
  const cast = nonAbstain + t.abstain;
  if (cast < p.quorum) return { kind: "inconclusive", reason: "no_quorum" };
  if (nonAbstain === 0) return { kind: "inconclusive", reason: "no_votes" };
  const sorted = Object.entries(t.counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (sorted.length > 1 && sorted[0][1] === sorted[1][1]) return { kind: "inconclusive", reason: "tie" };
  if (Math.floor((sorted[0][1] * 10000) / nonAbstain) < p.thresholdBps) return { kind: "inconclusive", reason: "below_threshold" };
  return { kind: "decided", optionId: sorted[0][0] };
}

export interface JurorFacts { isParty: boolean; isStaff: boolean; accountAgeDays: number; optedIn: boolean; settledOrders: number; sharesPhoneWithParty: boolean; activeCases: number; verified: boolean }
export interface EligibilityPolicy { minAccountAgeDays: number; minSettledOrders: number; maxActiveCases: number }
/** Reasons a person may not judge a case. Empty means eligible. Reasons are internal: jurors are never told why someone else was skipped. */
export function jurorIneligibility(f: JurorFacts, p: EligibilityPolicy): string[] {
  const r: string[] = [];
  if (f.isParty) r.push("party_to_dispute");
  if (f.isStaff) r.push("staff_member");
  if (!f.optedIn) r.push("not_opted_in");
  if (!f.verified) r.push("not_verified");
  if (f.accountAgeDays < p.minAccountAgeDays) r.push("account_too_new");
  if (f.settledOrders < p.minSettledOrders) r.push("too_little_history");
  if (f.sharesPhoneWithParty) r.push("linked_to_party");
  if (f.activeCases >= p.maxActiveCases) r.push("too_many_active_cases");
  return r;
}
