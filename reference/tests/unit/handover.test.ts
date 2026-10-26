import { describe, it, expect } from "vitest";
import { handoverProblem, handoverFlags, receiptProblem, receiptConcern, reportsDisagree, distanceKm, type HandoverReport } from "../../supabase/functions/_shared/handover";
const ok: HandoverReport = { otp: "123456", condition: "good", quantityDelivered: 10, recipientName: "Chidinma", note: "", signature: null, evidence: [], location: null };
const ph = { kind: "photo" as const, caption: "", fileName: "a.jpg", storagePath: null, mime: "image/jpeg", sizeBytes: 100 };
describe("handover report", () => {
  it("accepts a clean handover", () => expect(handoverProblem(ok, 10)).toBeNull());
  it("needs a 6-digit code, a recipient and a count", () => {
    expect(handoverProblem({ ...ok, otp: "12" }, 10)).toMatch(/6-digit/);
    expect(handoverProblem({ ...ok, recipientName: " " }, 10)).toMatch(/Who received/);
    expect(handoverProblem({ ...ok, quantityDelivered: null }, 10)).toMatch(/how many/);
    expect(handoverProblem({ ...ok, quantityDelivered: 11 }, 10)).toMatch(/more than the 10/);
  });
  it("a shortfall can't be called 'good'; damage needs words and a photo", () => {
    expect(handoverProblem({ ...ok, quantityDelivered: 8 }, 10)).toMatch(/can't be 'good'/);
    expect(handoverProblem({ ...ok, quantityDelivered: 8, condition: "partial", note: "Two crates left at the warehouse" }, 10)).toBeNull();
    expect(handoverProblem({ ...ok, condition: "damaged", note: "short" }, 10)).toMatch(/sentence/);
    expect(handoverProblem({ ...ok, condition: "damaged", note: "Crates crushed in transit" }, 10)).toMatch(/photo of the damage/);
    expect(handoverProblem({ ...ok, condition: "damaged", note: "Crates crushed in transit", evidence: [ph] }, 10)).toBeNull();
  });
  it("signature must be a small PNG; location must be a real coordinate", () => {
    expect(handoverProblem({ ...ok, signature: "data:image/png;base64,AAAA" }, 10)).toBeNull();
    expect(handoverProblem({ ...ok, signature: "javascript:alert(1)" }, 10)).toMatch(/signature/);
    expect(handoverProblem({ ...ok, signature: "data:image/png;base64," + "A".repeat(50_000) }, 10)).toMatch(/signature/);
    expect(handoverProblem({ ...ok, location: { lat: 95, lng: 3, accuracyM: 5 } }, 10)).toMatch(/location/);
  });
  it("flags inform the buyer but never block", () => {
    const lagos = { lat: 6.5244, lng: 3.3792 };
    const f = handoverFlags({ condition: "partial", quantityDelivered: 8, signature: null, location: { lat: 6.65, lng: 3.38, accuracyM: 10 } }, 10, lagos).map((x) => x.code);
    for (const c of ["short", "partial", "far_from_address", "no_signature"]) expect(f).toContain(c);
    expect(handoverFlags({ condition: "good", quantityDelivered: 10, signature: "data:image/png;base64,A", location: { ...lagos, accuracyM: 5 } }, 10, lagos)).toHaveLength(0);
    expect(distanceKm(lagos, lagos)).toBe(0);
  });
});
describe("buyer receipt", () => {
  it("validates counts; concerns steer toward a dispute; disagreements are surfaced", () => {
    expect(receiptProblem({ quantityReceived: 11, condition: "good", note: "" }, 10)).toMatch(/more than/);
    expect(receiptProblem({ quantityReceived: null, condition: "good", note: "" }, 10)).toBeNull();
    expect(receiptConcern({ quantityReceived: 7, condition: "good", note: "" }, 10)).toMatch(/7 of 10/);
    expect(receiptConcern({ quantityReceived: 10, condition: "damaged", note: "" }, 10)).toMatch(/Report a problem/);
    expect(receiptConcern({ quantityReceived: 10, condition: "good", note: "" }, 10)).toBeNull();
    expect(reportsDisagree({ quantityDelivered: 10, condition: "good" }, { quantityReceived: 8, condition: "damaged", note: "" })).toHaveLength(2);
    expect(reportsDisagree({ quantityDelivered: 10, condition: "good" }, { quantityReceived: 10, condition: "unknown", note: "" })).toHaveLength(0);
  });
});
