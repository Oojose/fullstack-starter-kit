import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/** Each settlement path must issue receipts; these checks fail if a function stops calling its issuer. */
const fn = (name: string) => readFileSync(`supabase/functions/${name}/index.ts`, "utf8");

const sites: [string, string][] = [
  ["execute-dispute-task", "issueDisputeReceipts("],
  ["execute-dispute-task", "issueSourcingRefundReceipts("],
  ["escrowpay-sourcing", "issueSourcingRefundReceipts("],
  ["escrowpay-sourcing", "issueSourcingReceipts("],
];

describe("settlement receipts are wired", () => {
  for (const [name, call] of sites) {
    it(`${name} calls ${call}`, () => {
      const src = fn(name);
      expect(src.includes(call)).toBe(true);
      expect(/import[^;]*receipts\.ts/.test(src)).toBe(true);
    });
  }
});

describe("provider dispute resolution", () => {
  it("uses guarded EscrowPay operations instead of internal wallet receipts", () => {
    const src = fn("resolve-dispute");
    expect(src).toContain("ESCROWPAY_DISPUTE_DECISION_RECORDED");
    expect(src).toContain("/functions/v1/escrowpay-marketplace");
    expect(src).toContain("approved_for_provider_refund");
    expect(src).toContain("ESCROWPAY_DISPUTE_PROVIDER_SETTLEMENT_PROGRESS");
    expect(src).not.toContain("execute_settlement(");
  });
});

describe("provider-held dispute resolution", () => {
  it("records a provider decision without using the internal ledger receipt issuer", () => {
    const src = fn("resolve-dispute");
    expect(src).toContain("ESCROWPAY_DISPUTE_DECISION_RECORDED");
    expect(src).toContain("functions/v1/escrowpay-marketplace");
    expect(src).toContain("marketplace_resolution_seller_percent");
    expect(src).not.toContain("execute_settlement");
  });
});

describe("receipts migration", () => {
  const sql = readFileSync("supabase/migrations/20261106120000_receipts_for_disputes_and_sourcing.sql", "utf8");
  it("requires exactly one subject", () => expect(sql).toMatch(/receipts_subject_chk[\s\S]*num_nonnulls\(order_id, sourcing_request_id\) = 1/));
  it("allows the six roles", () => {
    for (const r of ["buyer", "seller", "delivery_agent", "deal_agent", "client", "sourcer"]) expect(sql.includes(`'${r}'`)).toBe(true);
  });
  it("keeps one receipt per sourcing request and role", () => expect(sql).toMatch(/receipts_sourcing_user_role_key/));
});
