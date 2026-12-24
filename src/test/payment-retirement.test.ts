import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("legacy payment retirement boundaries", () => {
  const migration = read("supabase/migrations/20261224150000_drop_legacy_wallet_rpcs.sql");
  const retirement = read("supabase/migrations/20261224160000_remove_legacy_transporter_payout_surface.sql");
  const schemaCleanup = read("supabase/migrations/20261224161000_retire_legacy_paystack_schema.sql");
  const ledger = read("supabase/functions/reconcile-ledger/index.ts");
  const settlement = read("supabase/functions/_shared/settleOrder.ts");
  const repository = read("src/lib/repositories/trust.ts");
  const payments = read("src/features/payments/pages.tsx");
  const types = read("src/integrations/supabase/types.ts");
  const demo = read("src/lib/trust" + "Demo.ts");

  it("drops only obsolete wallet/deposit/withdrawal RPCs without CASCADE", () => {
    for (const fn of ["wallet_summary", "payment_ops_overview", "deposit_decide", "deposit_list_held", "deposit_reconciliation", "admin_list_withdrawals", "my_withdrawal_tier_facts"]) {
      expect(migration).toContain("drop function if exists public." + fn);
    }
    expect(migration).not.toMatch(/drop function[^;]*cascade/i);
    expect(schemaCleanup).toContain("drop column if exists paystack_subaccount_code");
    expect(schemaCleanup).toContain("drop table if exists public.auto_payout_config");
    expect(schemaCleanup).toContain("payments_provider_name_check");
    expect(schemaCleanup).toContain("enabled = false");
    expect(schemaCleanup).toContain("'escrowpay', 'NGN', false");
    expect(repository).not.toContain('rpc("wallet_summary")');
    expect(repository).not.toContain("walletSummary(");
    expect(types).not.toContain("wallet_summary:");
    expect(types).not.toContain("payment_ops_overview:");
    expect(types).not.toContain("paystack_subaccount_code:");
    expect(types).not.toContain("paystack_reference:");
    expect(types).not.toContain("auto_payout_config:");
    expect(types).not.toContain("agent_payout_withdrawal_id:");
    expect(payments).not.toContain("Historical account balances");
    expect(demo.toLowerCase()).not.toContain("paystack");
    expect(demo).not.toContain("WalletSummary");
    expect(demo).not.toContain("heldDeposits");
  });

  it("keeps compliance review, ledger reconciliation and provider-held settlement protections", () => {
    expect(migration).toContain("admin_list_withdrawal_structuring_flags");
    expect(migration).toContain("admin_resolve_withdrawal_structuring_flag");
    expect(ledger).toContain("ledger_integrity_snapshot");
    expect(ledger).not.toMatch(/ledger_post_transfer|ledger_post_batch/);
    expect(settlement).toContain('p.provider_name === "escrowpay"');
    expect(settlement).toContain('p.payment_model === "escrowpay_marketplace"');
  });

  it("keeps transporter choice optional and removes off-platform payout fields", () => {
    expect(retirement).toContain("drop column if exists auto_payout");
    expect(retirement).toContain("drop function if exists public.order_transporter_payout");
    expect(retirement).not.toContain("set not null");
  });
});
