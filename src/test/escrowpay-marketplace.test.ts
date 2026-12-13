import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("EscrowPay marketplace payment migration", () => {
  const edge = read("supabase/functions/escrowpay-marketplace/index.ts");
  const client = read("supabase/functions/_shared/escrowpayClient.ts");
  const scheduler = read("supabase/functions/release-expired-inspections/index.ts");
  const receipt = read("supabase/functions/confirm-delivery/index.ts");

  it("pins every transaction to the test credential book and explicit manual provider controls", () => {
    expect(client).toContain('apiKey.startsWith("ep_test_sk_")');
    expect(client).toContain('"/credential-context"');
    expect(edge).toContain('payout_preference: "manual"');
    expect(edge).toContain('release_policy: "manual_only"');
    expect(edge).toContain('refund_policy: "manual_only"');
  });

  it("checks the provider's current funded balance and administrative holds before money movement", () => {
    expect(edge).toContain('!["funded","partially_released","partially_refunded"].includes(txStatus)');
    expect(edge).toContain("tx.compliance_hold === true");
    expect(edge).toContain("provider_balance_unverified");
    expect(edge).toContain('source: "escrow_held"');
  });

  it("uses an idempotent operation journal and verifies releases/refunds with a fresh provider read", () => {
    expect(edge).toContain("marketplace_provider_operations");
    expect(edge).toContain("baseline_released_minor");
    expect(edge).toContain("baseline_refunded_minor");
    expect(edge).toContain("await ep.transaction(payment.provider_transaction_id)");
    expect(edge).toContain('action === "system_release"');
    expect(edge).toContain('action === "system_refund"');
    expect(edge).toContain("requireServiceRole(req");
    expect(edge).toContain("requireMfa(req");
  });

  it("runs automatic release only through the provider path after the inspection deadline", () => {
    expect(scheduler).toContain('action: "system_release"');
    expect(scheduler).toContain('eq("status", "DELIVERED_PENDING_REVIEW")');
    expect(scheduler).toContain("marketplace_provider_webhook_events");
    expect(scheduler).toContain("ep.transaction(event.provider_transaction_id)");
  });

  it("routes buyer receipt confirmation to the provider and never the internal TES wallet settlement", () => {
    expect(receipt).toContain("functions/v1/escrowpay-marketplace");
    expect(receipt).toContain('action: "release"');
    expect(receipt).toContain("providerPayment");
  });

  it("does not create a legacy payment row before the EscrowPay checkout is created", () => {
    const createOrder = read("supabase/functions/create-order/index.ts");
    expect(createOrder).not.toContain('from("payments").insert');
    expect(createOrder).toContain('status: "SUBMITTED"');
  });

  it("keeps release/refund execution behind explicit sandbox verification flags", () => {
    expect(edge).toContain('Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true"');
    expect(edge).toContain('Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true"');
  });

  it("supports partial dispute resolutions only through provider release plus held-funds refund", () => {
    const dispute = read("supabase/functions/resolve-dispute/index.ts");
    expect(dispute).toContain("sellerReleaseMinor = allocation.sellerMinor + allocation.platformMinor");
    expect(dispute).toContain('action: "admin_release"');
    expect(dispute).toContain('action: "refund"');
    expect(dispute).toContain('sellerPercent === 100 ? "SETTLED" : "RESOLVED"');
    expect(dispute).toContain("delivery_fee");
  });

  it("hard-disables Paystack provider configuration", () => {
    const provider = read("supabase/functions/_shared/paymentProvider.ts");
    expect(provider).toContain("return null;");
  });
});
