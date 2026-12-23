import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync(
  "supabase/functions/escrowpay-marketplace/index.ts",
  "utf8",
);

describe("EscrowPay onboarding and checkout security contract", () => {
  it("uses the authenticated Supabase email rather than a client-supplied email", () => {
    expect(source).toContain("db.auth.admin.getUserById(userId)");
    expect(source).toContain("email: authUser.email");
    expect(source).not.toContain("email: email.trim()");
  });

  it("creates a server-side consent record and provider reference", () => {
    expect(source).toContain("stableUuid(\"consent:\" + userId + \":\" + body.idempotencyKey)");
    expect(source).toContain("marketplace_provider_consent_records");
    expect(source).toContain("consent_reference: consentReference");
    expect(source).not.toContain("consent_reference.trim()");
  });

  it("compares provider-verified legal name with the profile name", () => {
    expect(source).toContain("verification_details");
    expect(source).toContain(
      "identityNameMatches(profile.display_name, providerName)",
    );
    expect(source).toContain("verified_name_match: verifiedNameMatch");
  });

  it("requires explicit pickup or seller-delivered fulfilment at order creation and checkout", () => {
    const createOrder = readFileSync("supabase/functions/create-order/index.ts", "utf8");
    expect(createOrder).toContain('fulfillmentType !== "pickup" && fulfillmentType !== "seller_delivery"');
    expect(createOrder).toContain("fulfillment_type: fulfillmentType");
    expect(createOrder).toContain('db.rpc("rate_limit_hit"');
    expect(createOrder).toContain('db.from("idempotency_keys")');
    expect(source).toContain('["pickup", "seller_delivery"].includes(String(order.fulfillment_type ?? ""))');
  });

  it("blocks buyer-equals-seller checkout", () => {
    expect(source).toContain("order.buyer_id === order.seller_id");
  });

  it("rate-limits all provider-costing actions", () => {
    const actions = [
      "list_banks",
      "onboard_participant",
      "register_payout_account",
      "create_checkout",
      "reconcile",
    ];

    for (const action of actions) {
      const start = source.indexOf('action === "' + action + '"');
      expect(start, "missing action " + action).toBeGreaterThanOrEqual(0);
      const next = source.indexOf('if (action === "', start + 1);
      const block = source.slice(start, next < 0 ? undefined : next);
      expect(block, action + " has no rate limit").toContain("enforceRateLimit");
    }
  });

  it("retains the provider's documented checkout payload fields", () => {
    const fields = [
      "amount_minor",
      'currency: "NGN"',
      "payer:",
      "beneficiary:",
      "payout_account_id:",
      "external_reference:",
      "metadata:",
    ];

    for (const field of fields) {
      expect(source).toContain(field);
    }
  });
});
