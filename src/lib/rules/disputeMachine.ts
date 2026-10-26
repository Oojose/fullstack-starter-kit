/** Dispute workflow rules. These mirror dispute_transition_allowed() in the database, which is the authority; the app uses this to show only valid actions. */
export type DisputeStatus = "opened" | "investigating" | "proposal_out" | "accepted" | "executing" | "escalated" | "jury_voting" | "decided" | "appealed" | "resolved" | "withdrawn" | "closed";

const ALLOWED: ReadonlyArray<readonly [DisputeStatus, DisputeStatus]> = [
  ["opened", "investigating"], ["opened", "withdrawn"],
  ["investigating", "proposal_out"], ["investigating", "escalated"], ["investigating", "withdrawn"],
  ["proposal_out", "accepted"], ["proposal_out", "investigating"], ["proposal_out", "escalated"],
  ["accepted", "executing"], ["accepted", "resolved"], ["executing", "resolved"],
  ["escalated", "jury_voting"], ["escalated", "investigating"], ["jury_voting", "decided"], ["jury_voting", "escalated"],
  ["decided", "executing"], ["decided", "appealed"], ["decided", "resolved"], ["decided", "investigating"],
  ["appealed", "jury_voting"], ["appealed", "decided"], ["resolved", "closed"], ["withdrawn", "closed"],
];
export function canTransition(from: DisputeStatus, to: DisputeStatus): boolean { return ALLOWED.some(([a, b]) => a === from && b === to); }
export function nextStatuses(from: DisputeStatus): DisputeStatus[] { return ALLOWED.filter(([a]) => a === from).map(([, b]) => b); }
export const STAGES: { key: string; label: string; statuses: DisputeStatus[] }[] = [
  { key: "open", label: "Opened", statuses: ["opened"] },
  { key: "review", label: "Under review", statuses: ["investigating"] },
  { key: "proposal", label: "Proposal", statuses: ["proposal_out"] },
  { key: "agreed", label: "Agreed", statuses: ["accepted"] },
  { key: "paying", label: "Carrying out", statuses: ["executing"] },
  { key: "escalated", label: "Escalated", statuses: ["escalated", "jury_voting", "decided", "appealed"] },
  { key: "done", label: "Resolved", statuses: ["resolved", "closed", "withdrawn"] },
];
export function stageOf(s: DisputeStatus): string { return STAGES.find((x) => x.statuses.includes(s))?.key ?? "open"; }

export interface ProposalResponse { userId: string; decision: "accept" | "reject"; proposalVersion: number }
/** Silence is never consent. A proposal binds only when EVERY required party explicitly accepted THIS version. */
export function proposalOutcome(requiredParties: string[], version: number, responses: ProposalResponse[]): "accepted" | "rejected" | "waiting" {
  const current = responses.filter((r) => r.proposalVersion === version);
  if (current.some((r) => r.decision === "reject")) return "rejected";
  const accepted = new Set(current.filter((r) => r.decision === "accept").map((r) => r.userId));
  return requiredParties.length > 0 && requiredParties.every((p) => accepted.has(p)) ? "accepted" : "waiting";
}
/** Seller share in basis points -> exact minor-unit split. Rounding goes to the buyer so the total is always conserved. */
export function splitMinor(totalMinor: number, sellerBps: number): { sellerMinor: number; buyerMinor: number } {
  if (!Number.isInteger(totalMinor) || totalMinor < 0) throw new Error("Amount must be a whole number of minor units.");
  if (!Number.isInteger(sellerBps) || sellerBps < 0 || sellerBps > 10000) throw new Error("Share must be between 0 and 10000 basis points.");
  const sellerMinor = Math.floor((totalMinor * sellerBps) / 10000);
  return { sellerMinor, buyerMinor: totalMinor - sellerMinor };
}
