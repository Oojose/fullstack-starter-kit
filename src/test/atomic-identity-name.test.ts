import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("atomic EscrowPay identity-name lock", () => {
  it("locks the profile row before recording a provider verification result", () => {
    const migration = readFileSync("supabase/migrations/20261221210000_atomic_escrowpay_identity_name_verification.sql", "utf8");
    expect(migration).toContain("FOR UPDATE");
    expect(migration).toContain("current_profile_name IS DISTINCT FROM p_expected_profile_name");
    expect(migration).toContain("GRANT EXECUTE");
    expect(migration).toContain("TO service_role");
    expect(migration).toContain("REVOKE ALL");
  });

  it("records verification through the atomic RPC instead of a direct participant upsert", () => {
    const edge = readFileSync("supabase/functions/escrowpay-marketplace/index.ts", "utf8");
    expect(edge).toContain('rpc("record_escrowpay_participant_verification"');
    expect(edge).toContain('error?.code === "40001"');
    expect(edge).not.toContain('from("marketplace_provider_participants").upsert');
  });
});
