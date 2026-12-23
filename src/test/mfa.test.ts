import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { jwtAal, mfaDecision, parseAdminRequirement, parseWithdrawalRequirement } from "../shared/mfa";

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (claims: object) => `Bearer ${b64({ alg: "HS256" })}.${b64(claims)}.sig`;

describe("jwtAal", () => {
  it("reads aal2", () => expect(jwtAal(token({ aal: "aal2" }))).toBe("aal2"));
  it("reads aal1", () => expect(jwtAal(token({ aal: "aal1" }))).toBe("aal1"));
  it("treats a missing claim, junk, or no header as aal1", () => {
    expect(jwtAal(token({}))).toBe("aal1");
    expect(jwtAal("Bearer not-a-jwt")).toBe("aal1");
    expect(jwtAal(null)).toBe("aal1");
    expect(jwtAal("Bearer a.%%%.c")).toBe("aal1");
  });
});

describe("mfaDecision", () => {
  const d = (aal: "aal1" | "aal2", hasVerifiedFactor: boolean, requirement: "always" | "if_enrolled" | "never") => mfaDecision({ aal, hasVerifiedFactor, requirement });
  it("always: must enrol, then must verify this session", () => {
    expect(d("aal1", false, "always")).toBe("enroll_required");
    expect(d("aal1", true, "always")).toBe("verify_required");
    expect(d("aal2", true, "always")).toBe("ok");
  });
  it("if_enrolled: people without it are not blocked, people with it must use it", () => {
    expect(d("aal1", false, "if_enrolled")).toBe("ok");
    expect(d("aal1", true, "if_enrolled")).toBe("verify_required");
    expect(d("aal2", true, "if_enrolled")).toBe("ok");
  });
  it("never: always ok", () => expect(d("aal1", true, "never")).toBe("ok"));
});

describe("policy settings", () => {
  it("admins default to always, and only an explicit off relaxes it", () => {
    expect(parseAdminRequirement(undefined)).toBe("always"); expect(parseAdminRequirement("garbage")).toBe("always"); expect(parseAdminRequirement("off")).toBe("never");
  });
  it("withdrawals default to if_enrolled", () => {
    expect(parseWithdrawalRequirement(undefined)).toBe("if_enrolled"); expect(parseWithdrawalRequirement("all")).toBe("always"); expect(parseWithdrawalRequirement("off")).toBe("never");
  });
});

describe("wiring", () => {
  const read = (f: string) => readFileSync(`supabase/functions/${f}/index.ts`, "utf8");
  it("admin dispute decisions need the second step", () => {
    for (const f of ["add-dispute-entry"]) expect(read(f)).toContain("requireMfa(");
    const sourcingProvider = read("escrowpay-sourcing");
    expect(sourcingProvider).toContain("requireMfa(req, db, adminId");
    expect(sourcingProvider).toContain("parseAdminRequirement(Deno.env.get(\"MFA_ADMIN_POLICY\"))");
    const providerDispute = read("resolve-dispute");
    expect(providerDispute).toContain('requireMfa(req, db, adminId, "always")');
    const guard = readFileSync("supabase/functions/_shared/mfaGuard.ts", "utf8");
    expect(guard).toContain("auth.admin.mfa.listFactors");
    expect(guard).toContain('jwtAal(req.headers.get("Authorization"))');
    expect(guard).toContain("mfaDecision(");
  });
  it("legacy wallet withdrawals are retired and gateway JWT verification remains enabled", () => {
    const s = read("request-withdrawal");
    expect(s).toContain("LEGACY_WITHDRAWAL_RETIRED");
    expect(s).toContain("status: 410");
    expect(s).not.toContain("ledger_post");
    expect(s).not.toContain("initiateTransfer");
    const config = readFileSync("supabase/config.toml", "utf8");
    const section = config.match(/\[functions\.request-withdrawal\]([\s\S]*?)(?=\n\[|$)/);
    expect(section?.[1]).toContain("verify_jwt = true");
  });
  it("fails closed when the check cannot run", () => expect(readFileSync("supabase/functions/_shared/mfaGuard.ts", "utf8")).toMatch(/if \(error\) throw new HttpError\(503/));
  it("the back office screen is behind the gate", () => expect(readFileSync("src/features/admin/AdminLayout.tsx", "utf8")).toContain("<AdminMfaGate>"));
  it("wallet screens are removed and legacy withdrawal remains retired", () => {
    const routes = readFileSync("src/app/routes.tsx", "utf8");
    expect(routes).toContain('path="wallet" element={<Navigate to="/buyer/payments" replace />}');
    const payments = readFileSync("src/features/payments/pages.tsx", "utf8");
    expect(payments).not.toContain("WithdrawForm");
    const withdrawal = readFileSync("supabase/functions/request-withdrawal/index.ts", "utf8");
    expect(withdrawal).toContain("LEGACY_WITHDRAWAL_RETIRED");
    expect(withdrawal).toContain("status: 410");
    expect(withdrawal).not.toContain("ledger_post");
    expect(withdrawal).not.toContain("initiateTransfer");
  });
  it("Settings → Security offers set-up", () => expect(readFileSync("src/features/settings/AccountSections.tsx", "utf8")).toMatch(/<TwoStepCard(?:\s+intro="[^"]*")?\s*\/>/));
});
