/**
 * Dispute evidence workflow (spec §39). Pure — shared by the Edge Function, the demo store and the screens.
 * While an order is DISPUTED, the buyer, seller and delivery agent can each add a statement and evidence; an admin can ask a
 * named party for more. Nothing here moves money — that stays with the admin's resolution.
 */
import type { EvidenceItem } from "./collaboration.ts";

export type DisputeRole = "buyer" | "seller" | "agent" | "client" | "sourcer" | "admin";
export type DisputeEntryKind = "statement" | "info_request";
export interface DisputeEntry {
  id: string; orderId: string; sourcingRequestId?: string | null; authorId: string; authorName: string; authorRole: DisputeRole;
  kind: DisputeEntryKind; body: string; evidence: EvidenceItem[]; askedOf: DisputeRole | null; createdAt: string;
}
export const DISPUTE_BODY_MAX = 2000;
export const DISPUTE_EVIDENCE_MAX = 8;

export function disputeEntryProblem(i: { status: string; role: DisputeRole; kind: DisputeEntryKind; body: string; evidence: EvidenceItem[]; askedOf?: DisputeRole | null }, hasThirdParty: boolean): string | null {
  if (i.status !== "DISPUTED") return "Evidence can only be added while a dispute is open.";
  const body = i.body?.trim() ?? "";
  if (body.length > DISPUTE_BODY_MAX) return `Keep it under ${DISPUTE_BODY_MAX} characters.`;
  if (i.evidence.length > DISPUTE_EVIDENCE_MAX) return `Attach at most ${DISPUTE_EVIDENCE_MAX} files.`;
  if (i.kind === "info_request") {
    if (i.role !== "admin") return "Only TES operations can ask for more information.";
    if (!i.askedOf || i.askedOf === "admin") return "Choose who should answer.";
    if (i.askedOf === "agent" && !hasThirdParty) return "That person isn't part of this dispute.";
    if (body.length < 10) return "Say what you need, so they know what to send.";
    return null;
  }
  if (!body && i.evidence.length === 0) return "Write what happened, or attach evidence.";
  if (body && body.length < 10) return "Add a little more detail, so the reviewer can follow it.";
  return null;
}
/** Which parties still owe an answer to an admin's request (their latest request has no later entry from them). */
export function awaitingResponse(entries: DisputeEntry[]): DisputeRole[] {
  const out = new Set<DisputeRole>();
  const sorted = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  sorted.forEach((e, i) => {
    if (e.kind !== "info_request" || !e.askedOf) return;
    if (!sorted.slice(i + 1).some((x) => x.kind === "statement" && x.authorRole === e.askedOf)) out.add(e.askedOf);
  });
  return [...out];
}
