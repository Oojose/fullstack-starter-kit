import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("seller first-use profile setup", () => {
  it("creates the seller row only through a role-checked, caller-scoped RPC", () => {
    const migration = readFileSync("supabase/migrations/20261221213343_ensure_seller_profile_on_first_setup.sql", "utf8");
    expect(migration).toContain("auth.uid()");
    expect(migration).toContain("role = 'seller'");
    expect(migration).toContain("ON CONFLICT (user_id) DO NOTHING");
    expect(migration).toContain("REVOKE ALL");
    expect(migration).toContain("FROM PUBLIC, anon");
    expect(migration).toContain("GRANT EXECUTE");
    expect(migration).toContain("TO authenticated");
  });

  it("ensures the seller profile before pickup or catalogue updates", () => {
    const repository = readFileSync("src/lib/repositories/sellers.ts", "utf8");
    expect(repository.match(/await ensureSellerProfile\(\)/g)?.length).toBe(2);
    expect(repository).toContain('rpc("ensure_seller_profile")');
  });

  it("does not ask users to set up unavailable payouts or link to retired wallet pages", () => {
    const onboarding = readFileSync("src/lib/onboarding.ts", "utf8");
    expect(onboarding).toContain('case "payout": return false');
    const page = readFileSync("src/features/onboarding/OnboardingPage.tsx", "utf8");
    expect(page).not.toContain('/wallet');
    expect(page).toContain("Payout setup is not enabled on this deployment");
    const transporter = readFileSync("src/features/transporters/ClaimAccountCard.tsx", "utf8");
    expect(transporter).not.toContain("currently enabled withdrawal flow");
    expect(transporter).not.toContain("remain in your TES wallet");
  });
});
