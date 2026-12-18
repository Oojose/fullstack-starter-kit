import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const migration = readFixture("../../supabase/migrations/20261218170000_unify_admin_identity_rls.sql");

describe("authoritative admin identity in database access", () => {
  it("uses the current platform-admin identity and AAL2 gate for back-office reads", () => {
    expect(migration).toContain("ALTER POLICY audit_admin_read");
    expect(migration).toContain("ALTER POLICY category_versions_admin_read");
    expect(migration).toContain("OR public.caller_is_platform_admin()");
    expect(migration).toContain("public.caller_is_platform_admin_identity()");
    expect(migration).toContain("public.admin_session_ok()");
    expect(migration).not.toContain("p.is_platform_admin");
  });

  it("keeps the audit-chain verifier unavailable outside service role or an AAL2 platform admin", () => {
    expect(migration).toContain("auth.role() <> 'service_role' and not public.caller_is_platform_admin()");
    expect(migration).toContain("Only platform admins can verify the audit trail.");
  });
});
