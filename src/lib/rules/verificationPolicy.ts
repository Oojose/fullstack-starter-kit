/** Verification concepts are separate: account, contact, identity, business, AML screening, role credentials, payout account. */
export type CheckType = "contact" | "identity" | "business" | "aml" | "role_credential" | "payout";
export type CheckStatus = "not_started" | "pending" | "passed" | "failed" | "needs_review" | "expired";
export interface Check { type: CheckType; status: CheckStatus; expiresAt?: string | null }
export type Capability = "withdraw" | "receive_assignments" | "high_value_transactions" | "high_value_transport" | "list_regulated_goods" | "accept_sourcing_requests";

export function checkIsValid(c: Check, now: Date): boolean { return c.status === "passed" && (!c.expiresAt || new Date(c.expiresAt) > now); }
/** What is still missing for a capability. A capability with no configured requirement is open, except money-out and assignments which stay locked. */
export function capability(requirements: Partial<Record<Capability, CheckType[]>>, checks: Check[], cap: Capability, now = new Date()): { allowed: boolean; missing: string[] } {
  const req = requirements[cap];
  if (!req) return cap === "withdraw" || cap === "receive_assignments" ? { allowed: false, missing: ["policy_not_configured"] } : { allowed: true, missing: [] };
  const missing = req.filter((t) => !checks.some((c) => c.type === t && checkIsValid(c, now)));
  return { allowed: missing.length === 0, missing };
}
export function daysUntil(expires: string, now = new Date()): number { return Math.ceil((new Date(expires).getTime() - now.getTime()) / 86_400_000); }
export function expiryState(expires: string | null | undefined, now = new Date()): "none" | "ok" | "soon" | "expired" {
  if (!expires) return "none"; const d = daysUntil(expires, now); return d < 0 ? "expired" : d <= 30 ? "soon" : "ok";
}
/** Keys that must never be stored in verification results or logs. */
export const FORBIDDEN_RESULT_KEYS = ["nin", "bvn", "id_number", "national_id", "passport_number", "document_number", "selfie", "face", "biometric", "biometrics", "template"];
export function containsRawIdentifiers(summary: Record<string, unknown>): boolean { return Object.keys(summary).some((k) => FORBIDDEN_RESULT_KEYS.includes(k.toLowerCase())); }
