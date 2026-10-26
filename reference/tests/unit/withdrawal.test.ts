import { describe, it, expect } from "vitest";
import { evaluateWithdrawal, validatePayoutProfile, holderMatchesUser, maskAccount, assertWithdrawalTransition, PROVIDER_NOT_CONNECTED_MESSAGE, type PayoutProfile } from "../../supabase/functions/_shared/withdrawal";

const profile: PayoutProfile = { id: "pp1", userId: "u", accountHolderName: "Ada Obi", bankName: "Sample Bank", accountIdentifier: "0123456789", currency: "NGN", country: "NG", verificationStatus: "verified", isDefault: true };
const bal = { availableMinor: 100_000, reservedMinor: 50_000, pendingMinor: 10_000, withdrawableMinor: 100_000, withdrawnMinor: 0 };
const ok = { amountMinor: 40_000, balances: bal, profile, userLegalName: "Obi Ada", providerConnected: true, idempotencyKey: "w1", existing: [] as { id: string; idempotencyKey: string }[] };

describe("withdrawals (spec §13)", () => {
  it("allows a verified user to withdraw available funds when the provider is connected", () => { expect(evaluateWithdrawal(ok)).toEqual({ ok: true }); });
  it("rejects escrowed / reserved / pending money — only AVAILABLE is withdrawable", () => {
    const r = evaluateWithdrawal({ ...ok, amountMinor: 100_001 });
    expect(r.ok).toBe(false); if (!r.ok) expect(r.code).toBe("insufficient_available");
    // reserved + pending do not add to what can be withdrawn
    const r2 = evaluateWithdrawal({ ...ok, amountMinor: 120_000, balances: { ...bal, reservedMinor: 500_000, pendingMinor: 500_000 } });
    expect(r2.ok).toBe(false);
  });
  it("blocks a duplicate request and points at the original", () => {
    const r = evaluateWithdrawal({ ...ok, existing: [{ id: "wd_1", idempotencyKey: "w1" }] });
    expect(r).toMatchObject({ ok: false, code: "duplicate", existingId: "wd_1" });
  });
  it("needs a payout profile that is verified and in the user's own name", () => {
    expect(evaluateWithdrawal({ ...ok, profile: null })).toMatchObject({ code: "no_payout_profile" });
    expect(evaluateWithdrawal({ ...ok, profile: { ...profile, verificationStatus: "pending" } })).toMatchObject({ code: "profile_not_verified" });
    expect(evaluateWithdrawal({ ...ok, profile: { ...profile, accountHolderName: "Someone Else" } })).toMatchObject({ code: "account_name_mismatch" });
  });
  it("NEVER simulates success when no provider is connected — it says so", () => {
    const r = evaluateWithdrawal({ ...ok, providerConnected: false });
    expect(r).toEqual({ ok: false, code: "provider_not_connected", message: PROVIDER_NOT_CONNECTED_MESSAGE });
    expect(PROVIDER_NOT_CONNECTED_MESSAGE).toBe("Withdrawal provider is not yet connected.");
  });
  it("rejects zero, negative and fractional amounts", () => { for (const a of [0, -1, 2.5]) expect(evaluateWithdrawal({ ...ok, amountMinor: a })).toMatchObject({ code: "invalid_amount" }); });
  it("name matching ignores order and case but not different people", () => {
    expect(holderMatchesUser("OBI ada", "Ada Obi")).toBe(true);
    expect(holderMatchesUser("Ada Chioma Obi", "Ada Obi")).toBe(true);
    expect(holderMatchesUser("Tunde Bello", "Ada Obi")).toBe(false);
  });
  it("validates payout profile fields and masks the account", () => {
    expect(validatePayoutProfile({ accountHolderName: "A", bankName: "", accountIdentifier: "12", currency: "ngn", country: "Nigeria" })).toHaveProperty("accountIdentifier");
    expect(Object.keys(validatePayoutProfile({ accountHolderName: "Ada Obi", bankName: "Sample Bank", accountIdentifier: "0123456789", currency: "NGN", country: "NG" }))).toHaveLength(0);
    expect(maskAccount("0123 456789")).toBe("••••6789");
  });
  it("has a one-way lifecycle", () => {
    expect(() => assertWithdrawalTransition("requested", "processing")).not.toThrow();
    expect(() => assertWithdrawalTransition("processing", "completed")).not.toThrow();
    expect(() => assertWithdrawalTransition("completed", "processing")).toThrow();
    expect(() => assertWithdrawalTransition("requested", "completed")).toThrow();
  });
});
