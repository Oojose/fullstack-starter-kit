import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("EscrowPay provider-money movement safety gates", () => {
  const edge = readFileSync("supabase/functions/escrowpay-marketplace/index.ts", "utf8");
  it("does not release until the seller payout destination is verified in sandbox", () => {
    expect(edge).toContain('Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED") !== "true"');
    expect(edge).toContain("release_destination_unverified");
    expect(edge.indexOf('Deno.env.get("ESCROWPAY_RELEASE_DESTINATION_VERIFIED")')).toBeLessThan(edge.indexOf("const tx = unwrapData(await ep.transaction(payment.provider_transaction_id))"));
  });
  it("does not refund until original-payer refund behaviour is verified in sandbox", () => {
    expect(edge).toContain('Deno.env.get("ESCROWPAY_REFUND_SANDBOX_VERIFIED") !== "true"');
    expect(edge).toContain("refund_behaviour_unverified");
    expect(edge).toContain('source: "escrow_held"');
  });
  it("requires a full-funding provider status, no compliance hold and confirmed held balance before movement", () => {
    expect(edge).toContain('if (const allowedStatuses = releaseOperation ? ["funded", "partially_released"] : ["funded", "partially_refunded"])');
    expect(edge).toContain("if (underReview)");
    expect(edge).toContain("provider_balance_unverified");
  });
  it("does not allow a refund after any amount has been released and uses operation-specific provider states", () => {
    expect(edge).toContain('const allowedStatuses = releaseOperation ? ["funded", "partially_released"] : ["funded", "partially_refunded"]');
    expect(edge).toContain("if (releasedMinor !== 0) throw new HttpError(409, \"Refunds are prohibited after any amount has been released.\")");
  });
  it("retires the legacy Paystack seller subaccount endpoint", () => {
    const legacy = readFileSync("supabase/functions/create-seller-subaccount/index.ts", "utf8");
    expect(legacy).toContain('status: 410');
    expect(legacy).toContain("PAYSTACK_RETIRED");
  });
});
