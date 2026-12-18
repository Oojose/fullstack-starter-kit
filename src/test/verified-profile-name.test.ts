import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("provider-verified profile name protection", () => {
  it("locks the profile name at the database boundary after a verified provider match", () => {
    const migration = readFileSync("supabase/migrations/20261218213000_lock_verified_escrowpay_profile_names.sql", "utf8");
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("SET row_security = off");
    expect(migration).toContain("participant.verified_name_match IS TRUE");
    expect(migration).toContain("BEFORE UPDATE OF display_name ON public.profiles");
    expect(migration).toContain("REVOKE ALL ON FUNCTION public.prevent_verified_escrowpay_name_change()");
  });

  it("exposes only the caller's lock state and renders the verified name read-only", () => {
    const repository = readFileSync("src/lib/repositories/account.ts", "utf8");
    const ui = readFileSync("src/features/settings/AccountSections.tsx", "utf8");
    const migration = readFileSync("supabase/migrations/20261218213000_lock_verified_escrowpay_profile_names.sql", "utf8");
    expect(repository).toContain('rpc("my_escrowpay_identity_name_locked")');
    expect(migration).toContain("GRANT EXECUTE ON FUNCTION public.my_escrowpay_identity_name_locked() TO authenticated");
    expect(ui).toContain("readOnly={data.identityNameLocked}");
    expect(ui).toContain("Provider-verified name. It is locked");
  });
});
