import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

/** Back-office gates in the database must require the second step. Reads the migrations in order and checks the LAST definition of each gate. */
const dir = "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const all = files.map((f) => readFileSync(`${dir}/${f}`, "utf8"));
const mig = readFileSync(`${dir}/20261106130000_admin_actions_need_second_step.sql`, "utf8");

const lastDefinition = (name: string) => {
  let found = "";
  for (const sql of all) for (const m of sql.matchAll(new RegExp(`create or replace function (?:public\\.)?${name}\\([\\s\\S]*?\\$\\$;?[\\s\\S]*?(?:\\$\\$;|end \\$\\$;)`, "gi"))) found = m[0];
  return found;
};

describe("admin gates need the second step", () => {
  it("any later redefinition of an admin gate retains the second-step check", () => {
    const later = files.filter((f) => f > "20261106130000_admin_actions_need_second_step.sql");
    const gate = /create or replace function (?:public\.)?(caller_is_platform_admin|assert_platform_admin|staff_has_role|staff_has_any_role)\(/i;
    for (const f of later) {
      const sql = readFileSync(`${dir}/${f}`, "utf8");
      if (gate.test(sql)) expect(sql).toMatch(/admin_session_ok\(\)/);
    }
  });
  it("reads the aal claim", () => expect(mig).toMatch(/auth\.jwt\(\) ->> 'aal', ''\) = 'aal2'/));
  it("has an operator off-switch that defaults to on", () => expect(mig).toMatch(/nullif\(current_setting\('app\.admin_mfa', true\), ''\), 'on'\) = 'off'/));
  for (const fn of ["assert_platform_admin", "staff_has_role", "staff_has_any_role"]) {
    it(`${fn} checks the session`, () => expect(lastDefinition(fn)).toMatch(/admin_session_ok\(\)/));
  }
  it("caller_is_platform_admin includes the session rule, identity does not", () => {
    expect(mig).toMatch(/caller_is_platform_admin_identity\(\) and admin_session_ok\(\)/);
    expect(mig).toMatch(/function caller_is_platform_admin_identity\(\)[\s\S]*?user_roles[\s\S]*?\$\$;/);
  });
  it("replaces every inline profile-flag policy", () => {
    for (const p of ["fee_rules_admin_write", "commission_configs_admin_write", "dispatch_weights_admin_write", "audit_admin_read", "category_versions_admin_read", "security_events_admin_read", "dispute_entries_read", "delivery_evidence_admin_read", "sourcing_evidence_admin_read"]) {
      expect(mig).toContain(`drop policy if exists ${p} `);
      expect(mig).toContain(`create policy ${p} `);
    }
  });
  it("later policies never use the profile admin flag without the MFA gate", () => {
    const after = files.filter((f) => f > "20261106130000_admin_actions_need_second_step.sql").map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");
    const policies = after.split(";").filter((statement) => /create policy/i.test(statement) && /p\.is_platform_admin/i.test(statement));
    for (const policy of policies) expect(policy).toMatch(/admin_session_ok\(\)|caller_is_platform_admin\(/i);
  });
  it("the app asks the identity probe, so the code screen can still show", () => {
    expect(readFileSync("src/lib/repositories/admin.ts", "utf8")).toContain('rpc("caller_is_platform_admin_identity")');
  });
  it("grants the helpers to anon too, since policies for signed-out visitors still evaluate them", () => expect(mig).toMatch(/grant execute on function session_has_second_step\(\), admin_session_ok\(\), caller_is_platform_admin_identity\(\) to anon, authenticated, service_role/));
});
