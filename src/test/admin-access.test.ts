import { describe, it, expect } from "vitest";
import { readFixture } from "./readFixture";

const accessRepo = readFixture("../lib/repositories/admin.ts");
const gate = readFixture("../features/admin/lazy.tsx");
const layout = readFixture("../features/admin/AdminLayout.tsx");
const mfa = readFixture("../features/security/AdminMfaGate.tsx");
const staffSql = readFixture("../../supabase/migrations/0044_staff_permissions_and_access_log.sql");
const mfaSql = readFixture("../../supabase/migrations/20261106130000_admin_actions_need_second_step.sql");
const workspace = readFixture("../features/admin/workspace.tsx");
const routes = readFixture("../app/routes.tsx");
const shell = readFixture("../app/AppShell.tsx");
const roleContext = readFixture("../app/RoleContext.tsx");

describe("back-office access boundaries", () => {
  it("only grants the route to a platform administrator or an active staff member", () => {
    expect(accessRepo).toContain('rpc("caller_is_platform_admin_identity")');
    expect(accessRepo).toContain('rpc("my_staff_roles")');
    expect(gate).toContain("access.isPlatformAdmin && access.staffRoles.length === 0");
  });

  it("staff navigation is limited to the role's work area", () => {
    expect(layout).toContain('"/admin/support": ["support_agent", "support_lead"]');
    expect(layout).not.toContain('"/admin/deposits": ["finance_operator"]');
    expect(layout).toContain('"/admin/verification": ["verification_reviewer"]');
    expect(layout).toContain('"/admin/jury": ["jury_coordinator"]');
    expect(layout).toContain('"/admin/delivery-alerts": ["logistics_operator"]');
    expect(layout).toContain("if (!isPlatformAdmin && !currentAllowed)");
    expect(layout).not.toContain('"/admin/staff": ["support_agent"');
  });

  it("staff management remains platform-admin-only and cannot self-grant", () => {
    expect(staffSql).toMatch(/perform assert_platform_admin\(\)/);
    expect(staffSql).toContain("You can''t change your own staff roles.");
    expect(staffSql).toContain("my_staff_roles()");
  });

  it("the back office always requires two-step sign-in", () => {
    expect(layout).toContain("<AdminMfaGate>");
    expect(mfa).toContain("s.enrolled && s.verifiedThisSession");
    expect(mfaSql).toContain("admin_session_ok()");
    expect(mfaSql).toContain("auth.jwt()");
  });
  it("legacy wallet deposit review is removed from the back office", () => {
    expect(layout).not.toContain('"/admin/deposits": ["finance_operator"]');
    expect(layout).not.toContain('"/admin/finance": ["finance_operator"]');
    expect(layout).not.toContain('"/admin/transactions": ["finance_operator"');
    expect(layout).not.toContain('"/admin/requests": ["support_agent"');
    expect(layout).not.toContain('"/admin/disputes": ["dispute_mediator"');
    expect(routes).not.toContain("AdminDepositReviewPage");
    expect(workspace).not.toContain("moneyRepository.heldDeposits");
  });

  it("scopes admin indicators and access results to the authenticated account", () => {
    expect(shell).not.toContain("Admin console");
    expect(shell).not.toContain("adminRepository.isAdmin()");
    expect(gate).toContain('queryKey: ["admin-access", userId]');
    expect(layout).toContain('queryKey: ["admin-access", userId]');
    expect(gate).toContain("enabled: Boolean(role && userId)");
  });

  it("clears cached account data and resets the active role on auth identity changes", () => {
    expect(roleContext).toContain("onAuthStateChange((event, session)");
    expect(roleContext).toContain("loadSequence.current += 1;");
    expect(roleContext).toContain("setRoleState(null);");
    expect(roleContext).toContain("setRoles([]);");
    expect(roleContext).toContain("qc.cancelQueries().finally(() => qc.clear())");
    expect(roleContext).toContain('setUserId(session?.user?.id ?? null)');
  });

});
