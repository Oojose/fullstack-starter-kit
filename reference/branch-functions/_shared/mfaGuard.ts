import { HttpError } from "./client.ts";
import { MFA_MESSAGE, jwtAal, mfaDecision, type MfaRequirement } from "./mfa.ts";
// deno-lint-ignore no-explicit-any
type Db = any;

/**
 * Refuse the action unless the caller's session has passed the second step (when it is required of them).
 * Throws 403 with code "mfa_enroll_required" or "mfa_verify_required" so the app can show the right screen.
 */
export async function requireMfa(req: Request, db: Db, userId: string, requirement: MfaRequirement): Promise<void> {
  if (requirement === "never") return;
  const { data, error } = await db.auth.admin.mfa.listFactors({ userId });
  if (error) throw new HttpError(503, "Could not check two-step sign-in. Nothing was changed.", "mfa_unavailable");   // fail closed: never skip the check because it could not run
  const hasVerifiedFactor = (data?.factors ?? []).some((f: { status: string; factor_type: string }) => f.status === "verified" && f.factor_type === "totp");
  const decision = mfaDecision({ aal: jwtAal(req.headers.get("Authorization")), hasVerifiedFactor, requirement });
  if (decision !== "ok") throw new HttpError(403, MFA_MESSAGE[decision], decision === "enroll_required" ? "mfa_enroll_required" : "mfa_verify_required");
}
