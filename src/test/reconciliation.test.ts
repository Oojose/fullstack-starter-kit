import { describe, it, expect } from "vitest";
import { assess, parseReconThresholds, DEFAULT_THRESHOLDS, type LedgerSnapshot } from "../shared/reconciliation";

const clean: LedgerSnapshot = { currency: "NGN", unbalancedTransactions: 0, negativeAccounts: 0, settledEscrowAccounts: 0, settledEscrowMinor: 0, heldMinor: 100_000_000 };
const codes = (a: ReturnType<typeof assess>) => a.findings.map((f) => f.code);

describe("ledger integrity (no tolerance)", () => {
  it("a sound ledger with a matching provider balance is ok", () => {
    const a = assess(clean, 100_000_000, null);
    expect(a.severity).toBe("ok");
    expect(a.driftMinor).toBe(0);
  });
  it("one unbalanced transfer is critical", () => {
    const a = assess({ ...clean, unbalancedTransactions: 1 }, null, null);
    expect(a.severity).toBe("critical");
    expect(codes(a)).toEqual(["ledger_unbalanced"]);
  });
  it("one negative account is critical", () => expect(assess({ ...clean, negativeAccounts: 1 }, null, null).severity).toBe("critical"));
  it("money left in escrow after a finish is a warning that names the amount", () => {
    const a = assess({ ...clean, settledEscrowAccounts: 2, settledEscrowMinor: 150_000 }, null, null);
    expect(a.severity).toBe("warning");
    expect(a.findings[0]?.message).toContain("1,500 NGN");
  });
  it("works without a provider reading: skips that comparison, never guesses", () => {
    const a = assess(clean, null, 999_999_999);
    expect(a.severity).toBe("ok");
    expect(a.driftMinor).toBeNull();
  });
});

describe("provider balance (tolerance)", () => {
  it("a small difference is normal", () => expect(assess(clean, 100_000_000 - 1_000_000, null).severity).toBe("ok"));
  it("exactly the tolerance is still normal; one kobo over is a warning", () => {
    expect(assess(clean, clean.heldMinor - DEFAULT_THRESHOLDS.toleranceMinor, null).severity).toBe("ok");
    expect(assess(clean, clean.heldMinor - DEFAULT_THRESHOLDS.toleranceMinor - 1, null).severity).toBe("warning");
  });
  it("a large shortfall is critical and says which way it goes", () => {
    const a = assess(clean, clean.heldMinor - 60_000_000, null);
    expect(a.severity).toBe("critical");
    expect(a.findings[0]?.message).toContain("less than");
    expect(a.driftMinor).toBe(-60_000_000);
  });
  it("a surplus is reported as a surplus", () => {
    const a = assess(clean, clean.heldMinor + 6_000_000, null);
    expect(a.findings[0]?.message).toContain("more than");
    expect(a.severity).toBe("warning");
  });
  it("a difference that is still inside the tolerance but jumped since last time is flagged", () => {
    const a = assess(clean, clean.heldMinor - 4_000_000, -1_000_000);   // moved by ₦30,000, now ₦40,000 off
    expect(codes(a)).toEqual(["provider_drift_growing"]);
    expect(a.severity).toBe("warning");
  });
  it("a stable difference is not re-flagged as growing", () => expect(assess(clean, clean.heldMinor - 4_000_000, -3_900_000).severity).toBe("ok"));
  it("integrity failures and drift are reported together, worst first for severity", () => {
    const a = assess({ ...clean, unbalancedTransactions: 3 }, clean.heldMinor - 6_000_000, null);
    expect(codes(a)).toEqual(["ledger_unbalanced", "provider_drift"]);
    expect(a.severity).toBe("critical");
  });
});

describe("thresholds from settings", () => {
  const env = (o: Record<string, string>) => (k: string) => o[k];
  it("uses defaults when unset or nonsense", () => {
    expect(parseReconThresholds(env({}))).toEqual(DEFAULT_THRESHOLDS);
    expect(parseReconThresholds(env({ RECON_TOLERANCE_MINOR: "abc", RECON_CRITICAL_MULTIPLE: "1", RECON_GROWTH_MINOR: "-5" }))).toEqual(DEFAULT_THRESHOLDS);
  });
  it("accepts sensible overrides", () => expect(parseReconThresholds(env({ RECON_TOLERANCE_MINOR: "100", RECON_CRITICAL_MULTIPLE: "5", RECON_GROWTH_MINOR: "0" }))).toEqual({ toleranceMinor: 100, criticalMultiple: 5, growthMinor: 0 }));
});

import { readFileSync } from "node:fs";
describe("the daily money check is implemented and its deployment prerequisites are explicit", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  const sql = read("supabase/migrations/20261106150000_ledger_reconciliation.sql");
  const job = read("supabase/functions/reconcile-ledger/index.ts");
  it("history is append-only and closed to the API", () => {
    expect(sql).toMatch(/reconciliation_runs_append_only before update or delete on reconciliation_runs/);
    expect(sql).toMatch(/revoke all on reconciliation_runs from anon, authenticated/);
  });
  it("the snapshot is for the job only; the back-office read needs an admin or finance staff", () => {
    expect(sql).toMatch(/revoke all on function ledger_integrity_snapshot\(\) from public, anon, authenticated;\s*grant execute on function ledger_integrity_snapshot\(\) to service_role/);
    expect(sql).toMatch(/caller_is_platform_admin\(\) or staff_has_any_role\(array\['finance_operator'\]\)/);
  });
  it("ignores reversed entries and treats only user and escrow accounts as must-not-be-negative", () => {
    expect(sql).toMatch(/where status = 'posted'/);
    expect(sql).toMatch(/account like 'user\\_%' escape '\\' or account like 'escrow:%'\) and bal < 0/);
  });
  it("the job is cron-secret protected, scheduled, and configured without a platform JWT", () => {
    expect(job).toContain("requireCronSecret(req");
    expect(read("supabase/config.toml")).toMatch(/\[functions\.reconcile-ledger\]\s*verify_jwt = false/);
    const schedule = read("supabase/migrations/20261224162000_schedule_ledger_and_signin_checks.sql");
    const ops = read("supabase/DEPLOY_AND_UNBLOCK.md");
    expect(schedule).toContain("'reconcile-ledger'");
    expect(schedule).toContain("'check-failed-sign-ins'");
    expect(schedule).toContain("'cron_secret'");
    expect(ops).toContain("reconcile-ledger");
    expect(ops).toContain("check-failed-sign-ins");
    expect(ops).not.toContain("Only `sweep-broadcasts` is currently scheduled");
  });
  it("the job writes a run for every currency and never moves money", () => {
    expect(job).toContain('from("reconciliation_runs").insert');
    expect(job).not.toMatch(/ledger_post_transfer|ledger_post_batch/);
  });
  it("alerts use the two money alert types, and the database accepts them", () => {
    expect(job).toMatch(/"ledger_mismatch" : "ledger_attention"/);
    expect(sql).toMatch(/'ledger_mismatch', 'ledger_attention'/);
  });
  it("the Finance page shows it", () => expect(read("src/features/admin/backoffice.tsx")).toContain("<MoneyCheck />"));
});
