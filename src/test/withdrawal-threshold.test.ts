import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/20261207154732_withdrawal_50k_verification_and_structuring.sql", "utf8");
const withdrawal = readFileSync("supabase/functions/request-withdrawal/index.ts", "utf8");
const wallet = readFileSync("src/features/wallet/pages.tsx", "utf8");
const alerts = readFileSync("supabase/functions/_shared/securityAlerts.ts", "utf8");
const ledgerGuard = readFileSync("supabase/migrations/20261207155814_freeze_wallet_debits_on_structuring_hold.sql", "utf8");

describe("NGN 50,000 rolling withdrawal verification", () => {
  it("uses kobo and a strict greater-than threshold", () => {
    expect(migration).toContain("v_threshold_minor constant bigint := 5000000");
    expect(migration).toContain("v_projected_total > v_threshold_minor");
    expect(migration).not.toContain("v_projected_total >= v_threshold_minor");
  });

  it("serializes per-user requests before calculating the rolling 24-hour total", () => {
    expect(migration.indexOf("from public.profiles where id = new.user_id for update")).toBeLessThan(
      migration.indexOf("from public.withdrawal_requests w"),
    );
    expect(migration).toContain("now() - interval '24 hours'");
    expect(migration).toContain("w.status in ('requested', 'processing', 'completed')");
  });

  it("keeps payout verification for all withdrawals and moves identity/business checks to the high-value gate", () => {
    expect(migration).toContain("jsonb_set(capabilities, '{withdraw}', '[\"payout\"]'::jsonb, true)");
    expect(migration).toContain("verification_summary(new.user_id)->>'identity_verified'");
    expect(migration).toContain("verification_summary(new.user_id)->>'business_verified'");
  });

  it("creates an active risk flag, critical security event and audit record for structuring patterns", () => {
    expect(migration).toContain("'withdrawal_structuring', v_note, true, null, 'automated'");
    expect(alerts).toContain('"withdrawal_structuring"');
    expect(alerts).toContain('withdrawal_structuring: "critical"');
    expect(withdrawal).toContain('reportSecurityEvent("withdrawal_structuring"');
    expect(migration).toContain("'WITHDRAWAL_STRUCTURING_HOLD_CREATED'");
    expect(migration).toContain("new.status := 'rejected'");
  });

  it("protects the withdrawal hold and requires AAL2 admin review to resolve it", () => {
    expect(migration).toContain("where user_id = new.user_id and kind = 'withdrawal_structuring' and active");
    expect(migration).toContain("perform public.assert_platform_admin()");
    expect(migration).toContain("set active = false, resolved_at = now()");
    expect(migration).toContain("'WITHDRAWAL_STRUCTURING_HOLD_RESOLVED'");
  });

  it("rejects a guarded request before any ledger hold or provider transfer can happen", () => {
    const rejected = withdrawal.indexOf('if (w.status === "rejected")');
    const hold = withdrawal.indexOf('db.rpc("ledger_post_batch"');
    const transfer = withdrawal.indexOf("initiateTransfer(cfg");
    expect(rejected).toBeGreaterThan(-1);
    expect(rejected).toBeLessThan(hold);
    expect(rejected).toBeLessThan(transfer);
    expect(withdrawal).toContain('code: structuringHold ? "withdrawal_restricted" : "verification_required"');
  });

  it("freezes new available-wallet debits while preserving reserved and pending settlement paths", () => {
    expect(ledgerGuard).toContain("left(p_from, 15) = 'user_available:'");
    expect(ledgerGuard).toContain("perform 1 from public.profiles where id = v_user_id for update");
    expect(ledgerGuard).toContain("kind = 'withdrawal_structuring' and active");
    expect(ledgerGuard).toContain("ACCOUNT_RESTRICTED:");
    expect(ledgerGuard).not.toContain("left(p_from, 16) = 'user_reserved:'");
    expect(ledgerGuard).not.toContain("left(p_from, 14) = 'user_pending:'");
    expect(ledgerGuard).toContain("create or replace function public.ledger_post_transfer");
    expect(ledgerGuard.match(/select transaction_ref into v_ref/g)?.length).toBe(2);
  });

  it("explains the threshold and anti-structuring rule on the wallet screen", () => {
    expect(wallet).toContain("exceed ₦50,000 in any rolling 24 hours");
    expect(wallet).toContain("split withdrawals to avoid this check");
  });
});
