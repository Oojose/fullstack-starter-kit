import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261105110000_tamper_evident_audit_log.sql", "utf8");

describe("tamper-evident audit log migration", () => {
  it("chains rows under one lock and numbers them itself", () => {
    expect(sql).toMatch(/pg_advisory_xact_lock\(hashtext\('audit_log_chain'\)\)/);
    expect(sql).toMatch(/new\.seq := coalesce\(v_seq, 0\) \+ 1/);
    expect(sql).toMatch(/new\.row_hash := audit_log_row_hash\(new\)/);
  });
  it("blocks update, delete and truncate on the audit log", () => {
    expect(sql).toMatch(/before update or delete on audit_log[^;]*block_ledger_mutation/);
    expect(sql).toMatch(/before truncate on %I for each statement/);
    expect(sql).toMatch(/revoke update, delete, truncate on %I from anon, authenticated, service_role/);
  });
  it("covers the dispute, jury and settlement record tables too", () => {
    for (const t of ["dispute_events", "dispute_entries", "dispute_evidence", "jury_votes", "jury_decisions", "settlements", "settlement_lines"]) expect(sql).toContain(`'${t}'`);
  });
  it("back-fills before the append-only trigger exists", () => {
    expect(sql.indexOf("one-time back-fill".replace("one-time", "One-time")) ).toBeGreaterThan(-1);
    expect(sql.indexOf("update audit_log set seq")).toBeLessThan(sql.indexOf("create trigger audit_log_append_only"));
  });
  it("fingerprints the time without depending on the session time zone", () => {
    expect(sql).toMatch(/extract\(epoch from r\.created_at\)/);
    expect(sql).not.toMatch(/r\.created_at::text/);
  });
  it("verification is admin-only and names the first broken row", () => {
    expect(sql).toMatch(/is_platform_admin/);
    expect(sql).toMatch(/revoke all on function verify_audit_chain\(\) from public, anon/);
    expect(sql).toMatch(/broken_seq/);
  });
});
