import { describe, it, expect } from "vitest";
import { evidenceFileProblem, verificationStartProblem, verificationSubmitProblem, ackEffect, ackProblem, purchaseEvidenceProblem, messageProblem, slidingWindow, mergeTimeline, kindForMime, type EvidenceItem } from "../../supabase/functions/_shared/collaboration";
const ev = (kind: EvidenceItem["kind"]): EvidenceItem => ({ kind, caption: "", fileName: "a.jpg", storagePath: null, mime: "image/jpeg", sizeBytes: 1000 });
describe("evidence files", () => {
  it("accepts photos, videos, PDFs within size", () => {
    expect(evidenceFileProblem({ name: "a.jpg", mime: "image/jpeg", sizeBytes: 2_000_000 })).toBeNull();
    expect(evidenceFileProblem({ name: "clip.mp4", mime: "video/mp4", sizeBytes: 40_000_000 })).toBeNull();
    expect(evidenceFileProblem({ name: "r.pdf", mime: "application/pdf", sizeBytes: 100 })).toBeNull();
  });
  it("rejects executables, odd types, oversize and empty", () => {
    expect(evidenceFileProblem({ name: "x.exe", mime: "image/jpeg", sizeBytes: 10 })).toMatch(/can't be attached/);
    expect(evidenceFileProblem({ name: "x.zip", mime: "application/zip", sizeBytes: 10 })).toMatch(/Attach a photo/);
    expect(evidenceFileProblem({ name: "a.jpg", mime: "image/jpeg", sizeBytes: 11_000_000 })).toMatch(/10 MB/);
    expect(evidenceFileProblem({ name: "clip.mp4", mime: "video/mp4", sizeBytes: 60_000_000 })).toMatch(/50 MB/);
    expect(evidenceFileProblem({ name: "a.jpg", mime: "image/jpeg", sizeBytes: 0 })).toMatch(/empty/);
    expect(kindForMime("video/mp4")).toBe("video");
  });
});
describe("verification session", () => {
  it("can only start before funding", () => {
    expect(verificationStartProblem("SOURCER_ACCEPTED")).toBeNull(); expect(verificationStartProblem("NEGOTIATING")).toBeNull();
    expect(verificationStartProblem("FUNDED")).toMatch(/can't be started/); expect(verificationStartProblem("VERIFYING")).toMatch(/already/);
  });
  it("a positive result needs evidence; a negative one needs an explanation", () => {
    const base = { status: "VERIFYING", targetItem: "Tecno Spark 20", evidence: [ev("photo")], notes: "", outcome: "verified_by_sourcer" as const };
    expect(verificationSubmitProblem(base)).toBeNull();
    expect(verificationSubmitProblem({ ...base, evidence: [] })).toMatch(/at least one photo/);
    expect(verificationSubmitProblem({ ...base, outcome: "rejected_by_sourcer", evidence: [] })).toMatch(/Explain/);
    expect(verificationSubmitProblem({ ...base, outcome: "rejected_by_sourcer", evidence: [], notes: "Not in stock anywhere" })).toBeNull();
    expect(verificationSubmitProblem({ ...base, targetItem: " " })).toMatch(/which item/);
    expect(verificationSubmitProblem({ ...base, status: "FUNDED" })).toMatch(/can't be submitted/);
    expect(verificationSubmitProblem({ ...base, evidence: Array(13).fill(ev("photo")) })).toMatch(/at most 12/);
  });
  it("client answers steer the request", () => {
    expect(ackEffect("approved")).toEqual({ next: "VERIFYING", sourcerMayQuote: true, needsNote: false });
    expect(ackEffect("negotiate").next).toBe("NEGOTIATING"); expect(ackEffect("change_spec").sourcerMayQuote).toBe(false);
    expect(ackProblem("rejected", "", "verified_by_sourcer", false)).toMatch(/what to change/);
    expect(ackProblem("approved", "", "verified_by_sourcer", false)).toBeNull();
    expect(ackProblem("approved", "", "more_evidence_requested", false)).toMatch(/asked for more/);
    expect(ackProblem("approved", "", "verified_by_sourcer", true)).toMatch(/already answered/);
  });
});
describe("proof of payment", () => {
  it("electronic payments need a file; cash needs a receipt, number or note", () => {
    expect(purchaseEvidenceProblem("bank_transfer", [], null, null)).toMatch(/transfer confirmation/);
    expect(purchaseEvidenceProblem("bank_transfer", [ev("bank_transfer_proof")], null, null)).toBeNull();
    expect(purchaseEvidenceProblem("bank_transfer", [ev("photo")], null, null)).toMatch(/transfer confirmation/);   // wrong kind of file
    expect(purchaseEvidenceProblem("pos", [ev("pos_receipt")], null, null)).toBeNull();
    expect(purchaseEvidenceProblem("cash", [], null, null)).toMatch(/Cash purchases/);
    expect(purchaseEvidenceProblem("cash", [], "RC-001", null)).toBeNull();
    expect(purchaseEvidenceProblem("cash", [], null, "Stall owner doesn't give receipts")).toBeNull();
    expect(purchaseEvidenceProblem("other", [], null, "short")).toMatch(/Attach proof/);
  });
});
describe("messages and limits", () => {
  it("rules by status and length", () => {
    expect(messageProblem("hi", "NEGOTIATING")).toBeNull(); expect(messageProblem("  ", "NEGOTIATING")).toMatch(/Write/);
    expect(messageProblem("x".repeat(2001), "FUNDED")).toMatch(/under 2000/);
    expect(messageProblem("hi", "CLOSED")).toMatch(/closed/); expect(messageProblem("hi", "MATCHING")).toMatch(/once a Sourcer/);
    expect(messageProblem("hi", "DISPUTED")).toBeNull();
  });
  it("sliding window limits bursts and tells you when to retry", () => {
    const t0 = 1_000_000; let ev2: number[] = [];
    for (let i = 0; i < 3; i++) { const r = slidingWindow(ev2, t0 + i, 3, 60_000); expect(r.allowed).toBe(true); ev2.push(t0 + i); }
    const blocked = slidingWindow(ev2, t0 + 10, 3, 60_000); expect(blocked.allowed).toBe(false); expect(blocked.retryAfterMs).toBe(59_990);
    expect(slidingWindow(ev2, t0 + 60_000, 3, 60_000).allowed).toBe(true);   // the first one has aged out
  });
  it("timeline merges and orders", () => {
    const t = mergeTimeline([{ at: "2", kind: "status", actorId: null, text: "b" }], [{ at: "1", kind: "message", actorId: "u", text: "a" }]);
    expect(t.map((x) => x.text).join("")).toBe("ab");
  });
});
