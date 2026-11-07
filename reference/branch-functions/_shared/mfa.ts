/**
 * Two-step sign-in (TOTP authenticator app) rules. Supabase Auth does the cryptography; a session that has passed the second step carries `aal: "aal2"`.
 * Pure: reads that claim and decides whether an action may go ahead. Nothing here trusts the browser; the Edge Functions call it with the caller's own token.
 */
export type Aal = "aal1" | "aal2";
/** `always`: this action needs the second step from everyone who does it. `if_enrolled`: only for people who have set it up. `never`: not enforced. */
export type MfaRequirement = "always" | "if_enrolled" | "never";
export type MfaDecision = "ok" | "enroll_required" | "verify_required";

/** The `aal` claim of a Supabase access token ("aal1" when missing or unreadable). Does NOT verify the signature: the token has already been accepted by getUser(). */
export function jwtAal(authorizationHeader: string | null | undefined): Aal {
  const token = (authorizationHeader ?? "").replace(/^Bearer\s+/i, "").trim();
  const part = token.split(".")[1];
  if (!part) return "aal1";
  try {
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return (JSON.parse(json) as { aal?: string }).aal === "aal2" ? "aal2" : "aal1";
  } catch { return "aal1"; }
}

export function mfaDecision(i: { aal: Aal; hasVerifiedFactor: boolean; requirement: MfaRequirement }): MfaDecision {
  if (i.requirement === "never") return "ok";
  if (!i.hasVerifiedFactor) return i.requirement === "always" ? "enroll_required" : "ok";
  return i.aal === "aal2" ? "ok" : "verify_required";
}

export const parseAdminRequirement = (v: string | undefined): MfaRequirement => (v === "off" ? "never" : "always");
export const parseWithdrawalRequirement = (v: string | undefined): MfaRequirement => (v === "off" ? "never" : v === "all" ? "always" : "if_enrolled");

export const MFA_MESSAGE: Record<Exclude<MfaDecision, "ok">, string> = {
  enroll_required: "Set up two-step sign-in first (Settings → Security), then try again.",
  verify_required: "Enter the 6-digit code from your authenticator app to continue.",
};
