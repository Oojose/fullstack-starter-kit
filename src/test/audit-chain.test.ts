import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261113181028_audit_log_chain_bootstrap.sql", "utf8");

describe("audit hash-chain bootstrap migration", () => {
  it("chains rows under one transaction lock and assigns sequence numbers itself", () => {
    expect(sql).toMatch(/pg_advisory_xact_lock\\(hashtext\\('audit_log_chain'\\)\\)/);
    expect(sql).toMatch(/new\\.seq := coalesce\\(v_seq, 0\\) \\+ 1/);
    expect(sql).toMatch(/new\\.row_hash := public\\.audit_log_row_hash\\(new\\)/);
  });

  it("makes the audit log append-only", () => {
    expect(sql).toMatch(/before update or delete on public\\.audit_log[^;]*public\\.block_ledger_mutation/);
    expect(sql).toMatch(/before truncate on public\\.audit_log[^;]*public\\.block_ledger_truncate/);
    expect(sql).toMatch(/revoke update, delete, truncate on public\\.audit_log from anon, authenticated, service_role/);
  });

  it("back-fills existing rows before installing the insert trigger", () => {
    expect(sql.indexOf("update public.audit_log set seq")).toBeGreaterThan(-1);
    expect(sql.indexOf("update public.audit_log set seq")).toBeLessThan(sql.indexOf("create trigger audit_log_chain_trg"));
    expect(sql).toMatch(/where row_hash is null/);
  });

  it("fingerprints timestamps independently of the session time zone", () => {
    expect(sql).toMatch(/extract\\(epoch from r\\.created_at\\)/);
    expect(sql).not.toMatch(/r\\.created_at::text/);
  });

  it("preserves the separately deployed MFA-gated audit verification RPC", () => {
    expect(sql).toMatch(/Do not replace verify_audit_chain/);
    expect(sql).not.toMatch(/create or replace function public\\.verify_audit_chain/);
  });
});
