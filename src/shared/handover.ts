/**
 * Delivery confirmation protocol (spec §5, §7). Pure.
 *  Agent attests the handover (code + quantity + condition + recipient + optional signature, photos, GPS).
 *  Buyer separately confirms receipt (quantity + condition). The two records are never merged — if they disagree, the buyer sees it before paying out.
 *  Nothing here settles anything.
 */
import type { EvidenceItem } from "./collaboration.ts";

export type Condition = "good" | "damaged" | "partial" | "unknown";
export interface GeoPoint { lat: number; lng: number; accuracyM: number | null }
export interface HandoverReport {
  otp: string; condition: Condition; quantityDelivered: number | null; recipientName: string; note: string;
  signature: string | null; evidence: EvidenceItem[]; location: GeoPoint | null; recordedAt?: string;
}
export const SIGNATURE_MAX_CHARS = 40_000;

export function handoverProblem(r: HandoverReport, orderedQuantity: number): string | null {
  if (!/^\d{6}$/.test(r.otp ?? "")) return "Enter the buyer's 6-digit handover code.";
  if (!r.recipientName?.trim() || r.recipientName.trim().length < 2) return "Who received the goods? Enter their name.";
  if (r.quantityDelivered == null || !Number.isFinite(r.quantityDelivered) || r.quantityDelivered < 0) return "Enter how many were handed over.";
  if (r.quantityDelivered > orderedQuantity * 1.0001) return `That's more than the ${orderedQuantity} ordered — check the count.`;
  const short = r.quantityDelivered < orderedQuantity;
  if (short && r.condition === "good") return "You handed over fewer than ordered, so the condition can't be 'good'. Choose 'partial' and add a note.";
  if ((r.condition === "damaged" || r.condition === "partial") && (r.note?.trim().length ?? 0) < 10) return "Describe what's wrong in a sentence, so nobody has to guess later.";
  if ((r.condition === "damaged") && r.evidence.length === 0) return "Add at least one photo of the damage.";
  if (r.signature != null && (!r.signature.startsWith("data:image/png;base64,") || r.signature.length > SIGNATURE_MAX_CHARS)) return "The signature couldn't be saved. Clear it and sign again.";
  if (r.evidence.length > 8) return "Attach at most 8 photos.";
  if (r.location && !(r.location.lat >= -90 && r.location.lat <= 90 && r.location.lng >= -180 && r.location.lng <= 180)) return "The location reading isn't valid.";
  return null;
}

const rad = (d: number) => (d * Math.PI) / 180;
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
export type HandoverFlag = { code: "short" | "damaged" | "partial" | "far_from_address" | "no_signature" | "no_location"; text: string };
/** Advisory flags shown to the buyer (and admins in a dispute). They inform; they never block or auto-decide anything. */
export function handoverFlags(r: Pick<HandoverReport, "condition" | "quantityDelivered" | "signature" | "location">, orderedQuantity: number, deliveryPoint: { lat: number; lng: number } | null): HandoverFlag[] {
  const f: HandoverFlag[] = [];
  if (r.quantityDelivered != null && r.quantityDelivered < orderedQuantity) f.push({ code: "short", text: `The transporter reports ${r.quantityDelivered} of ${orderedQuantity} handed over.` });
  if (r.condition === "damaged") f.push({ code: "damaged", text: "The transporter noted damage." });
  if (r.condition === "partial") f.push({ code: "partial", text: "The transporter noted a partial delivery." });
  if (r.location && deliveryPoint) { const d = distanceKm(r.location, deliveryPoint); if (d > 1) f.push({ code: "far_from_address", text: `Recorded ${d.toFixed(1)} km from the delivery address.` }); }
  if (!r.location) f.push({ code: "no_location", text: "No location was captured." });
  if (!r.signature) f.push({ code: "no_signature", text: "No signature was captured." });
  return f;
}

// ------------------------------------------------------------------ buyer's own receipt confirmation
export interface ReceiptReport { quantityReceived: number | null; condition: Condition; note: string }
export function receiptProblem(r: ReceiptReport, orderedQuantity: number): string | null {
  if (r.quantityReceived != null && (!Number.isFinite(r.quantityReceived) || r.quantityReceived < 0)) return "Enter how many you received.";
  if (r.quantityReceived != null && r.quantityReceived > orderedQuantity * 1.0001) return `That's more than the ${orderedQuantity} you ordered — check the count.`;
  return null;
}
/** If the buyer's own count or condition shows a problem, the screen steers them to report it before releasing money. */
export function receiptConcern(r: ReceiptReport, orderedQuantity: number): string | null {
  if (r.quantityReceived != null && r.quantityReceived < orderedQuantity) return `You received ${r.quantityReceived} of ${orderedQuantity}. Report a problem instead of releasing payment, or accept the shortfall knowingly.`;
  if (r.condition === "damaged" || r.condition === "partial") return "You marked the goods as not fully right. Report a problem so the funds stay held.";
  return null;
}
/** Where the agent's report and the buyer's disagree — surfaced to admins resolving a dispute. */
export function reportsDisagree(h: Pick<HandoverReport, "quantityDelivered" | "condition">, b: ReceiptReport): string[] {
  const out: string[] = [];
  if (h.quantityDelivered != null && b.quantityReceived != null && h.quantityDelivered !== b.quantityReceived) out.push(`The transporter says ${h.quantityDelivered} were handed over; the buyer says ${b.quantityReceived} arrived.`);
  if (h.condition !== "unknown" && b.condition !== "unknown" && h.condition !== b.condition) out.push(`The transporter recorded “${h.condition}”; the buyer recorded “${b.condition}”.`);
  return out;
}

/** Units ordered. Newer orders carry it; older ones only mention "— N units" in the summary, so fall back to that, then to 1. */
export function orderQuantity(o: { quantity?: number | null; itemSummary: string }): number {
  if (o.quantity != null && o.quantity > 0) return o.quantity;
  const m = /(\d+)\s*units?/i.exec(o.itemSummary);
  return m ? Math.max(1, Number(m[1])) : 1;
}
