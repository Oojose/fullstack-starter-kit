import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const admin = readFileSync("src/features/admin/pages.tsx", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261221221055_pilot_commission_zero_fallback.sql",
  "utf8",
);

describe("zero-percent pilot commission safeguards", () => {
  it("honors an explicitly locked 0% order commission in dispute previews", () => {
    expect(admin).toContain("order.platformCommissionPct != null");
    expect(admin).toContain("Math.round(order.platformCommissionPct * 100)");
    expect(admin).toContain(": 500; // Legacy orders without either locked commission field retain the historical 5% rule.");
  });

  it("keeps publishing behind the platform-admin AAL2 RPC and an audit record", () => {
    expect(migration).toContain("perform public.assert_platform_admin()");
    expect(migration).toContain("'COMMISSION_PUBLISHED'");
    expect(migration).toContain("commission_pct >= 0 and commission_pct <= 100");
    expect(migration).not.toContain("update public.platform_commission_configs set commission_pct = 0");
  });

  it("sets a zero default for new orders without rewriting the active commission configuration", () => {
    expect(migration).toContain("alter column platform_commission_pct set default 0.00");
    expect(migration).toContain("The active commission row is intentionally unchanged.");
  });
});
