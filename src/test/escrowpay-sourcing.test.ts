import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { allocateSourcing } from "../shared/allocation";
import {
  allocateSourcingDispute,
  allocateSourcingRefund,
  allocateSourcingSettlement,
} from "../shared/sourcingSettlement";

const edge = readFileSync("supabase/functions/escrowpay-sourcing/index.ts", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261222010000_sourcing_escrowpay_provider_payments.sql",
  "utf8",
);
const disputeMigration = readFileSync(
  "supabase/migrations/20261222013000_escrowpay_dispute_decision_snapshots.sql",
  "utf8",
);

describe("EscrowPay sourcing allocation", () => {
  it("conserves every minor unit across sourcer, transporter and platform payees", () => {
    const allocation = allocateSourcing({
      goodsCostMinor: 100_000,
      sourcerFeeMinor: 10_000,
      deliveryFeeMinor: 5_000,
      platformFeeMinor: 2_000,
      chargesMinor: 500,
    });
    expect(allocation.clientTotalMinor).toBe(117_500);
    expect(allocation.lines.reduce((sum, line) => sum + line.amountMinor, 0)).toBe(117_500);
    expect(allocation.sourcerOwesExternalSellerMinor).toBe(100_000);
    expect(allocation.lines).toEqual([
      { role: "sourcer", amountMinor: 110_000, entryType: "sourcer_service_fee" },
      { role: "delivery_agent", amountMinor: 5_000, entryType: "delivery_agent_fee" },
      { role: "platform", amountMinor: 2_500, entryType: "platform_fee" },
    ]);
  });

  it("returns procurement savings to the client and preserves delivery and platform allocations", () => {
    const result = allocateSourcingSettlement({
      quotedGoodsMinor: 100_000,
      actualGoodsMinor: 90_000,
      sourcerFeeMinor: 10_000,
      deliveryFeeMinor: 5_000,
      platformFeeMinor: 2_500,
      hasDeliveryAgent: true,
    });
    expect(result.escrowMinor).toBe(117_500);
    expect(result.savingMinor).toBe(10_000);
    expect(result.lines.reduce((sum, line) => sum + line.amountMinor, 0)).toBe(result.escrowMinor);
    expect(result.lines).toEqual([
      { role: "sourcer", amountMinor: 100_000, entryType: "sourcer_service_fee" },
      { role: "delivery_agent", amountMinor: 5_000, entryType: "delivery_agent_fee" },
      { role: "platform", amountMinor: 2_500, entryType: "platform_fee" },
      { role: "client_refund", amountMinor: 10_000, entryType: "refund" },
    ]);
  });

  it("assigns delivery to the Sourcer when no transporter was selected", () => {
    const result = allocateSourcingSettlement({
      quotedGoodsMinor: 100_000,
      actualGoodsMinor: 100_000,
      sourcerFeeMinor: 10_000,
      deliveryFeeMinor: 5_000,
      platformFeeMinor: 2_500,
      hasDeliveryAgent: false,
    });
    expect(result.lines.find((line) => line.role === "sourcer")?.amountMinor).toBe(115_000);
    expect(result.lines.some((line) => line.role === "delivery_agent")).toBe(false);
    expect(result.lines.reduce((sum, line) => sum + line.amountMinor, 0)).toBe(result.escrowMinor);
  });

  it("returns all held funds after procurement failure and conserves dispute splits", () => {
    expect(allocateSourcingRefund(117_500)).toEqual([
      { role: "client_refund", amountMinor: 117_500, entryType: "refund" },
    ]);
    for (const sourcerPercent of [0, 25, 50, 75, 100]) {
      const split = allocateSourcingDispute({ escrowMinor: 117_500, sourcerPercent });
      expect(split.sourcerMinor + split.clientMinor).toBe(117_500);
    }
  });
});

describe("EscrowPay sourcing execution safeguards", () => {
  it("validates parties and payout readiness before the atomic quote claim", () => {
    const preflight = edge.indexOf("const preflight = await preflightSourcingCheckout");
    const claim = edge.indexOf('db.rpc("claim_sourcing_quote_for_payment"');
    expect(preflight).toBeGreaterThanOrEqual(0);
    expect(claim).toBeGreaterThan(preflight);
    expect(edge).toContain("p_expected_transporter_id: initialRequest.transporter_id ?? null");
    expect(migration).toContain("v_request.transporter_id is distinct from p_expected_transporter_id");
  });

  it("refuses incomplete or non-conserving per-payee settlement targets before provider calls", () => {
    const applyStart = edge.indexOf("async function applyTargets");
    const applyEnd = edge.indexOf("async function syncSourcingSettlement", applyStart);
    const apply = edge.slice(applyStart, applyEnd);
    expect(apply).toContain("settlementTypes.some((type) => !type)");
    expect(apply).toContain("release + refund !== amount");
    expect(apply).toContain("currentReleased > target.release || currentRefunded > target.refund");
    expect(apply.indexOf("currentReleased < target.release")).toBeLessThan(apply.indexOf('"/refunds"'));
  });

  it("does not require an eligible payee bank destination to refund held funds", () => {
    expect(edge).toContain("releaseDelta > 0");
    expect(edge).toContain(": savedPartyId");
    expect(edge).toContain('source: "escrow_held", beneficiary_party_id: savedPartyId');
  });

  it("repairs interrupted receipt target writes only after client receipt is already confirmed", () => {
    expect(edge).toContain('request.status === "SETTLEMENT_READY" && !receiptTargetsComplete');
    expect(edge).toContain("confirmReceipt(db, ep, String(request.client_id), requestId)");
    expect(edge).toContain("const result = await reconcileRequest(db, ep, String(payment.request_id))");
  });

  it("does not post the internal settlement ledger unless every provider target is complete", () => {
    expect(edge).toContain("Sourcing settlement instructions are incomplete or inconsistent. The internal ledger remains unchanged.");
    expect(edge).toContain("targetRelease + targetRefund !== amount");
    expect(edge).toContain("return released === targetRelease && refunded === targetRefund;");
  });

  it("records immutable integer sourcing dispute targets and rejects conflicting retries", () => {
    expect(edge).toContain("Number.isInteger(sourcerPercent)");
    expect(edge).toContain("metadata.settlement_type && metadata.settlement_type !== type");
    expect(edge).toContain("The saved sourcing settlement amounts cannot be changed after provider instructions are recorded.");
    expect(edge).toContain("sourcer_percent: sourcerPercent");
    expect(disputeMigration).toContain("admin_sourcing_dispute_facts()");
    expect(disputeMigration).toContain("decision_conflict boolean");
    expect(disputeMigration).toContain("sourcer_settlement_minor");
  });

  it("previews sourcing disputes from actual payee amounts and saved targets", () => {
    const adminPages = readFileSync("src/features/admin/pages.tsx", "utf8");
    expect(adminPages).toContain("d.sourcerAmountMinor * Math.round(pct * 100)");
    expect(adminPages).toContain("d.deliveryCompleted ? d.deliveryAgentAmountMinor : 0");
    expect(adminPages).toContain("d.decisionConflict");
    expect(adminPages).toContain("Retry provider settlement");
    expect(adminPages).toContain("Platform fee of {money(d.platformAmountMinor / 100, d.currency)} is included in the client refund.");
  });
});
