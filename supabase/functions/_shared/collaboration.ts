/**
 * Sourcing collaboration rules (spec §24, §25, §28–§32, §36, §47). Pure — shared by Edge Functions, demo store and screens.
 *  - Verification session: the Sourcer shows the client the exact goods BEFORE a price is agreed; the client decides what happens next.
 *  - Evidence: what files are acceptable, and what proof of payment a purchase needs.
 *  - Messages: who may talk, until when, how often.
 */
export type EvidenceKind = "photo" | "video" | "document" | "receipt" | "bank_transfer_proof" | "pos_receipt" | "cash_receipt" | "invoice" | "other";
export interface EvidenceItem { kind: EvidenceKind; caption: string; fileName: string | null; storagePath: string | null; mime: string | null; sizeBytes: number | null }

const MB = 1024 * 1024;
const LIMITS: { test: RegExp; max: number; label: string }[] = [
  { test: /^image\/(jpeg|png|webp|heic|heif)$/, max: 10 * MB, label: "photo" },
  { test: /^video\/(mp4|quicktime|webm)$/, max: 50 * MB, label: "video" },
  { test: /^application\/pdf$/, max: 10 * MB, label: "PDF" },
];
/** Returns a human-readable problem, or null if the file may be attached. Never trusts the file name alone. */
export function evidenceFileProblem(f: { name: string; mime: string; sizeBytes: number }): string | null {
  if (!f.name?.trim()) return "The file needs a name.";
  if (/\.(exe|bat|cmd|sh|js|msi|apk|scr|jar|php|html?)$/i.test(f.name)) return "That kind of file can't be attached. Use a photo, video or PDF.";
  const rule = LIMITS.find((l) => l.test.test(f.mime));
  if (!rule) return "Attach a photo (JPG, PNG, WebP), a video (MP4, MOV) or a PDF.";
  if (!(f.sizeBytes > 0)) return "That file is empty.";
  if (f.sizeBytes > rule.max) return `That ${rule.label} is larger than ${rule.max / MB} MB. Compress it or send a shorter clip.`;
  return null;
}
export const kindForMime = (mime: string): EvidenceKind => (mime.startsWith("image/") ? "photo" : mime.startsWith("video/") ? "video" : "document");

// ------------------------------------------------------------------ verification session
export type VerificationOutcome = "verified_by_sourcer" | "rejected_by_sourcer" | "more_evidence_requested";
export type ClientAck = "approved" | "rejected" | "more_evidence" | "negotiate" | "change_spec";
export const OUTCOME_LABEL: Record<VerificationOutcome, string> = { verified_by_sourcer: "The goods match what you asked for", rejected_by_sourcer: "I can't find goods that match", more_evidence_requested: "I need more from you (details or a photo)" };
export const ACK_LABEL: Record<ClientAck, string> = { approved: "Looks right — go ahead", rejected: "This isn't what I want", more_evidence: "Show me more", negotiate: "Let's talk price", change_spec: "Change what I'm asking for" };

/** Can a verification be started / submitted in this request status? Verification is only possible BEFORE funding. */
export function verificationStartProblem(status: string): string | null {
  return ["SOURCER_ACCEPTED", "NEGOTIATING"].includes(status) ? null : status === "VERIFYING" ? "A verification is already under way." : `A verification can't be started while the request is ${status}.`;
}
export function verificationSubmitProblem(i: { status: string; targetItem: string; evidence: EvidenceItem[]; notes: string; outcome: VerificationOutcome }): string | null {
  if (!["SOURCER_ACCEPTED", "VERIFYING", "NEGOTIATING"].includes(i.status)) return `A verification can't be submitted while the request is ${i.status}.`;
  if (!i.targetItem?.trim()) return "Say which item you checked.";
  if (i.outcome === "verified_by_sourcer" && i.evidence.length === 0) return "Add at least one photo, video or document so the client can see what you found.";
  if (i.outcome !== "verified_by_sourcer" && !i.notes?.trim()) return "Explain what's wrong or what you need, so the client knows what to do next.";
  if (i.evidence.length > 12) return "Attach at most 12 files to one verification.";
  return null;
}
/** What a client's answer does to the request. `sourcerMayQuote` = the Sourcer can now propose a price for these goods. */
export function ackEffect(ack: ClientAck): { next: "VERIFYING" | "NEGOTIATING"; sourcerMayQuote: boolean; needsNote: boolean } {
  switch (ack) {
    case "approved": return { next: "VERIFYING", sourcerMayQuote: true, needsNote: false };
    case "negotiate": return { next: "NEGOTIATING", sourcerMayQuote: true, needsNote: false };
    case "more_evidence": return { next: "VERIFYING", sourcerMayQuote: false, needsNote: true };
    case "rejected": return { next: "VERIFYING", sourcerMayQuote: false, needsNote: true };
    case "change_spec": return { next: "NEGOTIATING", sourcerMayQuote: false, needsNote: true };
  }
}
export function ackProblem(ack: ClientAck, note: string | null | undefined, outcome: VerificationOutcome, alreadyAnswered: boolean): string | null {
  if (alreadyAnswered) return "You've already answered this verification.";
  if (ackEffect(ack).needsNote && !note?.trim()) return "Tell your Sourcer what to change or what you need to see.";
  if (outcome === "more_evidence_requested" && ack === "approved") return "Your Sourcer asked for more from you — answer that rather than approving.";
  return null;
}

// ------------------------------------------------------------------ proof of payment to the market seller (§30–§32)
const PROOF_KINDS: Record<string, EvidenceKind[]> = { bank_transfer: ["bank_transfer_proof", "receipt", "invoice"], pos: ["pos_receipt", "receipt"], cash: ["cash_receipt", "receipt", "invoice", "photo"], other: ["receipt", "invoice", "document", "photo", "other"] };
/** What proof does a purchase need? Electronic payments always need a file; cash needs a receipt, a receipt number or a written note. */
export function purchaseEvidenceProblem(method: string, evidence: EvidenceItem[], receiptNumber: string | null | undefined, notes: string | null | undefined): string | null {
  const ok = evidence.filter((e) => (PROOF_KINDS[method] ?? []).includes(e.kind));
  if (method === "bank_transfer") return ok.length ? null : "Attach the transfer confirmation (screenshot or PDF) so the client can see it was paid.";
  if (method === "pos") return ok.length ? null : "Attach a photo of the POS receipt.";
  if (method === "cash") return ok.length || receiptNumber?.trim() || (notes?.trim().length ?? 0) >= 10 ? null : "Cash purchases need a receipt photo, a receipt number, or a note saying why there isn't one.";
  return ok.length || (notes?.trim().length ?? 0) >= 10 ? null : "Attach proof of purchase, or explain in a note how you paid.";
}

// ------------------------------------------------------------------ messages
export const MESSAGE_MAX = 2000;
export const MESSAGE_CLOSED_STATUSES = ["CLOSED", "REJECTED", "CANCELLED", "EXPIRED", "REFUNDED"];
export function messageProblem(body: string, status: string): string | null {
  if (!body?.trim()) return "Write a message first.";
  if (body.length > MESSAGE_MAX) return `Keep it under ${MESSAGE_MAX} characters.`;
  if (MESSAGE_CLOSED_STATUSES.includes(status)) return "This request is closed, so messages are switched off.";
  if (["DRAFT", "SUBMITTED", "MATCHING", "SOURCER_OFFERED"].includes(status)) return "You can message once a Sourcer has accepted.";
  return null;
}

// ------------------------------------------------------------------ rate limiting (§47) — sliding window, pure
export function slidingWindow(events: number[], now: number, limit: number, windowMs: number): { allowed: boolean; retryAfterMs: number; remaining: number } {
  const recent = events.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  if (recent.length < limit) return { allowed: true, retryAfterMs: 0, remaining: limit - recent.length - 1 };
  return { allowed: false, retryAfterMs: Math.max(0, recent[recent.length - limit]! + windowMs - now), remaining: 0 };
}
export const RATE_LIMITS = { message: { limit: 20, windowMs: 60_000 }, verification: { limit: 10, windowMs: 3_600_000 }, evidence: { limit: 40, windowMs: 3_600_000 } } as const;

// ------------------------------------------------------------------ unified timeline (§36): events + messages + verifications in one ordered list
export interface TimelineItem { at: string; kind: "status" | "message" | "verification" | "evidence"; actorId: string | null; text: string }
export function mergeTimeline(...lists: TimelineItem[][]): TimelineItem[] { return lists.flat().sort((a, b) => a.at.localeCompare(b.at)); }
