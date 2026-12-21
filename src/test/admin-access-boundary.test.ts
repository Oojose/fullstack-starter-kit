import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("back-office access boundary", () => {
  it("does not render the admin layout unless the account is a platform admin or active staff member", () => {
    const gate = readFileSync("src/features/admin/lazy.tsx", "utf8");
    expect(gate).toContain("adminRepository.access()");
    expect(gate).toContain("!access.isPlatformAdmin && access.staffRoles.length === 0");
    expect(gate).toContain("return <NotFound />");
  });

  it("requires the second-step gate inside the back-office layout", () => {
    const layout = readFileSync("src/features/admin/AdminLayout.tsx", "utf8");
    expect(layout).toContain("<AdminMfaGate>");
  });

  it("derives access from server-side platform-admin identity and staff-role RPCs", () => {
    const repository = readFileSync("src/lib/repositories/admin.ts", "utf8");
    expect(repository).toContain('rpc("caller_is_platform_admin_identity")');
    expect(repository).toContain('rpc("my_staff_roles")');
  });
});
