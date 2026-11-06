import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

/** Two-step sign-in with an authenticator app (TOTP), through Supabase Auth. The secret never touches TES's own tables. */
export interface MfaStatus {
  enrolled: boolean;            // a verified authenticator app is set up
  factorId: string | null;
  /** This browser session has already passed the second step. */
  verifiedThisSession: boolean;
}
export interface MfaEnrolment { factorId: string; qrSvg: string; secret: string }

function auth() { if (!supabase) throw notConfiguredError("Supabase"); return supabase.auth.mfa; }
const fail = (message: string) => new RepositoryError(message, "business");

export const mfaRepository = {
  async status(): Promise<MfaStatus> {
    const mfa = auth();
    const [{ data: factors, error }, { data: level }] = await Promise.all([mfa.listFactors(), mfa.getAuthenticatorAssuranceLevel()]);
    if (error) throw fail(error.message);
    const verified = factors?.totp?.[0] ?? null;
    return { enrolled: verified !== null, factorId: verified?.id ?? null, verifiedThisSession: level?.currentLevel === "aal2" };
  },

  /** Start setting up an authenticator app. Any half-finished earlier attempt is removed first, so there is never a pile of unverified factors. */
  async startEnrolment(): Promise<MfaEnrolment> {
    const mfa = auth();
    const { data: all } = await mfa.listFactors();
    for (const f of all?.all ?? []) if (f.status === "unverified") await mfa.unenroll({ factorId: f.id });
    const { data, error } = await mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" });
    if (error || !data) throw fail(error?.message ?? "Couldn't start setup. Try again.");
    return { factorId: data.id, qrSvg: data.totp.qr_code, secret: data.totp.secret };
  },

  /** Confirms setup (first time) or passes the second step (every later sign-in). Either way this session becomes verified. */
  async verify(factorId: string, code: string): Promise<void> {
    const { error } = await auth().challengeAndVerify({ factorId, code });
    if (error) throw fail(/invalid|expired/i.test(error.message) ? "That code didn't work. Check the 6 digits in your app and try again." : error.message);
  },

  /** Turning it off needs a verified session (Supabase enforces that). */
  async disable(factorId: string): Promise<void> {
    const { error } = await auth().unenroll({ factorId });
    if (error) throw fail(error.message);
  },
};
